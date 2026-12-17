/**
 * P1 主动感知聚焦测试：索引三段路径 / 检索三参过滤 / dims 展开 / 开关 gate（布尔）/
 * dream 扩字段（主线/承诺 frontmatter）/ cue 扩写 / 观察聚类排除。
 * 设计权威：reports/proactive-agent-final-plan.md §五 + §2.6 + §6.6 P1。
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MEMORY_PERCEPTION_DIR,
  MemoryStore,
  isPerEntryPath,
  isPerceptionPath,
  perceptionDimDir,
  perceptionDimGlob,
} from '../src/memoryStore.ts'
import { SqliteMemoryMetaStore } from '../src/memoryMetaStore.ts'
import { indexPathFor, searchMemoryIndex, syncIndex } from '../src/ftsIndex.ts'
import { createMemoryTools, type MemoryContextToolResult, type MemoryToolHost } from '../src/memoryTools.ts'
import { createMemoryRecordTools, type MemoryRecordToolHost } from '../src/memoryRecordTool.ts'
import { MemoryGraphWriter } from '../src/memoryGraphWriter.ts'
import { globToRegExp, pathInGlobSet } from '../src/memoryGlobs.ts'
import type { GraphViewer } from '../src/graphPolicy.ts'

const NOW = '2026-12-09T12:00:00.000Z'
const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

interface Fixture {
  root: string
  actualRoot: string
  memoryRoot: string
  usersRoot: string
  indexPath: string
  meta: SqliteMemoryMetaStore
  store: MemoryStore
}

async function makeFixture(): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), 'kb-perception-'))
  roots.push(root)
  const actualRoot = join(root, 'actual')
  const memoryRoot = join(actualRoot, 'personal', 'u1', '个人记忆图谱')
  const usersRoot = join(root, 'users')
  const indexPath = indexPathFor(join(root, 'index'))
  const meta = new SqliteMemoryMetaStore({ indexPath, ownerId: 'u1', actualRoot, memoryRoot })
  const store = new MemoryStore(memoryRoot, { meta, now: () => new Date(NOW) })
  return { root, actualRoot, memoryRoot, usersRoot, indexPath, meta, store }
}

const viewer: GraphViewer = {
  userId: 'u1',
  isAdmin: false,
  isSuperAdmin: false,
  visibleDepartmentCodes: [],
}

/** memory_search 宿主：FTS seam 与生产 index.ts 同构（记忆根相对 GLOB → 索引全路径前缀）。 */
function searchHost(fixture: Fixture, options: { proactive?: boolean; withSeam?: boolean } = {}): MemoryToolHost {
  const prefix = relative(fixture.actualRoot, fixture.memoryRoot).split(sep).join('/')
  return {
    resolveCaller: async () => viewer,
    usersRoot: fixture.usersRoot,
    personalMemoryRoot: () => fixture.memoryRoot,
    loadGraphs: async () => [],
    canManage: async () => false,
    isMemoryEnabled: async () => true,
    isProactiveEnabled: async () => options.proactive ?? true,
    memoryMeta: () => fixture.meta,
    ...(options.withSeam === false ? {} : {
      searchPersonalMemory: async (memoryRoot: string, query: string, filters?: { includeGlobs?: string[]; excludeGlobs?: string[] }) => {
        await syncIndex({ actualRoot: fixture.actualRoot, indexPath: fixture.indexPath })
        const result = await searchMemoryIndex({
          indexPath: fixture.indexPath,
          query,
          ownerId: 'u1',
          topK: 200,
          ...(filters?.includeGlobs === undefined || filters.includeGlobs.length === 0 ? {} : { includeGlobs: filters.includeGlobs.map(glob => `${prefix}/${glob}`) }),
          ...(filters?.excludeGlobs === undefined || filters.excludeGlobs.length === 0 ? {} : { excludeGlobs: filters.excludeGlobs.map(glob => `${prefix}/${glob}`) }),
        })
        return result.hits.map(hit => hit.entryId)
      },
    }),
  }
}

function recordHost(fixture: Fixture, options: { proactive?: boolean; proactiveByAgent?: Record<string, boolean> } = {}): MemoryRecordToolHost {
  const scopeRoot = join(fixture.actualRoot, 'personal', 'u1')
  const writer = new MemoryGraphWriter({ scopeRoot })
  return {
    resolveCaller: async agentId => ({ userId: 'u1', ...(agentId === undefined ? {} : { agentId }) }),
    isGuardianSession: async sessionId => sessionId === 'guardian-1',
    storeFor: async () => fixture.store,
    graphWriterFor: () => writer,
    skillsRootFor: async () => join(fixture.root, 'skills'),
    isProactiveEnabled: async (_userId, agentId) =>
      agentId !== undefined && options.proactiveByAgent !== undefined && agentId in options.proactiveByAgent
        ? options.proactiveByAgent[agentId]!
        : options.proactive ?? true,
  }
}

