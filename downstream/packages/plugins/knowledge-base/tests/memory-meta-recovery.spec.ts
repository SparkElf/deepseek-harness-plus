import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryStore, memoryEntryRelPath } from '../src/memoryStore.ts'
import { SqliteMemoryMetaStore } from '../src/memoryMetaStore.ts'
import { MEMORY_ENTRY_MARKER, serializeMemoryEntry } from '../src/memoryTypes.ts'
import { indexPathFor, searchMemoryIndex, syncIndex } from '../src/ftsIndex.ts'
import { clusterMemoryScenes } from '../src/memoryScenes.ts'
import { memoryEntryTitle, renderMemoryEntryBody } from '../src/memoryDisplay.ts'
import type { AnyMemoryEntry } from '../src/memoryTypes.ts'

const roots: string[] = []
const NOW = new Date('2026-12-08T10:00:00+08:00')
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true })
})

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'kb-mem-recovery-'))
  roots.push(root)
  const actual = join(root, 'actual')
  const indexDir = join(root, 'index')
  const memoryRoot = join(actual, 'personal/u1/个人记忆图谱')
  await mkdir(memoryRoot, { recursive: true })
  const indexPath = indexPathFor(indexDir)
  const seam = new SqliteMemoryMetaStore({ indexPath, ownerId: 'u1', actualRoot: actual, memoryRoot })
  const store = new MemoryStore(memoryRoot, { meta: seam, now: () => NOW })
  return { root, actual, indexDir, indexPath, memoryRoot, seam, store }
}

const SOURCES_MARKER = '<!-- memory:sources -->'

/** One clean (zero-frontmatter) per-entry file as the production write path renders it. */
function cleanFile(title: string, body: string, sources: string[]): string {
  return `# ${title}\n\n${body}\n\n${SOURCES_MARKER}\n## Sources\n${sources.join('\n')}\n`
}

const LESSON_BODY = 'error: stale-npm-build\ncontext: 同版本号发布后消费者装到修复前构建。\nsolution: 代码改动必须 bump 版本号再发布。\napplies to: 发布, 插件\naliases: 踩坑, pitfall, 旧构建'
const LESSON_SOURCES = ['- 来源：发布链路排查', '- 时间：2026-12-01T10:00:00.000Z', '- 证据：', '  - npm 同版本号仍服务旧构建', '  - 表面像鉴权过期实为旧包']

const clusteringInput = (entries: Array<AnyMemoryEntry & { path: string }>) => entries.map(entry => ({
  id: entry.id,
  type: entry.type,
  path: entry.path,
  title: memoryEntryTitle(entry),
  createdAt: entry.createdAt,
  ...(entry.sourceTime === undefined ? {} : { sourceTime: entry.sourceTime }),
  ...(entry.sourceSession === undefined ? {} : { sourceSession: entry.sourceSession }),
  ...(entry.entities === undefined ? {} : { entities: entry.entities }),
  ...(entry.tags === undefined ? {} : { tags: entry.tags }),
}))

