/**
 * 评测修 A focused：跨语言召回 + Sources 证据入索引 + 别名不污染正文展示。
 *
 * 全链走真实工具与索引：memory_record（守护会话）→ MemoryStore per-entry 落盘
 * → syncIndex FTS chunk → searchMemoryIndex 召回判分。对应记忆 e2e 评测发现 2
 * （英文问中文记忆 0 命中）与发现 3（「汇报风格」只在未入索引的 Sources 证据段）。
 */
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { searchMemoryIndex, syncIndex, indexPathFor } from '../src/ftsIndex.ts'
import { createMemoryRecordTools, type MemoryRecordToolHost } from '../src/memoryRecordTool.ts'
import { MemoryStore, MEMORY_SOURCES_MARKER } from '../src/memoryStore.ts'
import { SqliteMemoryMetaStore } from '../src/memoryMetaStore.ts'
import { MemoryGraphWriter } from '../src/memoryGraphWriter.ts'
import { memoryEntryContent, memoryEntrySearchText, renderMemoryEntryBody } from '../src/memoryDisplay.ts'
import type { AnyMemoryEntry } from '../src/memoryTypes.ts'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'kb-cross-lang-'))
  roots.push(root)
  const actual = join(root, 'actual')
  const memoryRoot = join(actual, 'personal/u1/个人记忆图谱')
  await mkdir(memoryRoot, { recursive: true })
  const indexPath = indexPathFor(join(root, 'index'))
  // 生产同款接线：SQLite meta seam → 零 frontmatter 干净 md + kb_memory_meta 权威。
  const seam = new SqliteMemoryMetaStore({ indexPath, ownerId: 'u1', actualRoot: actual, memoryRoot })
  const store = new MemoryStore(memoryRoot, { meta: seam })
  const writer = new MemoryGraphWriter({ scopeRoot: join(actual, 'personal/u1') })
  const host: MemoryRecordToolHost = {
    resolveCaller: async () => ({ userId: 'u1' }),
    isGuardianSession: async sessionId => sessionId === 'guardian-1',
    storeFor: async () => store,
    graphWriterFor: () => writer,
    skillsRootFor: async () => join(root, 'skills'),
  }
  const record = createMemoryRecordTools(host).find(definition => definition.name === 'memory_record') as unknown as {
    execute(args: Record<string, unknown>, exec: { agent?: { id?: string } }): Promise<Record<string, unknown>>
  }
  const write = (args: Record<string, unknown>) => record.execute(args, { agent: { id: 'guardian-1' } })
  const reindex = () => syncIndex({ actualRoot: actual, indexPath })
  const search = (query: string) => searchMemoryIndex({ indexPath, query, ownerId: 'u1', topK: 10 })
  return { root, memoryRoot, store, write, reindex, search }
}

describe('跨语言召回（评测发现 2）', () => {
  it('英文问法命中中文写入的 fact（英文 aliases 入 FTS chunk）', async () => {
    const { write, reindex, search } = await fixture()
    const written = await write({
      type: 'fact', factKind: 'clarification', key: '钓鱼数量',
      statement: '用户每年钓鱼 12 条，是长期爱好。',
      aliases: ['fishing', 'annual catch', '钓鱼'],
    })
    expect(written.ok).toBe(true)
    await reindex()
    const english = await search('fishing')
    expect(english.hits.some(hit => hit.entryId === written.id)).toBe(true)
    // 中文问法同样命中（别名不挤掉正文词面）。
    const chinese = await search('钓鱼')
    expect(chinese.hits.some(hit => hit.entryId === written.id)).toBe(true)
  })

  it('中文问法命中英文写入的 preference（中文 aliases 入 FTS chunk）', async () => {
    const { write, reindex, search } = await fixture()
    const written = await write({
      type: 'preference', topic: 'seat preference',
      value: 'User prefers the window seat on flights.',
      aliases: ['靠窗座位', '靠窗', 'window seat'],
    })
    expect(written.ok).toBe(true)
    await reindex()
    const chinese = await search('靠窗')
    expect(chinese.hits.some(hit => hit.entryId === written.id)).toBe(true)
    const english = await search('window seat')
    expect(english.hits.some(hit => hit.entryId === written.id)).toBe(true)
  })

  it('单语 fact/preference 缺另一语别名被拒，补齐后写入成功', async () => {
    const { write } = await fixture()
    // 中文正文无 aliases → 拒。
    await expect(write({
      type: 'fact', factKind: 'requirement', key: '汇报契约', statement: '汇报用人话讲透。',
    })).rejects.toThrow(/aliases/u)
    // 中文正文只带中文 aliases → 仍拒（另一语未覆盖）。
    await expect(write({
      type: 'fact', factKind: 'requirement', key: '汇报契约', statement: '汇报用人话讲透。',
      aliases: ['汇报', '人话'],
    })).rejects.toThrow(/aliases/u)
    // 英文正文无 aliases → 拒。
    await expect(write({
      type: 'preference', topic: 'report style', value: 'Reports must be plain-spoken and thorough.',
    })).rejects.toThrow(/aliases/u)
    // 补另一语后成功。
    const ok = await write({
      type: 'fact', factKind: 'requirement', key: '汇报契约', statement: '汇报用人话讲透。',
      aliases: ['reporting style', 'plain-spoken'],
    })
    expect(ok.ok).toBe(true)
  })

  it('双语正文不强制 aliases；无文字内容（纯数字/符号）不强制', async () => {
    const { write } = await fixture()
    const bilingual = await write({
      type: 'fact', factKind: 'clarification', key: '端口',
      statement: '服务端口 port 是 3080。',
    })
    expect(bilingual.ok).toBe(true)
    const scriptless = await write({
      type: 'preference', topic: '阈值', value: '>= 155',
    })
    expect(scriptless.ok).toBe(true)
  })

  it('同 statement 重复写入并集 aliases，不丢已积累的另一语触发词', async () => {
    const { write, store } = await fixture()
    const first = await write({
      type: 'fact', factKind: 'clarification', key: '钓鱼数量',
      statement: '用户每年钓鱼 12 条。', aliases: ['fishing'],
    })
    const second = await write({
      type: 'fact', factKind: 'clarification', key: '钓鱼数量',
      statement: '用户每年钓鱼 12 条。', aliases: ['angler', '垂钓'],
    })
    expect(second.id).toBe(first.id)
    const entry = await store.getEntry(first.id as string)
    expect(entry).toMatchObject({ type: 'fact', aliases: ['angler', 'fishing', '垂钓'] })
  })
})