function tool(name: string, host: MemoryRecordToolHost) {
  const found = createMemoryRecordTools(host).find(definition => definition.name === name)
  if (found === undefined) throw new Error('missing tool ' + name)
  return found as unknown as { execute(args: Record<string, unknown>, exec: { agent?: { id?: string } }): Promise<Record<string, unknown>> }
}

function searchTool(host: MemoryToolHost) {
  const [definition] = createMemoryTools(host)
  return definition as unknown as { execute(args: Record<string, unknown>, exec: unknown): Promise<MemoryContextToolResult> }
}

/** 写一条普通 fact（fact/ 目录）与三条感知观察（dim 1/2/3），共享查询词「调度网关」。 */
async function seedMixed(fixture: Fixture): Promise<{ normal: string; dim1: string; dim2: string; dim3: string }> {
  const normal = await fixture.store.upsertFact({
    type: 'fact', factKind: 'clarification', key: '调度网关-normal', statement: '调度网关限流阈值是普通事实', privacy: 'normal',
  })
  const dim1 = await fixture.store.writePerceptionEntry({
    type: 'fact', factKind: 'clarification', key: '调度网关-dim1', statement: '调度网关主线观察：目标与主线维度', privacy: 'normal', tags: ['insight'],
  }, 1)
  const dim2 = await fixture.store.writePerceptionEntry({
    type: 'episodic', summary: '调度网关行为规律观察：反复手动限流', privacy: 'normal',
  }, 2)
  const dim3 = await fixture.store.writePerceptionEntry({
    type: 'fact', factKind: 'clarification', key: '调度网关-dim3', statement: '调度网关跨主题观察：队列限流可复用', privacy: 'normal', tags: ['cross_thread'],
  }, 3)
  return { normal: normal.id, dim1: dim1.id, dim2: dim2.id, dim3: dim3.id }
}

describe('索引三段路径（主动感知/0N-维度/<id>.md）', () => {
  it('isPerEntryPath 认三段感知路径，拒绝四层/非法维度前缀', () => {
    expect(isPerEntryPath('主动感知/02-行为规律与摩擦/mem-1.md')).toBe(true)
    expect(isPerEntryPath('主动感知/09-反馈与信任/mem-2.md')).toBe(true)
    expect(isPerEntryPath('fact/mem-3.md')).toBe(true)
    expect(isPerEntryPath('主动感知/02-行为规律与摩擦/子目录/mem-4.md')).toBe(false)
    expect(isPerEntryPath('主动感知/10-不存在/mem-5.md')).toBe(false)
    expect(isPerEntryPath('主动感知/mem-6.md')).toBe(false)
    expect(isPerceptionPath('主动感知/01-主线与目标/mem-7.md')).toBe(true)
    expect(isPerceptionPath('fact/mem-8.md')).toBe(false)
    expect(perceptionDimDir(2)).toBe('02-行为规律与摩擦')
    expect(perceptionDimGlob(3)).toBe('主动感知/03-*')
    expect(() => perceptionDimDir(0)).toThrow(/1–9/u)
    expect(() => perceptionDimDir(10)).toThrow(/1–9/u)
  })

  it('观察写入落三段路径 + 自动 tags + meta populate，listEntries 进召回池', async () => {
    const fixture = await makeFixture()
    const written = await fixture.store.writePerceptionEntry({
      type: 'fact', factKind: 'clarification', key: '摩擦观察', statement: '反复手动重启服务', privacy: 'normal', tags: ['friction'],
    }, 2)
    expect(written.path).toBe(`主动感知/02-行为规律与摩擦/${written.id}.md`)
    const listed = await fixture.store.listEntries()
    const entry = listed.find(candidate => candidate.id === written.id)
    expect(entry?.path).toBe(written.path)
    expect(entry?.tags).toEqual(['dim-2', 'friction', 'perception'])
    // meta 权威行 write 即 populated。
    const metaEntry = await fixture.meta.getEntry(written.id)
    expect(metaEntry?.statement).toBe('反复手动重启服务')
    // 干净 md（零 frontmatter）正文在盘上。
    const text = await readFile(join(fixture.memoryRoot, written.path), 'utf8')
    expect(text).toContain('反复手动重启服务')
    expect(text.startsWith('---')).toBe(false)
  })

  it('FTS sync 覆盖感知目录：观察可被 searchMemoryIndex 召回', async () => {
    const fixture = await makeFixture()
    const ids = await seedMixed(fixture)
    await syncIndex({ actualRoot: fixture.actualRoot, indexPath: fixture.indexPath })
    const hits = await searchMemoryIndex({ indexPath: fixture.indexPath, query: '调度网关', ownerId: 'u1', topK: 50 })
    const hitIds = hits.hits.map(hit => hit.entryId)
    expect(hitIds).toContain(ids.dim1)
    expect(hitIds).toContain(ids.dim2)
    expect(hitIds).toContain(ids.dim3)
    expect(hitIds).toContain(ids.normal)
    const dim2Hit = hits.hits.find(hit => hit.entryId === ids.dim2)
    expect(dim2Hit?.path).toContain('主动感知/02-行为规律与摩擦/')
  })

  it('migrate 恢复遍覆盖感知孤儿：meta 丢行后按正文推断类型重新 populate', async () => {
    const fixture = await makeFixture()
    const written = await fixture.store.writePerceptionEntry({
      type: 'fact', factKind: 'clarification', key: '盲区观察', statement: '反复询问同一知识断层', privacy: 'normal',
    }, 4)
    await fixture.meta.removeEntry(written.id)
    expect(await fixture.meta.getEntry(written.id)).toBeUndefined()
    const result = await fixture.store.migrateToPerEntry()
    expect(result.recovered).toBeGreaterThanOrEqual(1)
    const recovered = await fixture.meta.getEntry(written.id)
    expect(recovered?.type).toBe('fact')
    expect(recovered?.statement).toBe('反复询问同一知识断层')
  })
})

