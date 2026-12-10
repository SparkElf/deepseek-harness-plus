/**
 * per-entry 写入原子化（修前红/修后绿）：
 * seam 模式下 writePerEntryFile 曾「文件先写、putEntry 后写」，putEntry 失败即留
 * 永久孤儿（文件在、SQLite 权威缺失）。原子化后 SQLite 权威先写、文件后写：
 * - putEntry 失败 → 文件零残留；
 * - 文件写（rename）失败 → meta 回滚到写前快照（新建删新行/更新还原旧行）；
 * - 回滚也失败 → 留审计记录（entry_json 可无损恢复）；恢复遍保留为兜底。
 */
import { mkdtemp, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryStore, type MemoryMetaSeam } from '../src/memoryStore.ts'
import type { AnyMemoryEntry } from '../src/memoryTypes.ts'

const roots: string[] = []
const NOW = new Date('2026-12-08T12:00:00+08:00')
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true })
})

interface SeamCall { op: 'get' | 'list' | 'put' | 'remove'; id: string; entry?: AnyMemoryEntry; path?: string }

/** 记录调用序列的内存 seam，可注入 putEntry/removeEntry 失败。 */
class RecordingSeam implements MemoryMetaSeam {
  readonly entries = new Map<string, AnyMemoryEntry>()
  readonly calls: SeamCall[] = []
  failPut = false
  failRemove = false

  async getEntry(id: string): Promise<AnyMemoryEntry | undefined> {
    this.calls.push({ op: 'get', id })
    return this.entries.get(id)
  }

  async listEntries(): Promise<Map<string, AnyMemoryEntry>> {
    this.calls.push({ op: 'list', id: '*' })
    return new Map(this.entries)
  }

  async putEntry(entry: AnyMemoryEntry, rootRelPath: string): Promise<void> {
    this.calls.push({ op: 'put', id: entry.id, entry, path: rootRelPath })
    if (this.failPut) throw new Error('injected putEntry failure')
    this.entries.set(entry.id, entry)
  }

  async removeEntry(id: string): Promise<void> {
    this.calls.push({ op: 'remove', id })
    if (this.failRemove) throw new Error('injected removeEntry failure')
    this.entries.delete(id)
  }
}

async function fixture(seam: RecordingSeam) {
  const root = await mkdtemp(join(tmpdir(), 'kb-mem-atomic-'))
  roots.push(root)
  const store = new MemoryStore(root, { meta: seam, now: () => NOW })
  return { root, store }
}

const ID = 'mem-aaaaaaaa-1111-4111-8111-111111111111'

function pref(scenario?: string) {
  return {
    type: 'preference' as const,
    id: ID,
    topic: '发布口径',
    value: '必须 bump 版本号',
    ...(scenario === undefined ? {} : { scenario }),
  }
}

/** 目标路径占位为目录 → writeFileAtomic 的 rename 必然失败（EISDIR），无需 mock fs。 */
async function blockTargetWithDirectory(root: string): Promise<void> {
  await mkdir(join(root, 'preference', `${ID}.md`), { recursive: true })
}

describe('per-entry 写入原子化：meta 先写 + 文件后写 + 失败补偿', () => {
  it('putEntry 失败：文件零残留、无孤儿（修前红：文件先写留下孤儿文件）', async () => {
    const seam = new RecordingSeam()
    seam.failPut = true
    const { root, store } = await fixture(seam)
    await expect(store.upsertPreference(pref())).rejects.toThrow('injected putEntry failure')
    const names = await readdir(join(root, 'preference')).catch(() => [] as string[])
    expect(names).toEqual([])
    expect(seam.entries.size).toBe(0)
  })

  it('rename 失败（新建）：meta 先写后回滚删新行，无文件残留（修前红：putEntry 从未被调用）', async () => {
    const seam = new RecordingSeam()
    const { root, store } = await fixture(seam)
    await blockTargetWithDirectory(root)
    await expect(store.upsertPreference(pref())).rejects.toThrow()
    // 修前文件先写：rename 失败即抛，putEntry 根本不会被调用。
    expect(seam.calls.some(call => call.op === 'put' && call.id === ID)).toBe(true)
    // 回滚：新建无旧行 → 删掉刚写的新行。
    expect(seam.calls.at(-1)).toMatchObject({ op: 'remove', id: ID })
    expect(seam.entries.size).toBe(0)
    // 目录里只有占位目录本身，无孤儿文件、无 .tmp 残留。
    expect(await readdir(join(root, 'preference'))).toEqual([`${ID}.md`])
  })

  it('rename 失败（更新）：meta 回滚还原写前旧行（修前红：第二次写入未触发 putEntry）', async () => {
    const seam = new RecordingSeam()
    const { root, store } = await fixture(seam)
    const first = await store.upsertPreference(pref())
    expect(first.created).toBe(true)
    const original = seam.entries.get(ID)!
    expect(original).toBeDefined()
    // 把目标文件换成目录，令第二次写入的 rename 失败。
    await rm(join(root, 'preference', `${ID}.md`))
    await blockTargetWithDirectory(root)
    await expect(store.upsertPreference(pref('第二次写入'))).rejects.toThrow()
    // 修前红：文件先写失败即抛，第二次写入从未触发 putEntry。
    expect(seam.calls.some(call => call.op === 'put' && call.entry?.scenario === '第二次写入')).toBe(true)
    // 回滚：写前旧行原样还原（内容/路径都不变）。
    expect(seam.entries.get(ID)).toEqual(original)
    const last = seam.calls.at(-1)!
    expect(last.op).toBe('put')
    expect(last.entry).toEqual(original)
    expect(last.path).toBe(first.path)
  })

  it('文件写失败且回滚也失败：留审计（entry_json 可无损恢复），原始错误照抛（修前红：无审计）', async () => {
    const seam = new RecordingSeam()
    seam.failRemove = true
    const { root, store } = await fixture(seam)
    await blockTargetWithDirectory(root)
    await expect(store.upsertPreference(pref())).rejects.toThrow()
    const audit = await readFile(join(root, '记忆写入审计.md'), 'utf8')
    expect(audit).toContain(ID)
    expect(audit).toContain('injected removeEntry failure')
    const line = audit.split('\n').find(item => item.startsWith('- entry_json: '))!
    expect(line).toBeDefined()
    const recovered = JSON.parse(line.slice('- entry_json: '.length)) as AnyMemoryEntry
    expect(recovered).toMatchObject({ id: ID, type: 'preference', topic: '发布口径', value: '必须 bump 版本号' })
    // 残留权威行仍在（entry_json 完整）：审计 + 权威行双通道可恢复；恢复遍保留为兜底。
    expect(seam.entries.has(ID)).toBe(true)
  })
})