describe('Sources 证据段入索引（评测发现 3）', () => {
  it('「汇报风格」只在证据引文里也能命中，raw 指针不进检索正文', async () => {
    const { write, reindex, search, store } = await fixture()
    const written = await write({
      type: 'fact', factKind: 'requirement', key: '汇报契约',
      statement: '汇报结论先行，因果讲透。',
      aliases: ['reporting contract'],
      evidence: ['934c76da USER seq4975：用户对汇报风格的要求是人话讲透、禁简略。'],
    })
    await reindex()
    const found = await search('汇报风格')
    expect(found.hits.some(hit => hit.entryId === written.id)).toBe(true)
    // 检索投影含人读引文，不含 raw session-id/seq 指针。
    const entry = await store.getEntry(written.id as string) as AnyMemoryEntry
    const searchText = memoryEntrySearchText(entry)
    expect(searchText).toContain('汇报风格')
    expect(searchText).not.toContain('seq4975')
    expect(searchText).not.toContain('934c76da')
  })

  it('来源快照标题（sourceLabel）入检索；纯指针证据剥完为空不入', async () => {
    const { write, reindex, search, store } = await fixture()
    const written = await write({
      type: 'fact', factKind: 'decision', key: '截图政策',
      statement: 'UI 改动必须实机截图验收。',
      aliases: ['screenshot policy'],
      sourceLabel: '驾驶舱下钻',
      evidence: ['session-acec1089 seq 21 tool/result: ', '截图上传走 bare 索引直推。'],
    })
    await reindex()
    expect((await search('驾驶舱下钻')).hits.some(hit => hit.entryId === written.id)).toBe(true)
    const entry = await store.getEntry(written.id as string) as AnyMemoryEntry
    const searchText = memoryEntrySearchText(entry)
    expect(searchText).toContain('bare 索引直推')
    expect(searchText).not.toContain('session-acec1089')
  })
})

describe('aliases 不污染正文展示', () => {
  it('fact/preference 的 aliases 只进检索投影：md 正文、展示正文、模型内容投影都不含别名', async () => {
    const { write, memoryRoot, store } = await fixture()
    const written = await write({
      type: 'fact', factKind: 'requirement', key: '汇报契约',
      statement: '汇报用人话讲透。',
      aliases: ['reporting style', 'plain-spoken report'],
    })
    const entry = await store.getEntry(written.id as string) as AnyMemoryEntry
    // 结构化权威保留 aliases（entry_json 往返）。
    expect(entry).toMatchObject({ aliases: ['reporting style', 'plain-spoken report'] })
    // 展示投影不含别名。
    expect(memoryEntryContent(entry)).toBe('汇报用人话讲透。')
    expect(renderMemoryEntryBody(entry)).not.toContain('reporting style')
    // per-entry md 的正文段（Sources marker 之前）不含别名；检索投影含。
    const text = await readFile(join(memoryRoot, 'fact', `${written.id as string}.md`), 'utf8')
    const body = text.split(MEMORY_SOURCES_MARKER)[0]
    expect(body).toContain('汇报用人话讲透。')
    expect(body).not.toContain('reporting style')
    expect(memoryEntrySearchText(entry)).toContain('reporting style')
  })

  it('preference 的 aliases 同样不进 md 正文与展示投影', async () => {
    const { write, memoryRoot, store } = await fixture()
    const written = await write({
      type: 'preference', topic: '汇报风格', value: '结论先行，人话讲透。',
      aliases: ['reporting style'],
    })
    const entry = await store.getEntry(written.id as string) as AnyMemoryEntry
    expect(memoryEntryContent(entry)).toBe('结论先行，人话讲透。')
    expect(renderMemoryEntryBody(entry)).not.toContain('reporting style')
    const text = await readFile(join(memoryRoot, 'preference', `${written.id as string}.md`), 'utf8')
    expect(text.split(MEMORY_SOURCES_MARKER)[0]).not.toContain('reporting style')
    expect(memoryEntrySearchText(entry)).toContain('reporting style')
  })
})