describe('检索三参（include_globs/exclude_globs/dims）', () => {
  it('GLOB 匹配与 SQLite 同构：* 跨 /、? 单字符、字符类、exclude 优先', () => {
    expect(globToRegExp('主动感知/02-*').test('主动感知/02-行为规律与摩擦/mem-1.md')).toBe(true)
    expect(globToRegExp('fact/mem-?.md').test('fact/mem-1.md')).toBe(true)
    expect(globToRegExp('fact/mem-?.md').test('fact/mem-12.md')).toBe(false)
    expect(globToRegExp('主动感知/0[13]-*').test('主动感知/03-跨主题关联/mem-2.md')).toBe(true)
    expect(globToRegExp('主动感知/0[13]-*').test('主动感知/02-行为规律与摩擦/mem-3.md')).toBe(false)
    expect(pathInGlobSet('主动感知/01-主线与目标/mem-4.md', ['主动感知/*'], ['主动感知/01-*'])).toBe(false)
    expect(pathInGlobSet('主动感知/03-跨主题关联/mem-5.md', ['主动感知/*'], ['主动感知/01-*'])).toBe(true)
    expect(pathInGlobSet('fact/mem-6.md', undefined, undefined)).toBe(true)
  })

  it('searchMemoryIndex SQL 预过滤：include OR 命中、exclude 优先', async () => {
    const fixture = await makeFixture()
    const ids = await seedMixed(fixture)
    await syncIndex({ actualRoot: fixture.actualRoot, indexPath: fixture.indexPath })
    const prefix = 'personal/u1/个人记忆图谱'
    const search = (includeGlobs?: string[], excludeGlobs?: string[]) => searchMemoryIndex({
      indexPath: fixture.indexPath, query: '调度网关', ownerId: 'u1', topK: 50,
      ...(includeGlobs === undefined ? {} : { includeGlobs }),
      ...(excludeGlobs === undefined ? {} : { excludeGlobs }),
    })
    const onlyDim1 = await search([`${prefix}/主动感知/01-*`])
    expect(onlyDim1.hits.map(hit => hit.entryId)).toEqual([ids.dim1])
    // include 01∪03 但 exclude 01：exclude 优先，只剩 dim3。
    const excludeWins = await search([`${prefix}/主动感知/01-*`, `${prefix}/主动感知/03-*`], [`${prefix}/主动感知/01-*`])
    expect(excludeWins.hits.map(hit => hit.entryId)).toEqual([ids.dim3])
    // 排除整个感知目录：只剩普通 fact。
    const noPerception = await search(undefined, [`${prefix}/主动感知/*`])
    expect(noPerception.hits.map(hit => hit.entryId)).toEqual([ids.normal])
  })

  it('memory_search dims 展开为 主动感知/0N-* 并入 include；越界 dims 拒绝', async () => {
    const fixture = await makeFixture()
    const ids = await seedMixed(fixture)
    const host = searchHost(fixture)
    const result = await searchTool(host).execute({ query: '调度网关', dims: [1, 3], format: 'json' }, {})
    const personal = result.context.entries.filter(entry => entry.mode === 'personal')
    expect(personal.map(entry => entry.sourceId).sort()).toEqual([ids.dim1, ids.dim3].sort())
    const dim2Only = await searchTool(host).execute({ query: '调度网关', dims: [2], format: 'json' }, {})
    expect(dim2Only.context.entries.filter(entry => entry.mode === 'personal').map(entry => entry.sourceId)).toEqual([ids.dim2])
    for (const bad of [[0], [10], [1.5], ['x']]) {
      await expect(searchTool(host).execute({ query: '调度网关', dims: bad, format: 'json' }, {})).rejects.toThrow(/dims/u)
    }
  })

  it('browse 与 query 同用文件集过滤；无 seam 退化包含匹配仍受三参约束', async () => {
    const fixture = await makeFixture()
    const ids = await seedMixed(fixture)
    const host = searchHost(fixture)
    // browse（无 query）：include fact/* 只剩普通 fact。
    const browse = await searchTool(host).execute({ include_globs: ['fact/*'], format: 'json' }, {})
    expect(browse.context.entries.filter(entry => entry.mode === 'personal').map(entry => entry.sourceId)).toEqual([ids.normal])
    // exclude 优先：include 感知/* + exclude 01-* → dim2/dim3。
    const mixed = await searchTool(host).execute({ include_globs: ['主动感知/*'], exclude_globs: ['主动感知/01-*'], format: 'json' }, {})
    expect(mixed.context.entries.filter(entry => entry.mode === 'personal').map(entry => entry.sourceId).sort()).toEqual([ids.dim2, ids.dim3].sort())
    // 无 FTS seam：包含匹配退化路径同样受 dims 约束。
    const noSeam = searchHost(fixture, { withSeam: false })
    const fallback = await searchTool(noSeam).execute({ query: '调度网关', dims: [3], format: 'json' }, {})
    expect(fallback.context.entries.filter(entry => entry.mode === 'personal').map(entry => entry.sourceId)).toEqual([ids.dim3])
  })
})

