import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { GraphManifest, LoadedGraph, LoadedGraphNode } from '../src/graphModel.ts'
import { loadGraph } from '../src/graphModel.ts'
import type { GraphViewer } from '../src/graphPolicy.ts'
import { BindingStore, type PersonalBinding } from '../src/memoryBindings.ts'
import { MemoryStore } from '../src/memoryStore.ts'
import { MemoryGraphWriter } from '../src/memoryGraphWriter.ts'
import { clusterMemoryScenes, sceneSpecFromCluster } from '../src/memoryScenes.ts'
import { indexPathFor, searchMemoryIndex, syncIndex } from '../src/ftsIndex.ts'
import {
  createMemoryTools,
  type MemoryContextToolResult,
  type MemoryGuardianToolResult,
  type MemoryToolHost,
} from '../src/memoryTools.ts'

const NOW = '2026-11-12T11:00:00.000Z'

function manifest(overrides: Partial<GraphManifest> = {}): GraphManifest {
  return {
    schemaVersion: 1,
    id: 'g1',
    name: '采购制度图谱',
    scope: 'department:D1',
    version: 3,
    status: 'published',
    createdAt: NOW,
    updatedAt: NOW,
    tags: [],
    visibility: 'department',
    nodes: [],
    edges: [],
    ...overrides,
  }
}

function node(id: string, path: string, overrides: Partial<LoadedGraphNode> = {}): LoadedGraphNode {
  return {
    id,
    path,
    type: 'policy',
    title: id,
    authority: 'advisory',
    internalizable: true,
    origin: 'human',
    reviewStatus: 'approved',
    tags: [],
    sourceRefs: [],
    missing: false,
    ...overrides,
  }
}

function binding(overrides: Partial<PersonalBinding> = {}): PersonalBinding {
  return {
    userId: 'u1',
    sourceType: 'node',
    sourceId: 'node-a',
    graphId: 'g1',
    mode: 'subscribe',
    sourceVersion: 3,
    sourceCommit: 'commit-3',
    lineage: {},
    status: 'active',
    updatedAt: NOW,
    ...overrides,
  }
}

function reader(overrides: Partial<GraphViewer> = {}): GraphViewer {
  return {
    userId: 'u1',
    isAdmin: false,
    isSuperAdmin: false,
    departmentCode: 'D1',
    visibleDepartmentCodes: ['D1'],
    ...overrides,
  }
}

function configManager(overrides: Partial<GraphViewer> = {}): GraphViewer {
  return reader({
    isAdmin: true,
    manageableDepartmentCodes: ['D1'],
    ...overrides,
  })
}

async function writeDocument(root: string, relPath: string, frontMatter: string, body: string): Promise<void> {
  const target = join(root, relPath)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, `---\n${frontMatter}\n---\n\n${body}\n`)
}

interface Fixture {
  root: string
  usersRoot: string
  graph: LoadedGraph
  store: BindingStore
}

async function makeFixture(): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), 'kb-memory-tools-'))
  const usersRoot = join(root, 'users')
  await writeDocument(root, '制度/采购制度.md',
    'id: node-a\ntitle: 采购制度\nauthority: canonical\norigin: human\nreviewStatus: approved',
    '采购正文：差旅标准 500 元。')

  const graph: LoadedGraph = {
    manifest: manifest(),
    root,
    nodes: [node('node-a', '制度/采购制度.md', { title: '采购制度', authority: 'canonical' })],
    edges: [],
    issues: [],
  }
  return { root, usersRoot, graph, store: new BindingStore(usersRoot) }
}

function makeHost(
  fixture: Fixture,
  viewer: GraphViewer,
  canManage: boolean,
  memoryEnabled = true,
  personalMemoryRoot?: string,
  sharedGraphs: LoadedGraph[] = [],
): MemoryToolHost {
  return {
    resolveCaller: async () => viewer,
    usersRoot: fixture.usersRoot,
    ...(personalMemoryRoot === undefined ? {} : { personalMemoryRoot: () => personalMemoryRoot }),
    loadGraphs: async () => [fixture.graph],
    ...(sharedGraphs.length === 0 ? {} : { loadSharedGraphs: async () => sharedGraphs }),
    canManage: async () => canManage,
    isMemoryEnabled: async () => memoryEnabled,
  }
}