describe('干净孤儿恢复：零 frontmatter 且无 meta 行的存量（修前红/修后绿）', () => {
  it('migrate populates a clean lesson orphan; listEntries and clustering candidates see it afterwards', async () => {
    const { store, memoryRoot } = await fixture()
    const id = 'mem-aaaaaaaa-1111-4111-8111-111111111111'
    const rel = memoryEntryRelPath('lesson', id)
    await mkdir(join(memoryRoot, 'lesson'), { recursive: true })
    await writeFile(join(memoryRoot, rel), cleanFile('踩坑记录', LESSON_BODY, LESSON_SOURCES), 'utf8')

    // 修前：读取面与聚类候选都看不见这个孤儿。
    const before = await store.listEntries()
    expect(before.find(entry => entry.id === id)).toBeUndefined()
    expect(clusteringInput(before).some(entry => entry.id === id)).toBe(false)

    const result = await store.migrateToPerEntry()
    expect(result.recovered).toBe(1)
    expect(result.recoveredPerType.lesson).toBe(1)

    const after = await store.listEntries()
    const recovered = after.find(entry => entry.id === id)
    expect(recovered).toMatchObject({
      id,
      type: 'lesson',
      path: rel,
      errorSignature: 'stale-npm-build',
      context: '同版本号发布后消费者装到修复前构建。',
      solution: '代码改动必须 bump 版本号再发布。',
      appliesTo: ['发布', '插件'],
      aliases: ['踩坑', 'pitfall', '旧构建'],
      sourceLabel: '发布链路排查',
      sourceTime: '2026-12-01T10:00:00.000Z',
      // createdAt 无 git hint 时取 Sources 时间（文件证据，不虚构）。
      createdAt: '2026-12-01T10:00:00.000Z',
      privacy: 'private',
      status: 'active',
    })
    expect(recovered?.evidence).toEqual(['npm 同版本号仍服务旧构建', '表面像鉴权过期实为旧包'])
    // 聚类候选包含它（单条无共享信号的条目按聚类语义不成簇，见下一测试）。
    expect(clusteringInput(after).some(entry => entry.id === id)).toBe(true)
    expect(Array.isArray(clusterMemoryScenes(clusteringInput(after)))).toBe(true)

    // 文件字节不动：恢复只写 SQLite 权威。
    const text = await readFile(join(memoryRoot, rel), 'utf8')
    expect(text).toBe(cleanFile('踩坑记录', LESSON_BODY, LESSON_SOURCES))
    expect(text).not.toContain(MEMORY_ENTRY_MARKER)

    // 幂等：第二次迁移不再恢复。
    const again = await store.migrateToPerEntry()
    expect(again.recovered).toBe(0)
  })

  it('recovered orphans carrying shared sourceSession cluster together', async () => {
    const { store, memoryRoot } = await fixture()
    const idA = 'mem-88888888-1111-4111-8111-aaaaaaaaaaaa'
    const idB = 'mem-99999999-2222-4222-8222-bbbbbbbbbbbb'
    await mkdir(join(memoryRoot, 'lesson'), { recursive: true })
    const body = 'error: shared-failure\ncontext: ctx\nsolution: sol'
    const sources = ['- 来源：同一会话', '- 时间：2026-12-06T10:00:00.000Z']
    await writeFile(join(memoryRoot, memoryEntryRelPath('lesson', idA)), cleanFile('踩坑记录', body, sources), 'utf8')
    await writeFile(join(memoryRoot, memoryEntryRelPath('lesson', idB)), cleanFile('踩坑记录', body, sources), 'utf8')
    // 快照 hint 补回文件不承载的 sourceSession（元信息合并，内容仍以文件为准）。
    const snapshotFor = (id: string): AnyMemoryEntry => ({
      id, type: 'lesson', createdAt: '2026-12-06T10:00:00.000Z', privacy: 'private',
      errorSignature: 'shared-failure', context: 'ctx', solution: 'sol',
      sourceSession: 'session-shared', tags: ['聚类'],
    } as AnyMemoryEntry)
    const result = await store.migrateToPerEntry({ recoveryHints: new Map([
      [memoryEntryRelPath('lesson', idA), { entry: snapshotFor(idA) }],
      [memoryEntryRelPath('lesson', idB), { entry: snapshotFor(idB) }],
    ]) })
    expect(result.recovered).toBe(2)
    const entries = await store.listEntries()
    const clusters = clusterMemoryScenes(clusteringInput(entries))
    const memberPaths = clusters.flatMap(cluster => cluster.members.map(member => member.path))
    expect(memberPaths).toContain(memoryEntryRelPath('lesson', idA))
    expect(memberPaths).toContain(memoryEntryRelPath('lesson', idB))
  })

  it('derives preference (app/topic/value) and fact (scope/key/statement) with audited conservative defaults', async () => {
    const { store, memoryRoot } = await fixture()
    const prefId = 'mem-bbbbbbbb-2222-4222-8222-222222222222'
    const factId = 'mem-cccccccc-3333-4333-8333-333333333333'
    await mkdir(join(memoryRoot, 'preference'), { recursive: true })
    await mkdir(join(memoryRoot, 'fact'), { recursive: true })
    await writeFile(join(memoryRoot, memoryEntryRelPath('preference', prefId)), cleanFile(
      '汇报用人话',
      'app: dsh\ntopic: report-style\n汇报先给结论，术语首现即解释。',
      ['- 来源：日常汇报', '- 时间：2026-12-02T09:00:00.000Z'],
    ), 'utf8')
    await writeFile(join(memoryRoot, memoryEntryRelPath('fact', factId)), cleanFile(
      '事实记录',
      'scope: project\nkey: publish-chain\nstatement: 发布必须 bump 版本号。',
      ['- 来源：发布排查', '- 时间：2026-12-02T10:00:00.000Z'],
    ), 'utf8')

    const result = await store.migrateToPerEntry()
    expect(result.recovered).toBe(2)
    expect(result.recoveredPerType.preference).toBe(1)
    expect(result.recoveredPerType.fact).toBe(1)
    // 不可恢复字段用系统保守默认，并在审计注记里说明（禁虚构）。
    expect(result.recoveryNotes.join('\n')).toContain('privacy=private(default)')
    expect(result.recoveryNotes.join('\n')).toContain('factKind=clarification(default)')

    const entries = await store.listEntries()
    expect(entries.find(entry => entry.id === prefId)).toMatchObject({
      type: 'preference', app: 'dsh', topic: 'report-style', value: '汇报先给结论，术语首现即解释。',
    })
    expect(entries.find(entry => entry.id === factId)).toMatchObject({
      type: 'fact', scope: 'project', key: 'publish-chain', statement: '发布必须 bump 版本号。', factKind: 'clarification',
    })
  })

  it('git first-add hint wins for createdAt; Sources time stays sourceTime', async () => {
    const { store, memoryRoot } = await fixture()
    const id = 'mem-dddddddd-4444-4444-8444-444444444444'
    const rel = memoryEntryRelPath('lesson', id)
    await mkdir(join(memoryRoot, 'lesson'), { recursive: true })
    await writeFile(join(memoryRoot, rel), cleanFile('踩坑记录', LESSON_BODY, LESSON_SOURCES), 'utf8')
    const gitCreatedAt = '2026-11-20T08:30:00.000Z'
    const result = await store.migrateToPerEntry({ recoveryHints: new Map([[rel, { createdAt: gitCreatedAt }]]) })
    expect(result.recovered).toBe(1)
    const entry = (await store.listEntries()).find(candidate => candidate.id === id)
    expect(entry?.createdAt).toBe(gitCreatedAt)
    expect(entry?.sourceTime).toBe('2026-12-01T10:00:00.000Z')
  })

  it('authoritative snapshot hint is lossless when the body matches, and merges metadata when the body moved on', async () => {
    const { store, memoryRoot } = await fixture()
    const losslessId = 'mem-eeeeeeee-5555-4555-8555-555555555555'
    const mergedId = 'mem-ffffffff-6666-4666-8666-666666666666'
    await mkdir(join(memoryRoot, 'fact'), { recursive: true })
    const snapshot: AnyMemoryEntry = {
      id: losslessId, type: 'fact', factKind: 'decision', key: 'publish-chain',
      statement: '发布必须 bump 版本号。', scope: 'project',
      createdAt: '2026-11-21T00:00:00.000Z', privacy: 'normal', origin: 'auto',
      sourceSession: 'session-abc', sourceSeqs: [12], tags: ['发布', 'bump'], entities: ['npm'],
      sourceLabel: '发布排查', sourceTime: '2026-11-21T00:00:00.000Z',
    } as AnyMemoryEntry
    const body = renderMemoryEntryBody(snapshot)
    await writeFile(join(memoryRoot, memoryEntryRelPath('fact', losslessId)), cleanFile(
      '事实记录', body,
      ['- 来源：发布排查', '- 时间：2026-11-21T00:00:00.000Z'],
    ), 'utf8')
    // 第二条：正文已更新（statement 变了），快照只剩元信息价值。
    const movedSnapshot = { ...snapshot, id: mergedId, statement: '旧声明。' } as AnyMemoryEntry
    await writeFile(join(memoryRoot, memoryEntryRelPath('fact', mergedId)), cleanFile(
      '事实记录',
      'scope: project\nkey: publish-chain\nstatement: 新声明：发布必须 bump 且核 latest。',
      ['- 来源：发布排查', '- 时间：2026-12-05T00:00:00.000Z'],
    ), 'utf8')

    const result = await store.migrateToPerEntry({ recoveryHints: new Map([
      [memoryEntryRelPath('fact', losslessId), { entry: snapshot }],
      [memoryEntryRelPath('fact', mergedId), { entry: movedSnapshot }],
    ]) })
    expect(result.recovered).toBe(2)
    const entries = await store.listEntries()
    // 无损：快照原样（含 tags/entities/sourceSession/privacy/factKind）。
    expect(entries.find(entry => entry.id === losslessId)).toMatchObject({
      privacy: 'normal', factKind: 'decision', tags: ['发布', 'bump'], entities: ['npm'],
      sourceSession: 'session-abc', sourceSeqs: [12], statement: '发布必须 bump 版本号。',
    })
    // 合并：内容以当前文件为准，元信息取快照。
    expect(entries.find(entry => entry.id === mergedId)).toMatchObject({
      statement: '新声明：发布必须 bump 且核 latest。',
      privacy: 'normal', factKind: 'decision', tags: ['发布', 'bump'], sourceSession: 'session-abc',
      createdAt: '2026-11-21T00:00:00.000Z',
    })
  })

  it('recovers a superseded orphan as superseded (incoming chain), never resurrects it active', async () => {
    const { store, memoryRoot, seam } = await fixture()
    const oldId = 'mem-11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const orphanChainId = 'mem-33333333-cccc-4ccc-8ccc-cccccccccccc'
    await mkdir(join(memoryRoot, 'lesson'), { recursive: true })
    // 可见新条目（meta 权威）点名替代旧孤儿。
    const written = await store.upsertLesson({
      type: 'lesson', errorSignature: 'stale-npm-build', context: '新上下文。', solution: '新解法。',
      aliases: ['踩坑', 'pitfall'], supersedes: oldId,
    })
    // 旧孤儿文件：无任何 status 痕迹（干净正文不承载生命周期）。
    await writeFile(join(memoryRoot, memoryEntryRelPath('lesson', oldId)), cleanFile('踩坑记录', LESSON_BODY, LESSON_SOURCES), 'utf8')
    // 另一个孤儿用 Sources 短 id 替代链指向旧孤儿。
    await writeFile(join(memoryRoot, memoryEntryRelPath('lesson', orphanChainId)), cleanFile(
      '踩坑记录',
      'error: another-failure\ncontext: ctx\nsolution: sol',
      ['- 来源：测试', '- 时间：2026-12-03T00:00:00.000Z', `- 替代：mem-${oldId.slice(4, 12)}`],
    ), 'utf8')

    const result = await store.migrateToPerEntry()
    expect(result.recovered).toBe(2)
    // 默认读取面只返回 active：旧孤儿恢复为 superseded 后不进召回。
    const entries = await store.listEntries()
    expect(entries.find(entry => entry.id === oldId)).toBeUndefined()
    // 权威行保留可审计的替代链；多个替代指针时取 createdAt 最新者（真实后继）。
    const authoritative = await seam.getEntry(oldId)
    expect(authoritative).toMatchObject({ status: 'superseded', supersededBy: written.id })
    // 短 id 替代解析成完整 id。
    const chain = await seam.getEntry(orphanChainId)
    expect(chain).toMatchObject({ status: 'active', supersedes: oldId })
  })

  it('tombstoned (user-forgotten) orphans are not resurrected', async () => {
    const { store, memoryRoot } = await fixture()
    const id = 'mem-44444444-dddd-4ddd-8ddd-dddddddddddd'
    await mkdir(join(memoryRoot, 'lesson'), { recursive: true })
    await writeFile(join(memoryRoot, memoryEntryRelPath('lesson', id)), cleanFile('踩坑记录', LESSON_BODY, LESSON_SOURCES), 'utf8')
    await writeFile(join(memoryRoot, '遗忘记录.md'), `# 遗忘记录\n\n<!-- memory:forget -->\n---\nid: ${id}\ntype: lesson\npath: lesson/${id}.md\nforgottenAt: "2026-12-04T00:00:00.000Z"\nsummary: 用户主动忘记\n---\n`, 'utf8')
    const result = await store.migrateToPerEntry()
    expect(result.recovered).toBe(0)
    expect((await store.listEntries()).find(entry => entry.id === id)).toBeUndefined()
  })

  it('compat mode (no seam) does not invent a meta authority; frontmatter orphans still take the legacy path', async () => {
    const { memoryRoot } = await fixture()
    const compat = new MemoryStore(memoryRoot, { now: () => NOW })
    const cleanId = 'mem-55555555-eeee-4eee-8eee-eeeeeeeeeeee'
    const fmId = 'mem-66666666-ffff-4fff-8fff-ffffffffffff'
    await mkdir(join(memoryRoot, 'lesson'), { recursive: true })
    await writeFile(join(memoryRoot, memoryEntryRelPath('lesson', cleanId)), cleanFile('踩坑记录', LESSON_BODY, LESSON_SOURCES), 'utf8')
    const fmEntry = {
      id: fmId, type: 'lesson', createdAt: '2026-11-12T02:00:00.000Z', privacy: 'private',
      errorSignature: 'legacy', context: 'ctx', solution: 'sol',
    } as never
    await writeFile(join(memoryRoot, memoryEntryRelPath('lesson', fmId)), serializeMemoryEntry(fmEntry), 'utf8')
    const result = await compat.migrateToPerEntry()
    expect(result.recovered).toBe(0)
    // frontmatter 条目走既有降噪路径（兼容模式保留 frontmatter 权威）。
    expect(result.perType.lesson).toBe(1)
    expect((await compat.listEntries()).some(entry => entry.id === fmId)).toBe(true)
    expect((await compat.listEntries()).some(entry => entry.id === cleanId)).toBe(false)
  })
})

describe('恢复与索引联动：populate 后 syncIndex 能回读 entry_json 建 chunk', () => {
  it('recovered orphan becomes searchable after syncIndex', async () => {
    const { store, memoryRoot, actual, indexPath } = await fixture()
    const id = 'mem-77777777-1234-4123-8123-123456789abc'
    await mkdir(join(memoryRoot, 'lesson'), { recursive: true })
    await writeFile(join(memoryRoot, memoryEntryRelPath('lesson', id)), cleanFile('踩坑记录', LESSON_BODY, LESSON_SOURCES), 'utf8')
    await store.migrateToPerEntry()
    await syncIndex({ actualRoot: actual, indexPath })
    const hits = await searchMemoryIndex({ indexPath, query: 'stale-npm-build', ownerId: 'u1', topK: 10 })
    expect(hits.hits.some(hit => hit.entryId === id)).toBe(true)
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      const row = db.prepare('SELECT chunk_id FROM kb_memory_meta WHERE entry_id = ?').get(id) as { chunk_id: number | null }
      expect(row.chunk_id).not.toBeNull()
    } finally {
      db.close()
    }
  })
})