describe('开关 gate（proactive.enabled 布尔，无状态机）', () => {
  it('off：感知退出召回（query+browse），普通记忆不受影响；on 恢复', async () => {
    const fixture = await makeFixture()
    const ids = await seedMixed(fixture)
    const off = searchHost(fixture, { proactive: false })
    const queryOff = await searchTool(off).execute({ query: '调度网关', format: 'json' }, {})
    expect(queryOff.context.entries.filter(entry => entry.mode === 'personal').map(entry => entry.sourceId)).toEqual([ids.normal])
    const browseOff = await searchTool(off).execute({ format: 'json' }, {})
    const browseIds = browseOff.context.entries.filter(entry => entry.mode === 'personal').map(entry => entry.sourceId)
    expect(browseIds).toContain(ids.normal)
    expect(browseIds).not.toContain(ids.dim1)
    // off 时显式 dims 定向也排除（exclude 优先于 include∪dims）。
    const dimsOff = await searchTool(off).execute({ query: '调度网关', dims: [1], format: 'json' }, {})
    expect(dimsOff.context.entries.filter(entry => entry.mode === 'personal')).toHaveLength(0)
    const on = searchHost(fixture, { proactive: true })
    const queryOn = await searchTool(on).execute({ query: '调度网关', format: 'json' }, {})
    expect(queryOn.context.entries.filter(entry => entry.mode === 'personal').map(entry => entry.sourceId).sort())
      .toEqual([ids.normal, ids.dim1, ids.dim2, ids.dim3].sort())
  })

  it('off：memory_record dim 写入拒绝，普通记忆写入照常；on 恢复', async () => {
    const fixture = await makeFixture()
    const off = recordHost(fixture, { proactive: false })
    await expect(tool('memory_record', off).execute({
      type: 'fact', factKind: 'clarification', key: '观察', statement: '感知观察', dim: 2,
    }, { agent: { id: 'guardian-1' } })).rejects.toThrow(/proactive/u)
    // 普通记忆（无 dim）不受开关影响。
    const normal = await tool('memory_record', off).execute({
      type: 'fact', factKind: 'clarification', key: '普通事实', statement: '普通记忆照常写入', aliases: ['ordinary memory write'],
    }, { agent: { id: 'guardian-1' } })
    expect(normal.ok).toBe(true)
    const on = recordHost(fixture, { proactive: true })
    const observation = await tool('memory_record', on).execute({
      type: 'fact', factKind: 'clarification', key: '观察', statement: '感知观察', dim: 2, tags: ['friction'], aliases: ['perception observation'],
    }, { agent: { id: 'guardian-1' } })
    expect(observation.ok).toBe(true)
    expect(observation.path).toBe(`主动感知/02-行为规律与摩擦/${observation.id as string}.md`)
    // dim 越界拒绝；sop 不是观察类型。
    await expect(tool('memory_record', on).execute({
      type: 'fact', factKind: 'clarification', key: 'x', statement: 'y', dim: 12,
    }, { agent: { id: 'guardian-1' } })).rejects.toThrow(/dim/u)
    await expect(tool('memory_record', on).execute({
      type: 'sop', slug: 'x', title: 'X', trigger: 't', steps: ['s'], dim: 2,
    }, { agent: { id: 'guardian-1' } })).rejects.toThrow(/sop/u)
  })

  it('per-agent switch: dim write checks the calling agent policy through the host callback', async () => {
    const fixture = await makeFixture()
    const host = recordHost(fixture, { proactiveByAgent: { 'bot-off': false, 'bot-on': true } })
    const exec = (agentId: string) => ({ agent: { id: 'guardian-1', session: { header: { agentId } } } })
    await expect(tool('memory_record', host).execute({
      type: 'fact', factKind: 'clarification', key: '观察', statement: '感知观察', dim: 1,
    }, exec('bot-off'))).rejects.toThrow(/proactive/u)
    const written = await tool('memory_record', host).execute({
      type: 'fact', factKind: 'clarification', key: '观察', statement: '感知观察', dim: 1, aliases: ['perception obs'],
    }, exec('bot-on'))
    expect(written.ok).toBe(true)
  })
})