describe('memory_context tool', () => {
  let fixture: Fixture

  beforeEach(async () => {
    fixture = await makeFixture()
    await fixture.store.set(binding())
  })

  afterEach(async () => {
    await rm(fixture.root, { recursive: true, force: true })
  })

  it('keeps department policy and redlines but drops personal copies when paused', async () => {
    // A department redline subscription and a personal internalized branch.
    await writeDocument(fixture.root, '策略/安全红线.md',
      'id: node-c\ntitle: 安全红线\nauthority: redline\norigin: human\nreviewStatus: approved',
      '红线正文：禁止外发客户数据。')
    fixture.graph.nodes.push(node('node-c', '策略/安全红线.md', {
      title: '安全红线',
      type: 'policy',
      authority: 'redline',
    }))
    await fixture.store.set(binding({ sourceType: 'node', sourceId: 'node-c', mode: 'subscribe' }))

    await writeDocument(fixture.root, '流程/审批流程.md',
      'id: node-b\ntitle: 审批流程\nauthority: advisory',
      '审批正文：三级审批。')
    fixture.graph.nodes.push(node('node-b', '流程/审批流程.md', { title: '审批流程', type: 'procedure' }))
    const branch = join(fixture.usersRoot, 'u1', 'memory', 'g1')
    await mkdir(branch, { recursive: true })
    await writeFile(join(branch, 'node-b.md'),
      '---\nid: node-b\ntitle: 审批流程（个人）\nauthority: advisory\n---\n\n本地内化正文：我的私有审批笔记。\n')
    await fixture.store.set(binding({ sourceType: 'node', sourceId: 'node-b', mode: 'internalize', localPath: 'memory/g1/node-b.md' }))

    const memoryRoot = join(fixture.root, 'personal', 'u1', '个人记忆图谱')
    const store = new MemoryStore(memoryRoot, { now: () => new Date(NOW) })
    await store.upsertPreference({ type: 'preference', topic: '汇报', value: '先讲结论', displayTitle: '汇报先讲结论', privacy: 'normal' })

    const [contextTool] = createMemoryTools(makeHost(fixture, reader(), false, false, memoryRoot))
    // includeUniversal keeps the department policy/redline surface under test;
    // default recall excludes must entries (they are resident in AGENTS.md).
    const result = await contextTool!.execute({ format: 'markdown', includeUniversal: true }, {} as never) as unknown as MemoryContextToolResult

    expect(result.paused).toBe(true)
    expect(result.rendered).toContain('Personal memory is paused')
    const ids = result.context.entries.map(entry => entry.sourceId)
    expect(ids).toContain('node-a')
    expect(ids).toContain('node-c')
    expect(ids).not.toContain('node-b')
    expect(result.context.entries.find(entry => entry.sourceId === 'node-c')?.nonOverridable).toBe(true)
    expect(result.context.personalCount).toBe(0)
    expect(result.rendered).toContain('[MUST enforced] 安全红线')
    expect(result.rendered).not.toContain('本地内化正文')
    expect(result.rendered).not.toContain('[PERSONAL]')
  })

  it('memory_search query recalls personal entries via the FTS seam, ranked and paginated', async () => {
    const memoryRoot = join(fixture.root, 'personal', 'u1', '个人记忆图谱')
    const store = new MemoryStore(memoryRoot, { now: () => new Date(NOW) })
    const hit = await store.upsertPreference({ type: 'preference', topic: '住宿标准', value: '出差住宿每晚五百元', privacy: 'normal' })
    await store.upsertPreference({ type: 'preference', topic: '无关主题', value: '完全无关的内容', privacy: 'normal' })
    const indexPath = indexPathFor(join(fixture.root, 'index'))
    const host: MemoryToolHost = {
      ...makeHost(fixture, reader(), false, true, memoryRoot),
      searchPersonalMemory: async (_root, query) => {
        await syncIndex({ actualRoot: fixture.root, indexPath })
        const result = await searchMemoryIndex({ indexPath, query, ownerId: 'u1', topK: 200 })
        return result.hits.map(entry => entry.entryId)
      },
    }
    const [searchTool] = createMemoryTools(host)
    const result = await searchTool!.execute({ query: '住宿标准', format: 'json' }, {} as never) as unknown as MemoryContextToolResult
    const personal = result.context.entries.filter(entry => entry.mode === 'personal')
    // 只召回命中的 entry，无关 entry 不返回；分页字段保留。
    expect(personal.map(entry => entry.sourceId)).toEqual([hit.id])
    expect(personal[0]?.ftsRank).toBe(1)
    // 两阶段第一轮：命中片段以 snippet 形式返回。
    expect(personal[0]?.snippet).toBe(true)
    expect(result.context.total).toBe(result.context.entries.length)
    expect(result.context.hasMore).toBe(false)
    // 无 query 时仍是全量浏览（两条个人 entry 都在）。
    const browse = await searchTool!.execute({ format: 'json' }, {} as never) as unknown as MemoryContextToolResult
    expect(browse.context.entries.filter(entry => entry.mode === 'personal')).toHaveLength(2)
  })

  it('returns shared department memory when enabled and keeps it when paused', async () => {
    const sharedRoot = join(fixture.root, 'department', 'D1')
    await writeDocument(sharedRoot, '记忆共享/mp-shared.md',
      'id: mem-mp-shared\ntitle: 部门周报结论先行\ntype: topic\nauthority: advisory\nreviewStatus: approved\nscope: department:D1',
      '部门周报先写结论，再列数据。')
    const sharedGraph: LoadedGraph = {
      manifest: manifest({
        id: 'shared-memory',
        name: '部门共享记忆',
        scope: 'department:D1',
        version: 2,
        visibility: 'department',
      }),
      root: sharedRoot,
      nodes: [node('mem-mp-shared', '记忆共享/mp-shared.md', {
        title: '部门周报结论先行',
        type: 'topic',
        authority: 'advisory',
      })],
      edges: [],
      issues: [],
    }

    const memoryRoot = join(fixture.root, 'personal', 'u1', '个人记忆图谱')
    const store = new MemoryStore(memoryRoot, { now: () => new Date(NOW) })
    await store.upsertPreference({ type: 'preference', topic: '汇报', value: '先讲结论', displayTitle: '汇报先讲结论', privacy: 'normal' })

    const [enabledTool] = createMemoryTools(makeHost(fixture, reader(), false, true, memoryRoot, [sharedGraph]))
    const enabled = await enabledTool!.execute({ format: 'markdown' }, {} as never) as unknown as MemoryContextToolResult
    expect(enabled.context.sharedCount).toBe(1)
    expect(enabled.context.personalCount).toBe(1)
    expect(enabled.rendered).toContain('[SHARED] 部门周报结论先行')

    const [pausedTool] = createMemoryTools(makeHost(fixture, reader(), false, false, memoryRoot, [sharedGraph]))
    const paused = await pausedTool!.execute({ format: 'markdown' }, {} as never) as unknown as MemoryContextToolResult
    expect(paused.paused).toBe(true)
    expect(paused.context.sharedCount).toBe(1)
    expect(paused.context.personalCount).toBe(0)
    expect(paused.rendered).toContain('[SHARED] 部门周报结论先行')
    expect(paused.rendered).not.toContain('[PERSONAL]')
  })

  it('returns a markdown context with live proxy content', async () => {
    const [contextTool] = createMemoryTools(makeHost(fixture, reader(), false))
    const result = await contextTool!.execute({ format: 'markdown', includeUniversal: true }, {} as never) as unknown as MemoryContextToolResult

    expect(result.ok).toBe(true)
    expect(result.format).toBe('markdown')
    expect(result.rendered).toContain('# Memory context (u1)')
    expect(result.rendered).toContain('采购制度')
    expect(result.rendered).toContain('差旅标准 500 元')
    expect(result.rendered).toContain('mode: subscribe')
    expect(result.context.entries).toHaveLength(1)

    // The proxy reads the document live on every call.
    await writeDocument(fixture.root, '制度/采购制度.md',
      'id: node-a\ntitle: 采购制度\nauthority: canonical\norigin: human\nreviewStatus: approved',
      '采购正文：差旅标准 900 元。')
    const again = await contextTool!.execute({ format: 'markdown', includeUniversal: true }, {} as never) as unknown as MemoryContextToolResult
    expect(again.rendered).toContain('差旅标准 900 元')
    expect(again.rendered).not.toContain('差旅标准 500 元')
  })

  it('excludes universal must entries by default; includeUniversal pulls them back', async () => {
    const memoryRoot = join(fixture.root, 'personal', 'u1', '个人记忆图谱')
    const store = new MemoryStore(memoryRoot, { now: () => new Date(NOW) })
    await store.upsertPreference({ type: 'preference', topic: '汇报', value: '先讲结论', displayTitle: '汇报先讲结论', privacy: 'normal' })
    // A redline subscription: excluded by default, leading when included.
    await writeDocument(fixture.root, '策略/安全红线.md',
      'id: node-c\ntitle: 安全红线\nauthority: redline\norigin: human\nreviewStatus: approved',
      '红线正文：禁止外发客户数据。')
    fixture.graph.nodes.push(node('node-c', '策略/安全红线.md', { title: '安全红线', type: 'policy', authority: 'redline' }))
    await fixture.store.set(binding({ sourceType: 'node', sourceId: 'node-c', mode: 'subscribe' }))
    const [searchTool] = createMemoryTools(makeHost(fixture, reader(), false, true, memoryRoot))

    // Default: reference/scene memory only; the canonical proxy is must → out.
    const dflt = await searchTool!.execute({ format: 'markdown' }, {} as never) as unknown as MemoryContextToolResult
    expect(dflt.context.includeUniversal).toBe(false)
    expect(dflt.context.entries.some(entry => entry.strength === 'must')).toBe(false)
    expect(dflt.context.entries.some(entry => entry.sourceId === 'node-a')).toBe(false)
    expect(dflt.context.personalCount).toBe(1)
    expect(dflt.context.total).toBe(1)
    // The hidden redline does not print the system-policy marker.
    expect(dflt.context.systemPolicy).toBe('')
    expect(dflt.context.redlineCount).toBe(0)
    expect(dflt.rendered).toContain('resident in AGENTS.md')
    expect(dflt.rendered).not.toContain('[MUST]')

    // includeUniversal=true: must entries return and keep their leading order.
    const withUniversal = await searchTool!.execute({ format: 'markdown', includeUniversal: true }, {} as never) as unknown as MemoryContextToolResult
    expect(withUniversal.context.includeUniversal).toBe(true)
    expect(withUniversal.context.entries[0]?.sourceId).toBe('node-c')
    expect(withUniversal.context.total).toBe(3)
    expect(withUniversal.context.systemPolicy).not.toBe('')
    expect(withUniversal.rendered).toContain('[MUST enforced] 安全红线')
    expect(withUniversal.rendered).toContain('[MUST] 采购制度')
    expect(withUniversal.rendered).not.toContain('resident in AGENTS.md')
  })

  it('query recall is two-stage: scene summary + snippets, members not expanded; must rules still lead when included', async () => {
    const scopeRoot = join(fixture.root, 'personal', 'u1')
    const memoryRoot = join(scopeRoot, '个人记忆图谱')
    const store = new MemoryStore(memoryRoot, { now: () => new Date(NOW) })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: '指标口径', statement: '先查上游再下结论', sourceSession: 'session-1', privacy: 'normal' })
    await store.upsertLesson({ type: 'lesson', errorSignature: '口径取错', context: '指标排查', solution: '先对齐口径再跑数', aliases: ['口径', 'caliber'], sourceSession: 'session-1', privacy: 'normal' })
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => new Date(NOW) })
    const listed = await store.listEntries()
    const specs = clusterMemoryScenes(listed.map(entry => ({
      id: entry.id, type: entry.type, path: entry.path, title: entry.id,
      ...(entry.sourceSession === undefined ? {} : { sourceSession: entry.sourceSession }),
    }))).map(sceneSpecFromCluster)
    await writer.syncScenes(specs)
    const sceneId = specs[0]!.id
    await writer.updateScene(sceneId, { title: '指标口径任务', cues: '指标口径 / metric definition；别名: 口径, caliber' })
    const personalGraph = await loadGraph(scopeRoot, 'personal-memory')

    const host: MemoryToolHost = {
      ...makeHost(fixture, reader(), false, true, memoryRoot),
      loadGraphs: async () => [fixture.graph, personalGraph],
    }
    const [searchTool] = createMemoryTools(host)
    const result = await searchTool!.execute({ query: '口径', format: 'markdown', includeUniversal: true }, {} as never) as unknown as MemoryContextToolResult
    const entries = result.context.entries
    // The must rule leads; the hit scene summary follows; snippets come after.
    expect(entries[0]?.sourceId).toBe('node-a')
    expect(entries[1]?.mode).toBe('scene')
    const scene = entries.find(entry => entry.mode === 'scene')!
    expect(scene).toMatchObject({ sourceId: sceneId, title: '指标口径任务', memberCount: 2 })
    const personal = entries.filter(entry => entry.mode === 'personal')
    expect(personal).toHaveLength(2)
    for (const entry of personal) expect(entry.snippet).toBe(true)
    expect(result.rendered).toContain('[SCENE] 指标口径任务')
    expect(result.rendered).toContain('memory_scenes(action=get')

    // Default recall drops the must rule but keeps the scene summary + snippets.
    const dflt = await searchTool!.execute({ query: '口径', format: 'json' }, {} as never) as unknown as MemoryContextToolResult
    expect(dflt.context.entries.some(entry => entry.strength === 'must')).toBe(false)
    expect(dflt.context.entries[0]?.mode).toBe('scene')
  })

  it('reads the caller\'s MemoryStore entries when enabled and hides them when paused', async () => {
    const memoryRoot = join(fixture.root, 'personal', 'u1', '个人记忆图谱')
    const store = new MemoryStore(memoryRoot, { now: () => new Date(NOW) })
    await store.upsertPreference({
      type: 'preference',
      topic: '汇报',
      value: '先讲结论',
      displayTitle: '汇报先讲结论',
      privacy: 'normal',
    })

    const [enabledTool] = createMemoryTools(makeHost(fixture, reader(), false, true, memoryRoot))
    const enabledResult = await enabledTool!.execute({ format: 'markdown' }, {} as never) as unknown as MemoryContextToolResult
    expect(enabledResult.context.personalCount).toBe(1)
    expect(enabledResult.rendered).toContain('[PERSONAL] 汇报先讲结论')
    expect(enabledResult.rendered).toContain('先讲结论')

    const [pausedTool] = createMemoryTools(makeHost(fixture, reader(), false, false, memoryRoot))
    const pausedResult = await pausedTool!.execute({ format: 'markdown' }, {} as never) as unknown as MemoryContextToolResult
    expect(pausedResult.paused).toBe(true)
    expect(pausedResult.context.personalCount).toBe(0)
    expect(pausedResult.rendered).not.toContain('汇报先讲结论')
  })

  it('returns parseable JSON without size truncation', async () => {
    const [contextTool] = createMemoryTools(makeHost(fixture, reader(), false))
    const result = await contextTool!.execute({ format: 'json', maxChars: 0, includeUniversal: true }, {} as never) as unknown as MemoryContextToolResult

    const parsed = JSON.parse(result.rendered) as {
      userId: string
      maxChars: number
      entries: Array<{ sourceId: string; authority: string; kind: string; enforced: boolean; channel: string }>
      dropped: unknown[]
    }
    expect(parsed.userId).toBe('u1')
    expect(parsed.maxChars).toBe(0)
    expect(parsed.entries).toHaveLength(1)
    expect(parsed.dropped).toEqual([])
    // The public dimensions are mapped from the stored authority backing.
    expect(parsed.entries[0]).toMatchObject({
      sourceId: 'node-a', authority: 'canonical', kind: 'rule', enforced: false, channel: 'agents-md',
    })
  })

  it('paginates with limit/offset and explicit total/has_more', async () => {
    const [searchTool] = createMemoryTools(makeHost(fixture, reader(), false))
    const first = await searchTool!.execute({ format: 'json', limit: 1, offset: 0, includeUniversal: true }, {} as never) as unknown as MemoryContextToolResult
    const a = JSON.parse(first.rendered) as { entries: unknown[]; total: number; hasMore: boolean; nextOffset?: number; offset: number; limit: number }
    expect(a.limit).toBe(1)
    expect(a.offset).toBe(0)
    expect(a.entries).toHaveLength(1)
    expect(a.total).toBeGreaterThanOrEqual(1)
    if (a.total > 1) {
      expect(a.hasMore).toBe(true)
      expect(a.nextOffset).toBe(1)
      const second = await searchTool!.execute({ format: 'json', limit: 1, offset: 1, includeUniversal: true }, {} as never) as unknown as MemoryContextToolResult
      const b = JSON.parse(second.rendered) as { entries: unknown[]; offset: number }
      expect(b.offset).toBe(1)
      expect(b.entries).toHaveLength(1)
    } else {
      expect(a.hasMore).toBe(false)
    }
  })
})