describe('dream 扩字段（主线/承诺 scene frontmatter）', () => {
  it('create 写 type=long_term_thread + 六扩字段，list/get 暴露；update 推进 stage', async () => {
    const fixture = await makeFixture()
    const host = recordHost(fixture)
    const created = await tool('memory_scenes', host).execute({
      action: 'create', title: '主动 Agent 内核设计', cues: '主动 agent 内核 proactive kernel 设计',
      memberPaths: [], type: 'long_term_thread', stage: 'designing',
      mention_sessions: ['s-10', 's-12'], open_questions: ['后台唤醒配额如何控制'],
      allow_proactive_work: true, last_active_at: NOW,
    }, { agent: { id: 'guardian-1' } })
    expect(created.ok).toBe(true)
    const sceneId = created.id as string
    const text = await readFile(join(fixture.memoryRoot, 'scenes', `${sceneId}.md`), 'utf8')
    expect(text).toContain('type: long_term_thread')
    expect(text).toContain('stage: designing')
    expect(text).toContain('allow_proactive_work: true')
    expect(text).toContain('mention_sessions: [s-10, s-12]')
    // due_at 缺省=无截止（长期主线）。
    expect(text).not.toContain('due_at')
    const listed = await tool('memory_scenes', host).execute({ action: 'list' }, { agent: { id: 'guardian-1' } })
    const scene = (listed.scenes as Array<Record<string, unknown>>).find(candidate => candidate.id === sceneId)
    expect(scene?.type).toBe('long_term_thread')
    expect(scene?.stage).toBe('designing')
    expect(scene?.allow_proactive_work).toBe(true)
    expect(scene?.mention_sessions).toEqual(['s-10', 's-12'])
    expect(scene?.open_questions).toEqual(['后台唤醒配额如何控制'])
    const got = await tool('memory_scenes', host).execute({ action: 'get', sceneId }, { agent: { id: 'guardian-1' } })
    expect(got.type).toBe('long_term_thread')
    expect(got.last_active_at).toBe(NOW)
    // update 推进 stage + 补 due_at。
    await tool('memory_scenes', host).execute({
      action: 'update', sceneId, stage: 'implementing', due_at: '2026-12-20T00:00:00.000Z',
    }, { agent: { id: 'guardian-1' } })
    const updated = await readFile(join(fixture.memoryRoot, 'scenes', `${sceneId}.md`), 'utf8')
    expect(updated).toContain('stage: implementing')
    expect(updated).toContain('due_at: "2026-12-20T00:00:00.000Z"')
  })

  it('commitment 节点无成员也不被空场景归档；非法 type/stage 拒绝', async () => {
    const fixture = await makeFixture()
    const host = recordHost(fixture)
    const scopeRoot = join(fixture.actualRoot, 'personal', 'u1')
    const writer = new MemoryGraphWriter({ scopeRoot })
    const created = await tool('memory_scenes', host).execute({
      action: 'create', title: '周五前发报告给李老师', cues: '承诺 commitment 报告 李老师',
      memberPaths: [], type: 'commitment', due_at: '2026-12-12T00:00:00.000Z', stage: 'exploring',
    }, { agent: { id: 'guardian-1' } })
    const sceneId = created.id as string
    // 空 sync：普通空场景会被归档，commitment/主线节点豁免。
    await writer.syncScenes([])
    const scenes = await writer.listScenes()
    const commitment = scenes.find(scene => scene.id === sceneId)
    expect(commitment?.archived).toBe(false)
    expect(commitment?.type).toBe('commitment')
    expect(commitment?.due_at).toBe('2026-12-12T00:00:00.000Z')
    await expect(tool('memory_scenes', host).execute({
      action: 'create', title: '非法节点', cues: 'x', memberPaths: [], type: 'bogus',
    }, { agent: { id: 'guardian-1' } })).rejects.toThrow(/long_term_thread/u)
    await expect(tool('memory_scenes', host).execute({
      action: 'update', sceneId, stage: 'bogus',
    }, { agent: { id: 'guardian-1' } })).rejects.toThrow(/stage/u)
  })
})

describe('cue 扩写与观察聚类排除', () => {
  it('cue=普通记忆 tags=[cue,conditional]+未来场景 aliases，FTS 可召回', async () => {
    const fixture = await makeFixture()
    const host = recordHost(fixture)
    const written = await tool('memory_record', host).execute({
      type: 'lesson', errorSignature: '部署失败回滚时机', context: '以后遇到部署失败就先回滚再排查',
      solution: '先回滚再排查根因', aliases: ['部署失败时', 'deployment failure', '回滚时机', 'rollback timing'],
      tags: ['cue', 'conditional'],
    }, { agent: { id: 'guardian-1' } })
    expect(written.ok).toBe(true)
    const entry = await fixture.store.getEntry(written.id as string)
    expect(entry?.tags).toEqual(['cue', 'conditional'])
    await syncIndex({ actualRoot: fixture.actualRoot, indexPath: fixture.indexPath })
    const hits = await searchMemoryIndex({ indexPath: fixture.indexPath, query: 'deployment failure', ownerId: 'u1', topK: 10 })
    expect(hits.hits.map(hit => hit.entryId)).toContain(written.id)
  })

  it('感知观察不挂 scene 不进聚类、不计未归属；普通条目照常聚类', async () => {
    const fixture = await makeFixture()
    const host = recordHost(fixture)
    const ids = await seedMixed(fixture)
    // 两条同会话普通 lesson：应聚成派生场景。
    for (const signature of ['限流配置错误一', '限流配置错误二']) {
      await tool('memory_record', host).execute({
        type: 'lesson', errorSignature: signature, context: '调度网关限流配置', solution: '核对阈值',
        aliases: ['限流', 'rate limit'], tags: ['网关'],
      }, { agent: { id: 'guardian-1', session: { id: 'session-a', seq: 10 } } } as never)
    }
    const synced = await tool('memory_scenes', host).execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    expect(synced.ok).toBe(true)
    const unassigned = synced.unassignedPaths as string[]
    expect(unassigned.some(path => path.startsWith('主动感知/'))).toBe(false)
    const scenes = synced.scenes as Array<{ members: number }>
    // 感知观察不进任何簇：派生场景成员只来自普通条目。
    const writer = new MemoryGraphWriter({ scopeRoot: join(fixture.actualRoot, 'personal', 'u1') })
    const listed = await writer.listScenes()
    for (const scene of listed) {
      expect(scene.members.some(member => member.startsWith('主动感知/'))).toBe(false)
    }
    expect(scenes.length).toBeGreaterThanOrEqual(1)
    // 感知条目仍在召回池（不因聚类排除而丢召回）。
    const all = await fixture.store.listEntries()
    expect(all.map(entry => entry.id)).toContain(ids.dim2)
  })
})

// ---------------------------------------------------------------------------
// F2 回归：写入→索引触发链（生产同构 3s 新鲜窗）
// ---------------------------------------------------------------------------

/**
 * 生产同构宿主：搜索侧 syncKnowledgeIndex(false) 带 3s 新鲜窗（并发 sync 刚完成
 * 时跳过扫描），写入侧 indexAfterWrite 强制绕窗（与 index.ts 的 memoryRecordHost
 * 同链）。时钟可注入、由测试显式推进，排除真实计时抖动。
 */