describe('memory_guardian_run tool', () => {
  let fixture: Fixture

  beforeEach(async () => {
    fixture = await makeFixture()
  })

  afterEach(async () => {
    await rm(fixture.root, { recursive: true, force: true })
  })

  it('denies a reader and writes nothing', async () => {
    const [, guardianTool] = createMemoryTools(makeHost(fixture, reader(), false))
    await expect(guardianTool!.execute({}, {} as never)).rejects.toMatchObject({
      name: 'KnowledgeToolError',
      code: 'forbidden',
    })
    expect(await fixture.store.list('u1')).toEqual([])
  })

  it('runs the guardian for a config manager and is idempotent', async () => {
    const [, guardianTool] = createMemoryTools(makeHost(fixture, configManager(), true))
    const first = await guardianTool!.execute({}, {} as never) as unknown as MemoryGuardianToolResult

    expect(first.ok).toBe(true)
    expect(first.userId).toBe('u1')
    expect(first.graphs).toHaveLength(1)
    expect(first.graphs[0]).toMatchObject({
      graphId: 'g1',
      createdPending: 1,
      subscribed: 1,
      internalized: 0,
      rejectedRedline: 0,
    })
    expect(first.totals.createdPending).toBe(1)
    expect(await fixture.store.get('u1', 'node', 'node-a')).toMatchObject({
      mode: 'subscribe',
      sourceVersion: 3,
    })

    const second = await guardianTool!.execute({}, {} as never) as unknown as MemoryGuardianToolResult
    expect(second.graphs[0]?.createdPending).toBe(0)
    expect(second.totals).toEqual({
      createdPending: 0,
      subscribed: 0,
      internalized: 0,
      rejectedRedline: 0,
      upstreamUpdates: 0,
      revoked: 0,
    })
  })
})