function windowedHosts(fixture: Fixture, options: { proactive?: boolean } = {}) {
  const clock = { now: 1_000_000 }
  let lastStats: unknown
  let lastSyncAt = 0
  const syncKnowledgeIndex = async (force = false): Promise<void> => {
    if (!force && lastStats !== undefined && clock.now - lastSyncAt < 3_000) return
    await syncIndex({ actualRoot: fixture.actualRoot, indexPath: fixture.indexPath })
    lastStats = {}
    lastSyncAt = clock.now
  }
  const prefix = relative(fixture.actualRoot, fixture.memoryRoot).split(sep).join('/')
  const search: MemoryToolHost = {
    resolveCaller: async () => viewer,
    usersRoot: fixture.usersRoot,
    personalMemoryRoot: () => fixture.memoryRoot,
    loadGraphs: async () => [],
    canManage: async () => false,
    isMemoryEnabled: async () => true,
    isProactiveEnabled: async () => options.proactive ?? true,
    memoryMeta: () => fixture.meta,
    searchPersonalMemory: async (_memoryRoot: string, query: string, filters?: { includeGlobs?: string[]; excludeGlobs?: string[] }) => {
      await syncKnowledgeIndex(false)
      const result = await searchMemoryIndex({
        indexPath: fixture.indexPath,
        query,
        ownerId: 'u1',
        topK: 200,
        ...(filters?.includeGlobs === undefined || filters.includeGlobs.length === 0 ? {} : { includeGlobs: filters.includeGlobs.map(glob => `${prefix}/${glob}`) }),
        ...(filters?.excludeGlobs === undefined || filters.excludeGlobs.length === 0 ? {} : { excludeGlobs: filters.excludeGlobs.map(glob => `${prefix}/${glob}`) }),
      })
      return result.hits.map(hit => hit.entryId)
    },
  }
  const writer = new MemoryGraphWriter({ scopeRoot: join(fixture.actualRoot, 'personal', 'u1') })
  const record = (withIndexSeam: boolean): MemoryRecordToolHost => ({
    resolveCaller: async () => ({ userId: 'u1' }),
    isGuardianSession: async sessionId => sessionId === 'guardian-1',
    storeFor: async () => fixture.store,
    graphWriterFor: () => writer,
    skillsRootFor: async () => join(fixture.root, 'skills'),
    isProactiveEnabled: async () => options.proactive ?? true,
    ...(withIndexSeam ? { indexAfterWrite: () => syncKnowledgeIndex(true) } : {}),
  })
  return { clock, search, record, primeWindow: () => syncKnowledgeIndex(true) }
}

const personalIds = (result: MemoryContextToolResult): string[] =>
  result.context.entries.filter(entry => entry.mode === 'personal').map(entry => entry.sourceId)

describe('F2 回归：增量写入→索引触发链（生产同构 3s 新鲜窗）', () => {
  it('并发 sync 预置新鲜窗后，tool 增量写感知：窗内 dims/include_globs/默认 query/browse 立即命中', async () => {
    const fixture = await makeFixture()
    const hosts = windowedHosts(fixture)
    // 并发搜索刚完成一次 sync：新鲜窗生效，搜索侧非强制 sync 将被跳过。
    await hosts.primeWindow()
    hosts.clock.now += 500
    const dim1 = await tool('memory_record', hosts.record(true)).execute({
      type: 'fact', factKind: 'clarification', key: '调度网关-dim1', statement: '调度网关主线观察：目标与主线维度', privacy: 'normal', dim: 1, aliases: ['scheduling gateway', 'mainline observation'],
    }, { agent: { id: 'guardian-1' } })
    const dim3 = await tool('memory_record', hosts.record(true)).execute({
      type: 'fact', factKind: 'clarification', key: '调度网关-dim3', statement: '调度网关跨主题观察：队列限流可复用', privacy: 'normal', dim: 3, aliases: ['scheduling gateway', 'cross-thread observation'],
    }, { agent: { id: 'guardian-1' } })
    expect(dim1.ok).toBe(true)
    expect(dim3.ok).toBe(true)
    // 全程仍在新鲜窗内（<3s）：无写后强制触发时这里就是验收现场的 personal:0。
    const dims = await searchTool(hosts.search).execute({ query: '调度网关', dims: [1, 3], format: 'json' }, {})
    expect(personalIds(dims).sort()).toEqual([dim1.id as string, dim3.id as string].sort())
    const globs = await searchTool(hosts.search).execute({ query: '调度网关', include_globs: ['主动感知/*'], format: 'json' }, {})
    expect(personalIds(globs).sort()).toEqual([dim1.id as string, dim3.id as string].sort())
    const plain = await searchTool(hosts.search).execute({ query: '调度网关', format: 'json' }, {})
    expect(personalIds(plain)).toEqual(expect.arrayContaining([dim1.id as string, dim3.id as string]))
    const browse = await searchTool(hosts.search).execute({ format: 'json' }, {})
    expect(personalIds(browse)).toEqual(expect.arrayContaining([dim1.id as string, dim3.id as string]))
  })

  it('对照：无 indexAfterWrite seam 时窗内搜索 personal:0；窗过期后搜索侧 sync 兜底命中', async () => {
    const fixture = await makeFixture()
    const hosts = windowedHosts(fixture)
    await hosts.primeWindow()
    const written = await tool('memory_record', hosts.record(false)).execute({
      type: 'fact', factKind: 'clarification', key: '调度网关-dim1', statement: '调度网关主线观察：目标与主线维度', privacy: 'normal', dim: 1, aliases: ['scheduling gateway', 'mainline observation'],
    }, { agent: { id: 'guardian-1' } })
    expect(written.ok).toBe(true)
    // F2 机制钉死：写入成功但索引未触发，新鲜窗内的搜索用旧快照回答。
    const dims = await searchTool(hosts.search).execute({ query: '调度网关', dims: [1], format: 'json' }, {})
    expect(personalIds(dims)).toHaveLength(0)
    // 窗过期后搜索侧 sync 兜底：扫描路径本身覆盖感知根（0.6.71 四改有效）。
    hosts.clock.now += 3_001
    const later = await searchTool(hosts.search).execute({ query: '调度网关', dims: [1], format: 'json' }, {})
    expect(personalIds(later)).toEqual([written.id as string])
  })

  it('普通类型增量写入同链立即命中（窗内 query+browse）', async () => {
    const fixture = await makeFixture()
    const hosts = windowedHosts(fixture)
    await hosts.primeWindow()
    const written = await tool('memory_record', hosts.record(true)).execute({
      type: 'fact', factKind: 'clarification', key: '调度网关-normal', statement: '调度网关限流阈值是普通事实', privacy: 'normal', aliases: ['scheduling gateway', 'rate limit threshold'],
    }, { agent: { id: 'guardian-1' } })
    expect(written.ok).toBe(true)
    const query = await searchTool(hosts.search).execute({ query: '调度网关', format: 'json' }, {})
    expect(personalIds(query)).toEqual([written.id as string])
    const browse = await searchTool(hosts.search).execute({ format: 'json' }, {})
    expect(personalIds(browse)).toContain(written.id as string)
  })

  it('off：感知退出 query/dims/browse，普通记忆不受影响（窗内宿主）', async () => {
    const fixture = await makeFixture()
    const on = windowedHosts(fixture, { proactive: true })
    await on.primeWindow()
    const dim1 = await tool('memory_record', on.record(true)).execute({
      type: 'fact', factKind: 'clarification', key: '调度网关-dim1', statement: '调度网关主线观察：目标与主线维度', privacy: 'normal', dim: 1, aliases: ['scheduling gateway', 'mainline observation'],
    }, { agent: { id: 'guardian-1' } })
    const normal = await tool('memory_record', on.record(true)).execute({
      type: 'fact', factKind: 'clarification', key: '调度网关-normal', statement: '调度网关限流阈值是普通事实', privacy: 'normal', aliases: ['scheduling gateway', 'rate limit threshold'],
    }, { agent: { id: 'guardian-1' } })
    const off = windowedHosts(fixture, { proactive: false })
    const queryOff = await searchTool(off.search).execute({ query: '调度网关', format: 'json' }, {})
    expect(personalIds(queryOff)).toEqual([normal.id as string])
    const dimsOff = await searchTool(off.search).execute({ query: '调度网关', dims: [1], format: 'json' }, {})
    expect(personalIds(dimsOff)).toHaveLength(0)
    const browseOff = await searchTool(off.search).execute({ format: 'json' }, {})
    expect(personalIds(browseOff)).toContain(normal.id as string)
    expect(personalIds(browseOff)).not.toContain(dim1.id as string)
  })

  it('索引触发失败不吞写入结果（best-effort）；无 seam 的旧宿主写入照常', async () => {
    const fixture = await makeFixture()
    const host = recordHost(fixture)
    host.indexAfterWrite = async () => { throw new Error('index down') }
    const written = await tool('memory_record', host).execute({
      type: 'fact', factKind: 'clarification', key: '观察', statement: '感知观察', privacy: 'normal', dim: 2, aliases: ['perception observation'],
    }, { agent: { id: 'guardian-1' } })
    expect(written.ok).toBe(true)
    // 旧宿主（无 seam）：写入不受影响，索引由后续搜索兜底。
    const legacy = await tool('memory_record', recordHost(fixture)).execute({
      type: 'fact', factKind: 'clarification', key: '旧宿主', statement: '无 seam 写入照常', privacy: 'normal', dim: 3, aliases: ['legacy host write'],
    }, { agent: { id: 'guardian-1' } })
    expect(legacy.ok).toBe(true)
  })
})
