import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryStore } from '../src/memoryStore.ts'
import { MemoryGraphWriter, SCENE_MEMBER_EDGE_TYPE } from '../src/memoryGraphWriter.ts'
import { clusterMemoryScenes, isTypeFacetToken, isTypeOnlySceneTitle, sceneSpecFromCluster, type SceneMemberInput } from '../src/memoryScenes.ts'
import { createMemoryRecordTools, type MemoryRecordToolHost } from '../src/memoryRecordTool.ts'
import { isMemoryDocPath } from '../src/ftsIndex.ts'
import { loadGraph, validateGraph } from '../src/graphModel.ts'

const roots: string[] = []
const NOW = new Date('2026-12-03T10:00:00+08:00')
async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'kb-memory-scenes-'))
  roots.push(root)
  return root
}
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true })
})

const member = (id: string, path: string, extra: Partial<SceneMemberInput> = {}): SceneMemberInput => ({
  id, type: 'fact', path, title: `标题-${id}`, ...extra,
})

describe('scene clustering (pure)', () => {
  it('clusters by sourceSession and by shared entities/tags; singletons are not scenes', () => {
    const clusters = clusterMemoryScenes([
      member('a', 'fact/a.md', { sourceSession: 'session-1' }),
      member('b', 'lesson/b.md', { sourceSession: 'session-1' }),
      member('c', 'fact/c.md', { entities: ['DataOps'] }),
      member('d', 'preference/d.md', { entities: ['dataops'] }),
      member('e', 'fact/e.md', { tags: ['迁移', 'rollback'] }),
      member('f', 'fact/f.md', { tags: ['迁移', 'rollback'] }),
      member('solo', 'fact/solo.md', { tags: ['只有一个'] }),
    ])
    expect(clusters).toHaveLength(3)
    const paths = clusters.map(cluster => cluster.members.map(m => m.path).sort())
    expect(paths).toContainEqual(['fact/a.md', 'lesson/b.md'])
    expect(paths).toContainEqual(['fact/c.md', 'preference/d.md'])
    expect(paths).toContainEqual(['fact/e.md', 'fact/f.md'])
  })

  it('is deterministic and keeps a stable id for unchanged membership', () => {
    const input = [
      member('a', 'fact/a.md', { sourceSession: 's' }),
      member('b', 'fact/b.md', { sourceSession: 's' }),
    ]
    const first = clusterMemoryScenes(input)
    const second = clusterMemoryScenes([...input].reverse())
    expect(first).toEqual(second)
    expect(first[0]!.id).toMatch(/^scene-[0-9a-f]{10}$/)
    const spec = sceneSpecFromCluster(first[0]!)
    expect(spec.memberPaths).toEqual(['fact/a.md', 'fact/b.md'])
    expect(spec.cues).toContain('成员')
  })

  it('dedupes members by document (daily-log entries share one node)', () => {
    const clusters = clusterMemoryScenes([
      member('a', '记忆日志/2026-12-03.md', { sourceSession: 's' }),
      member('b', '记忆日志/2026-12-03.md', { sourceSession: 's' }),
      member('c', 'fact/c.md', { sourceSession: 's' }),
    ])
    expect(clusters).toHaveLength(1)
    expect(clusters[0]!.members.map(m => m.path)).toEqual(['fact/c.md', '记忆日志/2026-12-03.md'])
  })
})

describe('scene layer in the personal-memory graph', () => {
  async function fixture() {
    const root = await tempRoot()
    const scopeRoot = join(root, 'personal', 'u1')
    const store = new MemoryStore(join(scopeRoot, '个人记忆图谱'), { now: () => NOW })
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })
    return { root, scopeRoot, store, writer }
  }

  it('syncScenes writes topic documents with cues and has_member edges; the manifest stays valid', async () => {
    const { scopeRoot, store, writer } = await fixture()
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', sourceSession: 'session-1' })
    await store.upsertLesson({ type: 'lesson', errorSignature: 'E1', context: 'c', solution: 's', aliases: ['踩坑', 'pitfall'], sourceSession: 'session-1' })
    const listed = await store.listEntries()
    const specs = clusterMemoryScenes(listed.map(entry => ({
      id: entry.id, type: entry.type, path: entry.path, title: entry.id,
      ...(entry.sourceSession === undefined ? {} : { sourceSession: entry.sourceSession }),
    }))).map(sceneSpecFromCluster)
    expect(specs).toHaveLength(1)

    const result = await writer.syncScenes(specs)
    expect(result.changed).toBe(true)
    const loaded = await loadGraph(scopeRoot, 'personal-memory')
    expect(validateGraph(loaded)).toEqual([])
    const sceneNode = loaded.nodes.find(node => node.type === 'topic')!
    expect(sceneNode).toBeDefined()
    expect(sceneNode.path).toContain('个人记忆图谱/scenes/')
    const edges = loaded.edges.filter(edge => edge.type === SCENE_MEMBER_EDGE_TYPE)
    expect(edges).toHaveLength(2)
    expect(edges.every(edge => edge.from === sceneNode.id)).toBe(true)
    const doc = await readFile(join(scopeRoot, ...sceneNode.path.split('/')), 'utf8')
    expect(doc).toContain('type: topic')
    expect(doc).toContain('成员')

    // Scene docs are NOT memory-entry documents: the knowledge chunker indexes
    // their cues (FTS alias recall), the memory-entry indexer skips them.
    expect(isMemoryDocPath(sceneNode.path)).toBe(false)
    expect(isMemoryDocPath('personal/u1/个人记忆图谱/lesson/x.md')).toBe(true)
  })

  it('re-sync keeps hand-refined scenes and their membership, drops stale derived ones', async () => {
    const { scopeRoot, store, writer } = await fixture()
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', sourceSession: 's1' })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', sourceSession: 's1' })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K3', statement: '丙', sourceSession: 's2' })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K4', statement: '丁', sourceSession: 's2' })
    const listed = await store.listEntries()
    const specs = clusterMemoryScenes(listed.map(entry => ({
      id: entry.id, type: entry.type, path: entry.path, title: entry.id, sourceSession: entry.sourceSession,
    }))).map(sceneSpecFromCluster)
    await writer.syncScenes(specs)
    expect(specs).toHaveLength(2)
    const refinedSpec = specs[0]!
    const refinedId = refinedSpec.id
    const staleId = specs[1]!.id

    // Hand-refine the cues (bilingual aliases) — origin becomes mixed.
    await writer.updateScene(refinedId, { title: '指标口径任务', cues: '指标口径 / metric definition；别名: 口径, caliber' })
    const refined = await readFile(join(scopeRoot, '个人记忆图谱', 'scenes', `${refinedId}.md`), 'utf8')
    expect(refined).toContain('origin: mixed')
    expect(refined).toContain('caliber')

    // Re-sync with the same membership keeps the refined bytes.
    await writer.syncScenes(specs)
    expect(await readFile(join(scopeRoot, '个人记忆图谱', 'scenes', `${refinedId}.md`), 'utf8')).toBe(refined)

    // A derived scene absent from the new specs is removed; a mixed one survives
    // WITH its recorded membership (curated scenes no longer orphan into empties).
    const removed = await writer.syncScenes([refinedSpec])
    expect(removed.changed).toBe(true)
    const scenes = await writer.listScenes()
    expect(scenes).toHaveLength(1)
    expect(scenes[0]).toMatchObject({ id: refinedId, origin: 'mixed', title: '指标口径任务' })
    expect(scenes[0]!.cues).toContain('caliber')
    expect(scenes[0]!.members).toEqual(refinedSpec.memberPaths)
    expect(await writer.listScenes().then(all => all.some(scene => scene.id === staleId))).toBe(false)

    // An empty spec list keeps the curated scene and its edges untouched.
    const kept = await writer.syncScenes([])
    expect(kept.changed).toBe(false)
    const after = await writer.listScenes()
    expect(after).toHaveLength(1)
    expect(after[0]!.members).toEqual(refinedSpec.memberPaths)
  })

  it('listScenes reports members from the manifest edges', async () => {
    const { store, writer } = await fixture()
    await store.upsertPreference({ type: 'preference', topic: 'T1', value: 'v1', sourceSession: 's' })
    await store.upsertPreference({ type: 'preference', topic: 'T2', value: 'v2', sourceSession: 's' })
    const listed = await store.listEntries()
    const specs = clusterMemoryScenes(listed.map(entry => ({
      id: entry.id, type: entry.type, path: entry.path, title: entry.id, sourceSession: entry.sourceSession,
    }))).map(sceneSpecFromCluster)
    await writer.syncScenes(specs)
    const scenes = await writer.listScenes()
    expect(scenes).toHaveLength(1)
    expect(scenes[0]!.members).toEqual(listed.map(entry => entry.path).sort())
  })
})

describe('memory_scenes get/list: two-stage recall round 2 (owner read)', () => {
  function hostFor(root: string, guardian = false): MemoryRecordToolHost {
    const scopeRoot = join(root, 'personal', 'u1')
    const store = new MemoryStore(join(scopeRoot, '个人记忆图谱'), { now: () => NOW })
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })
    return {
      resolveCaller: async () => ({ userId: 'u1' }),
      isGuardianSession: async sessionId => guardian && sessionId === 'guardian-1',
      storeFor: async () => store,
      graphWriterFor: () => writer,
      skillsRootFor: async () => join(root, 'skills'),
    }
  }

  function tool(host: MemoryRecordToolHost) {
    const found = createMemoryRecordTools(host).find(definition => definition.name === 'memory_scenes')
    if (found === undefined) throw new Error('missing tool memory_scenes')
    return found as unknown as { execute(args: Record<string, unknown>, exec: { agent?: { id?: string } }): Promise<Record<string, unknown>> }
  }

  /** Seed two entries sharing one session and sync the scene as the guardian. */
  async function seedScene(root: string, extra?: { sensitive?: boolean }) {
    const guardianHost = hostFor(root, true)
    const store = await guardianHost.storeFor('u1')
    const a = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲口径', sourceSession: 's1', privacy: 'normal' })
    const b = await store.upsertLesson({ type: 'lesson', errorSignature: 'E1', context: 'c', solution: '先对齐口径', aliases: ['口径', 'caliber'], sourceSession: 's1', privacy: 'normal' })
    const secret = extra?.sensitive === true
      ? await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '敏感口径', sourceSession: 's1', privacy: 'sensitive' })
      : undefined
    const listed = await store.listEntries()
    const specs = clusterMemoryScenes(listed.map(entry => ({
      id: entry.id, type: entry.type, path: entry.path, title: entry.id, sourceSession: entry.sourceSession,
    }))).map(sceneSpecFromCluster)
    await tool(guardianHost).execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    return { sceneId: specs[0]!.id, a, b, secret }
  }

  it('get returns the scene cues plus member full text for an ordinary owner session', async () => {
    const root = await tempRoot()
    const { sceneId, a, b } = await seedScene(root)

    const ownerHost = hostFor(root, false)
    const result = await tool(ownerHost).execute({ action: 'get', sceneId }, { agent: { id: 'ordinary' } })
    expect(result).toMatchObject({ ok: true, action: 'get', sceneId, memberCount: 2 })
    expect(typeof result.cues).toBe('string')
    const members = result.members as Array<{ id: string; body: string }>
    expect(members.map(member => member.id).sort()).toEqual([a.id, b.id].sort())
    expect(members.find(member => member.id === b.id)!.body).toContain('先对齐口径')

    // list is an owner read as well.
    const list = await tool(ownerHost).execute({ action: 'list' }, { agent: { id: 'ordinary' } })
    expect(list).toMatchObject({ ok: true, action: 'list' })
    expect((list.scenes as unknown[])).toHaveLength(1)
  })

  it('get never returns sensitive or secret members', async () => {
    const root = await tempRoot()
    const { sceneId, a, b, secret } = await seedScene(root, { sensitive: true })
    const result = await tool(hostFor(root, false)).execute({ action: 'get', sceneId }, { agent: { id: 'ordinary' } })
    // The scene still counts the member document, but the content stays out.
    expect(result.memberCount).toBe(3)
    const members = result.members as Array<{ id: string }>
    expect(members.map(member => member.id).sort()).toEqual([a.id, b.id].sort())
    expect(members.some(member => member.id === secret!.id)).toBe(false)
    expect(JSON.stringify(result)).not.toContain('敏感口径')
  })

  it('get requires a known sceneId; sync/update still require the guardian session', async () => {
    const root = await tempRoot()
    const ownerHost = hostFor(root, false)
    await expect(tool(ownerHost).execute({ action: 'get' }, { agent: { id: 'ordinary' } }))
      .rejects.toThrow(/sceneId/)
    await expect(tool(ownerHost).execute({ action: 'get', sceneId: 'scene-nope' }, { agent: { id: 'ordinary' } }))
      .rejects.toThrow(/no scene/)
    await expect(tool(ownerHost).execute({ action: 'sync' }, { agent: { id: 'ordinary' } }))
      .rejects.toThrow(/guardian/i)
    await expect(tool(ownerHost).execute({ action: 'update', sceneId: 'scene-nope', cues: 'x' }, { agent: { id: 'ordinary' } }))
      .rejects.toThrow(/guardian/i)
  })

  it('create is guardian-only and writes a curated scene readable by the owner', async () => {
    const root = await tempRoot()
    const guardianHost = hostFor(root, true)
    const store = await guardianHost.storeFor('u1')
    const a = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'C1', statement: '甲', privacy: 'normal' })
    const b = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'C2', statement: '乙', privacy: 'normal' })
    const memberPaths = [`fact/${a.id}.md`, `fact/${b.id}.md`]
    await expect(tool(hostFor(root, false)).execute(
      { action: 'create', title: '手工主题', cues: '主题 / topic', memberPaths },
      { agent: { id: 'ordinary' } },
    )).rejects.toThrow(/guardian/i)
    await expect(tool(guardianHost).execute(
      { action: 'create', title: '', cues: '主题 / topic', memberPaths },
      { agent: { id: 'guardian-1' } },
    )).rejects.toThrow(/title and cues/)
    const created = await tool(guardianHost).execute(
      { action: 'create', title: '手工主题', cues: '主题 / topic；别名: 口径, caliber', memberPaths },
      { agent: { id: 'guardian-1' } },
    )
    expect(created).toMatchObject({ ok: true, action: 'create', members: 2 })
    const list = await tool(hostFor(root, false)).execute({ action: 'list' }, { agent: { id: 'ordinary' } })
    const scenes = list.scenes as Array<{ id: string; origin: string; members: string[] }>
    expect(scenes).toHaveLength(1)
    expect(scenes[0]).toMatchObject({ id: created.id, origin: 'mixed' })
    expect(scenes[0]!.members).toEqual([...memberPaths].sort())
  })

  it('sync reports unassigned entries and the create-curation hint at >= 5', async () => {
    const root = await tempRoot()
    const guardianHost = hostFor(root, true)
    const store = await guardianHost.storeFor('u1')
    for (let i = 0; i < 6; i += 1) {
      await store.upsertFact({ type: 'fact', factKind: 'decision', key: `U${String(i)}`, statement: `独立事实 ${String(i)}`, privacy: 'normal' })
    }
    const result = await tool(guardianHost).execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    expect(result).toMatchObject({ ok: true, sceneCount: 0, unassignedEntries: 6 })
    expect(String(result.curation)).toContain('create')
    expect(result.unassignedPaths).toHaveLength(6)
  })

  it('sync output is lossless JSON even with zero drafts (no undefined values)', async () => {
    const root = await tempRoot()
    const guardianHost = hostFor(root, true)
    const store = await guardianHost.storeFor('u1')
    const a = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'L1', statement: '甲', sourceSession: 's1', privacy: 'normal' })
    const b = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'L2', statement: '乙', sourceSession: 's1', privacy: 'normal' })
    await tool(guardianHost).execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    const sceneId = (await guardianHost.graphWriterFor('u1').listScenes())[0]!.id
    await tool(guardianHost).execute({ action: 'update', sceneId, title: '口径任务', cues: '口径 / caliber' }, { agent: { id: 'guardian-1' } })
    // Steady state: every entry curated, zero derived drafts.
    const result = await tool(guardianHost).execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    expect(result.sceneCount).toBe(0)
    const roundTrip: unknown = JSON.parse(JSON.stringify(result))
    expect(roundTrip).toEqual(result)
    for (const value of Object.values(result)) expect(value).not.toBeUndefined()
    expect(a.id).toBeTruthy()
    expect(b.id).toBeTruthy()
  })
})

describe('scene clustering v2: time window, cap, sub-topic split, residual pass', () => {
  const day = (offset: number): string => new Date(Date.UTC(2026, 10, 1 + offset)).toISOString()

  it('splits a long-lived session by the 7-day window instead of one mega-cluster', () => {
    const clusters = clusterMemoryScenes([
      member('a1', 'fact/a1.md', { sourceSession: 'long-lived', createdAt: day(0) }),
      member('a2', 'fact/a2.md', { sourceSession: 'long-lived', createdAt: day(1) }),
      member('b1', 'fact/b1.md', { sourceSession: 'long-lived', createdAt: day(20) }),
      member('b2', 'fact/b2.md', { sourceSession: 'long-lived', createdAt: day(21) }),
    ])
    expect(clusters).toHaveLength(2)
    for (const cluster of clusters) expect(cluster.members).toHaveLength(2)
    expect(clusters.flatMap(cluster => cluster.members.map(m => m.path)).sort())
      .toEqual(['fact/a1.md', 'fact/a2.md', 'fact/b1.md', 'fact/b2.md'])
  })

  it('cross-session tag links require time proximity; sourceTime wins over createdAt', () => {
    const near = [
      member('a', 'fact/a.md', { tags: ['迁移', 'rollback'], createdAt: day(0) }),
      member('b', 'fact/b.md', { tags: ['迁移', 'rollback'], createdAt: day(6) }),
    ]
    expect(clusterMemoryScenes(near)).toHaveLength(1)
    const far = [
      member('a', 'fact/a.md', { tags: ['迁移', 'rollback'], createdAt: day(0) }),
      member('b', 'fact/b.md', { tags: ['迁移', 'rollback'], createdAt: day(8) }),
    ]
    expect(clusterMemoryScenes(far)).toHaveLength(0)
    // sourceTime is the event time: written late but happened close together.
    const sourceTimeNear = [
      member('a', 'fact/a.md', { tags: ['迁移', 'rollback'], createdAt: day(0), sourceTime: day(0) }),
      member('b', 'fact/b.md', { tags: ['迁移', 'rollback'], createdAt: day(30), sourceTime: day(2) }),
    ]
    expect(clusterMemoryScenes(sourceTimeNear)).toHaveLength(1)
  })

  it('caps a scene at 12 documents, splits deterministically, and keeps every document', () => {
    const entries = Array.from({ length: 15 }, (_, i) =>
      member(`m${String(i)}`, `fact/m${String(i).padStart(2, '0')}.md`, { sourceSession: 's', createdAt: day(0) }))
    const clusters = clusterMemoryScenes(entries)
    expect(clusters.length).toBeGreaterThanOrEqual(2)
    for (const cluster of clusters) expect(cluster.members.length).toBeLessThanOrEqual(12)
    expect(clusters.flatMap(cluster => cluster.members.map(m => m.path)).sort())
      .toEqual(entries.map(entry => entry.path).sort())
    expect(clusterMemoryScenes([...entries].reverse())).toEqual(clusters)
  })

  it('splits an oversized cluster by dominant sub-topic first', () => {
    const entries = [
      ...Array.from({ length: 9 }, (_, i) => member(`bot${String(i)}`, `fact/bot${String(i)}.md`, { sourceSession: 's', tags: ['bot'], createdAt: day(0) })),
      ...Array.from({ length: 6 }, (_, i) => member(`ui${String(i)}`, `fact/ui${String(i)}.md`, { sourceSession: 's', tags: ['ui'], createdAt: day(0) })),
    ]
    const clusters = clusterMemoryScenes(entries)
    expect(clusters).toHaveLength(2)
    expect(clusters.map(cluster => cluster.members.length).sort((a, b) => a - b)).toEqual([6, 9])
    for (const cluster of clusters) {
      const tagSets = cluster.members.map(m => m.tags ?? [])
      expect(tagSets.every(tags => tags.includes('bot')) || tagSets.every(tags => tags.includes('ui'))).toBe(true)
    }
  })

  it('gives strict-pass leftovers one relaxed residual pass (>=1 shared tag within the window)', () => {
    const clusters = clusterMemoryScenes([
      member('a', 'fact/a.md', { tags: ['巡检'], createdAt: day(0) }),
      member('b', 'fact/b.md', { tags: ['巡检'], createdAt: day(2) }),
      member('solo', 'fact/solo.md', { tags: ['独个'], createdAt: day(0) }),
    ])
    expect(clusters).toHaveLength(1)
    expect(clusters[0]!.members.map(m => m.path)).toEqual(['fact/a.md', 'fact/b.md'])
  })

  it('draft cues carry the time span for recall', () => {
    const clusters = clusterMemoryScenes([
      member('a', 'fact/a.md', { sourceSession: 's', createdAt: day(0) }),
      member('b', 'fact/b.md', { sourceSession: 's', createdAt: day(3) }),
    ])
    const spec = sceneSpecFromCluster(clusters[0]!)
    expect(spec.cues).toContain('时间跨度（time span）: 2026-11-01 ~ 2026-11-04')
  })
})

describe('semantic topics: type words are facets, never scene containers', () => {
  const day = (offset: number): string => new Date(Date.UTC(2026, 10, 1 + offset)).toISOString()

  it('type facet tags/entities do not link cross-session entries', () => {
    const clusters = clusterMemoryScenes([
      member('a', 'lesson/a.md', { type: 'lesson', tags: ['踩坑', 'lesson'], createdAt: day(0) }),
      member('b', 'lesson/b.md', { type: 'lesson', tags: ['踩坑', 'lesson'], createdAt: day(1) }),
      member('c', 'fact/c.md', { entities: ['事实'], createdAt: day(0) }),
      member('d', 'fact/d.md', { entities: ['事实'], createdAt: day(1) }),
    ])
    expect(clusters).toHaveLength(0)
    // One semantic tag on top of the type facets still links (residual pass).
    const mixed = clusterMemoryScenes([
      member('a', 'lesson/a.md', { type: 'lesson', tags: ['踩坑', 'lesson', '构建链'], createdAt: day(0) }),
      member('b', 'lesson/b.md', { type: 'lesson', tags: ['踩坑', 'lesson', '构建链'], createdAt: day(1) }),
    ])
    expect(mixed).toHaveLength(1)
    expect(mixed[0]!.tags).toEqual(['构建链'])
  })

  it('isTypeFacetToken covers type names, drawer labels and trigger fallbacks', () => {
    for (const token of ['踩坑记录', '事实记录', '偏好', '教训', 'SOP', '记忆日志', 'lesson', 'pitfall', '空闲触发', 'dream']) {
      expect(isTypeFacetToken(token)).toBe(true)
    }
    for (const token of ['构建链', '公安月报', 'mirror', '盒子部署']) {
      expect(isTypeFacetToken(token)).toBe(false)
    }
  })

  it('draft title skips type-label member titles and uses semantic tokens instead', () => {
    const clusters = clusterMemoryScenes([
      member('a', 'lesson/a.md', { type: 'lesson', title: '踩坑记录', sourceSession: 's', tags: ['构建链', 'mirror', '踩坑'], createdAt: day(0) }),
      member('b', 'lesson/b.md', { type: 'lesson', title: '踩坑记录', sourceSession: 's', tags: ['构建链', 'mirror', 'lesson'], createdAt: day(1) }),
      member('c', 'lesson/c.md', { type: 'lesson', title: '踩坑记录', sourceSession: 's', tags: ['构建链', 'pin'], createdAt: day(2) }),
    ])
    expect(clusters).toHaveLength(1)
    const spec = sceneSpecFromCluster(clusters[0]!)
    expect(spec.title).not.toContain('踩坑记录')
    expect(spec.title).toContain('构建链')
    expect(spec.cues).toContain('语义主题')
  })

  it('draft title keeps a real member title; a signal-less cluster gets a rename-me placeholder, never a type name', () => {
    const named = clusterMemoryScenes([
      member('a', 'fact/a.md', { title: '公安月报口径', sourceSession: 's', createdAt: day(0) }),
      member('b', 'fact/b.md', { title: '事实记录', sourceSession: 's', createdAt: day(1) }),
    ])
    expect(sceneSpecFromCluster(named[0]!).title).toContain('公安月报口径')
    const signalLess = clusterMemoryScenes([
      member('a', 'lesson/a.md', { type: 'lesson', title: '踩坑记录', sourceSession: 's', createdAt: day(0) }),
      member('b', 'fact/b.md', { title: '事实记录', sourceSession: 's', createdAt: day(1) }),
    ])
    const spec = sceneSpecFromCluster(signalLess[0]!)
    expect(spec.title).toContain('待命名主题')
    expect(isTypeOnlySceneTitle(spec.title)).toBe(false)
  })

  it('isTypeOnlySceneTitle recognizes bare and derived-wrapped type labels only', () => {
    for (const title of ['踩坑记录', '场景：事实记录 等 6 片段', '场景：空闲触发 等 5 片段', 'SOP', 'lesson', '场景：记忆日志（3 片段）', '  教训  ']) {
      expect(isTypeOnlySceneTitle(title)).toBe(true)
    }
    for (const title of ['DSH Plus 构建链治理', '交互巡检与开发工作流 SOP', '公安月报', '场景：构建链 mirror 等 10 片段', '记忆系统自身']) {
      expect(isTypeOnlySceneTitle(title)).toBe(false)
    }
  })
})

describe('scene write surface refuses type-name titles', () => {
  async function fixture() {
    const root = await tempRoot()
    const scopeRoot = join(root, 'personal', 'u1')
    const store = new MemoryStore(join(scopeRoot, '个人记忆图谱'), { now: () => NOW })
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })
    const a = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', privacy: 'normal' })
    const b = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', privacy: 'normal' })
    return { root, scopeRoot, store, writer, memberPaths: [`fact/${a.id}.md`, `fact/${b.id}.md`] }
  }

  it('createScene refuses a pure type label but accepts a topic mentioning SOP', async () => {
    const { writer, memberPaths } = await fixture()
    await expect(writer.createScene({ title: '踩坑记录', cues: 'x / y', memberPaths }))
      .rejects.toThrow(/semantic topic/)
    await expect(writer.createScene({ title: '场景：事实记录 等 2 片段', cues: 'x / y', memberPaths }))
      .rejects.toThrow(/semantic topic/)
    const created = await writer.createScene({ title: '交互巡检与开发工作流 SOP', cues: '巡检 / patrol', memberPaths })
    expect(created.members).toBe(2)
  })

  it('updateScene refuses a type-name rename; cues-only refinement of a legacy type-titled scene still works', async () => {
    const { scopeRoot, writer, memberPaths } = await fixture()
    const created = await writer.createScene({ title: '口径任务', cues: '口径 / caliber', memberPaths })
    await expect(writer.updateScene(created.id, { title: 'SOP' })).rejects.toThrow(/semantic topic/)
    await expect(writer.updateScene(created.id, { title: '教训' })).rejects.toThrow(/semantic topic/)
    // A legacy scene document with a type title (pre-fix derived output) can
    // still be refined cues-only, and renamed to a semantic topic.
    const legacyRel = join(scopeRoot, '个人记忆图谱', 'scenes', 'scene-legacy01.md')
    const { writeFile, mkdir } = await import('node:fs/promises')
    await mkdir(join(scopeRoot, '个人记忆图谱', 'scenes'), { recursive: true })
    await writeFile(legacyRel, '---\nid: memory-scene-legacy01\ntype: topic\ntitle: 场景：踩坑记录 等 2 片段\norigin: ai\n---\n\n旧草稿\n', 'utf8')
    await expect(writer.updateScene('scene-legacy01', { cues: '构建链 / build chain' })).resolves.toMatchObject({ updated: true })
    await writer.updateScene('scene-legacy01', { title: 'DSH Plus 构建链治理' })
    const scenes = await writer.listScenes()
    expect(scenes.find(scene => scene.id === 'scene-legacy01')?.title).toBe('DSH Plus 构建链治理')
  })

  it('sync regenerates an unchanged-membership ai draft whose title is a type label', async () => {
    const { scopeRoot, writer, memberPaths } = await fixture()
    const { writeFile, mkdir } = await import('node:fs/promises')
    await mkdir(join(scopeRoot, '个人记忆图谱', 'scenes'), { recursive: true })
    const refs = memberPaths.map(member => `个人记忆图谱/${member}`).join(', ')
    await writeFile(
      join(scopeRoot, '个人记忆图谱', 'scenes', 'scene-legacy02.md'),
      `---\nid: memory-scene-legacy02\ntype: topic\ntitle: 场景：踩坑记录 等 2 片段\norigin: ai\nsourceRefs: [${refs}]\n---\n\n旧草稿 cues\n`,
      'utf8',
    )
    const spec = { id: 'scene-legacy02', title: '场景：构建链 mirror 等 2 片段', cues: '构建链 / build chain；别名: 构建链, build chain', memberPaths }
    await writer.syncScenes([spec])
    const doc = await readFile(join(scopeRoot, '个人记忆图谱', 'scenes', 'scene-legacy02.md'), 'utf8')
    expect(doc).toContain('title: 场景：构建链 mirror 等 2 片段')
    expect(doc).toContain('构建链 / build chain')
    expect(doc).toContain('origin: ai') // stays a disposable derived draft
    expect(doc).not.toContain('踩坑记录')
    // A refined (mixed) scene with unchanged membership still keeps its bytes.
    await writer.updateScene('scene-legacy02', { title: '构建链治理', cues: '构建链 / build chain' })
    const refined = await readFile(join(scopeRoot, '个人记忆图谱', 'scenes', 'scene-legacy02.md'), 'utf8')
    await writer.syncScenes([spec])
    expect(await readFile(join(scopeRoot, '个人记忆图谱', 'scenes', 'scene-legacy02.md'), 'utf8')).toBe(refined)
  })
})

describe('curated scene lifecycle: inheritance, archive, create', () => {
  async function fixture() {
    const root = await tempRoot()
    const scopeRoot = join(root, 'personal', 'u1')
    const store = new MemoryStore(join(scopeRoot, '个人记忆图谱'), { now: () => NOW })
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })
    return { root, scopeRoot, store, writer }
  }

  const specsOf = async (store: MemoryStore) => {
    const listed = await store.listEntries()
    return clusterMemoryScenes(listed.map(entry => ({
      id: entry.id, type: entry.type, path: entry.path, title: entry.id,
      createdAt: entry.createdAt,
      ...(entry.sourceSession === undefined ? {} : { sourceSession: entry.sourceSession }),
    }))).map(sceneSpecFromCluster)
  }

  it('a refined scene keeps its curated membership; the successor cluster is deferred, not applied', async () => {
    const { scopeRoot, store, writer } = await fixture()
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', sourceSession: 's1' })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', sourceSession: 's1' })
    const specs = await specsOf(store)
    await writer.syncScenes(specs)
    const oldId = specs[0]!.id
    await writer.updateScene(oldId, { title: '口径任务', cues: '口径 / caliber；别名: 口径, caliber' })

    // Membership drifts: a third entry joins the same session → new content hash.
    const third = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K3', statement: '丙', sourceSession: 's1' })
    const next = await specsOf(store)
    expect(next[0]!.id).not.toBe(oldId)
    const result = await writer.syncScenes(next)
    expect(result.inherited).toEqual([oldId])
    // Curated membership is authoritative: the structural successor is a candidate
    // only (deferred); the guardian merges novel members semantically via update.
    expect(result.deferred).toEqual([next[0]!.id])
    const scenes = await writer.listScenes()
    expect(scenes).toHaveLength(1)
    expect(scenes[0]).toMatchObject({ id: oldId, origin: 'mixed', title: '口径任务' })
    expect(scenes[0]!.cues).toContain('caliber')
    expect(scenes[0]!.members).toEqual(specs[0]!.memberPaths)
    const doc = await readFile(join(scopeRoot, '个人记忆图谱', 'scenes', `${oldId}.md`), 'utf8')
    expect(doc).not.toContain(`fact/${third.id}.md`) // curated sourceRefs untouched by sync
  })

  it('archives a curated scene whose members are all gone; update revives it', async () => {
    const { scopeRoot, store, writer } = await fixture()
    const a = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', sourceSession: 's1' })
    const b = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', sourceSession: 's1' })
    const specs = await specsOf(store)
    await writer.syncScenes(specs)
    const sceneId = specs[0]!.id
    await writer.updateScene(sceneId, { title: '口径任务', cues: '口径 / caliber' })
    await rm(join(scopeRoot, '个人记忆图谱', 'fact', `${a.id}.md`), { force: true })
    await rm(join(scopeRoot, '个人记忆图谱', 'fact', `${b.id}.md`), { force: true })

    const result = await writer.syncScenes([])
    expect(result.archived).toEqual([sceneId])
    const scenes = await writer.listScenes()
    expect(scenes).toHaveLength(1)
    expect(scenes[0]).toMatchObject({ id: sceneId, archived: true })
    expect(scenes[0]!.members).toEqual([])
    const doc = await readFile(join(scopeRoot, '个人记忆图谱', 'scenes', `${sceneId}.md`), 'utf8')
    expect(doc).toContain('status: archived')

    await writer.updateScene(sceneId, { cues: '口径 / caliber；别名: 口径, caliber' })
    const revived = await writer.listScenes()
    expect(revived[0]!.archived).toBe(false)
    expect(await readFile(join(scopeRoot, '个人记忆图谱', 'scenes', `${sceneId}.md`), 'utf8')).not.toContain('status: archived')
  })

  it('createScene writes a curated scene whose membership survives derived re-sync', async () => {
    const { scopeRoot, store, writer } = await fixture()
    const a = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', privacy: 'normal' })
    const b = await store.upsertLesson({ type: 'lesson', errorSignature: 'E1', context: 'c', solution: 's', aliases: ['踩坑', 'pitfall'], privacy: 'normal' })
    const memberPaths = [`fact/${a.id}.md`, `lesson/${b.id}.md`]
    const created = await writer.createScene({ title: '手工主题', cues: '主题 / topic；别名: 口径, caliber', memberPaths })
    expect(created.id).toMatch(/^scene-[0-9a-f]{10}$/)
    const scenes = await writer.listScenes()
    expect(scenes).toHaveLength(1)
    expect(scenes[0]).toMatchObject({ id: created.id, origin: 'mixed', title: '手工主题', archived: false })
    expect(scenes[0]!.members).toEqual([...memberPaths].sort())
    const loaded = await loadGraph(scopeRoot, 'personal-memory')
    expect(validateGraph(loaded)).toEqual([])
    expect(loaded.edges.filter(edge => edge.type === SCENE_MEMBER_EDGE_TYPE)).toHaveLength(2)

    // No derived cluster claims it: the curated scene keeps its members.
    const kept = await writer.syncScenes([])
    expect(kept.changed).toBe(false)
    expect((await writer.listScenes())[0]!.members).toEqual([...memberPaths].sort())

    // An explicit id works; duplicates and bad members are refused.
    const explicit = await writer.createScene({ id: 'scene-custom', title: '另一个', cues: '另一 / another', memberPaths: [memberPaths[0]!] })
    expect(explicit.id).toBe('scene-custom')
    await expect(writer.createScene({ id: 'scene-custom', title: 'x', cues: 'y', memberPaths: [memberPaths[0]!] }))
      .rejects.toThrow(/already exists/)
    await expect(writer.createScene({ title: 'x', cues: 'y', memberPaths: ['fact/nope.md'] }))
      .rejects.toThrow(/does not exist/)
    await expect(writer.createScene({ title: 'x', cues: 'y', memberPaths: ['../evil.md'] }))
      .rejects.toThrow(/safe/)
    // An empty memberPaths array creates a container parent (its sub-scenes
    // carry the content, linked via kg_add has_subscene); a non-array is refused.
    const container = await writer.createScene({ title: '容器父', cues: '容器 / container', memberPaths: [] })
    expect(container.members).toBe(0)
    await expect(writer.createScene({ title: 'x', cues: 'y', memberPaths: 'nope' as unknown as string[] }))
      .rejects.toThrow(/array/)
  })
})

describe('content-semantic membership: metadata is candidate recall, content decides', () => {
  const day = (offset: number): string => new Date(Date.UTC(2026, 10, 1 + offset)).toISOString()
  // Real-library excerpts: the 公安月报 writing-caliber preference vs the ego
  // acceptance-script lesson share a sourceSession and generic tags in production,
  // yet their content is unrelated (measured Dice ≈ 0.005).
  const REPORT_TEXT = '公安项目月报行文口径：数据说话、简洁，每个大项一句总述加成果条，只留关键数字，实现机制技术细节全砍，细节留周报；以交警版为样板；不写无新增功能开发报送等显得工作不饱和的措辞；当月稿确实新增的工作对照上月计划逐条交代推进；点明需求方出入境支队；客户全称沿用上期报告写法，南宁交投广西交投按最新口径。'
  const EGO_TEXT = 'ego-browser 对 DSH Web 跑截图验收脚本三处踩坑：waitForFunction 的 options 是第三参，省略回调参数须显式传 undefined；首启 onboarding 弹窗遮挡截图中心且只有图标 X 无文字按钮，dismissDialogs 兜底找 textContent 为空且含 svg 的 button；侧栏行与插件面板内按钮都叫更多 More，全局找按钮点错，把查询限定在全局面板 aria-label 内再找按钮点击。'
  const LOBEHUB_TEXT = '用户对 DSH 个人版 UI 美化稳定对标 LobeHub：智能体市场模仿 LobeHub UI，智能体头像用 LobeHub 仓库的，翻 LobeHub 仓库找可参考 UI 设计，技能中心模仿 LobeHub 美化；智能体技能详情用内页非弹窗，对标 LobeHub 详情页；列表页标题与 tab 同一行下方搜索；返回按钮单独一行箭头靠左下方有 border。'
  const DESIGN_BASELINE_TEXT = '技能中心智能体视图最终设计基准：内容帧 width min 880px 100%-64px 居中对称；我的智能体 flat 行无边框透明 hover 头像 40，市场保留 creature 头像，分类 pill 纯文字 count 无 icon；技能 icon 暗中性 hairline tile 多层线性渐变彩色图形本体 logo 思路，禁饱和色块包白 glyph；每 icon 按语义取 hue；图标宽度改动须真截图对照参考 LobeHub。'

  it('same-session entries with unrelated content never share a scene', () => {
    const clusters = clusterMemoryScenes([
      member('a', 'preference/a.md', { sourceSession: 's', createdAt: day(0), title: '公安月报行文口径', text: REPORT_TEXT }),
      member('b', 'lesson/b.md', { sourceSession: 's', createdAt: day(1), title: 'ego验收脚本三坑', text: EGO_TEXT }),
    ])
    expect(clusters).toHaveLength(0)
  })

  it('cross-session shared tags with unrelated content do not link (strict and residual)', () => {
    const entries = [
      member('a', 'preference/a.md', { createdAt: day(0), tags: ['个人版', '审计', '验收'], title: '公安月报行文口径', text: REPORT_TEXT }),
      member('b', 'lesson/b.md', { createdAt: day(1), tags: ['个人版', '审计', '验收'], title: 'ego验收脚本三坑', text: EGO_TEXT }),
    ]
    expect(clusterMemoryScenes(entries)).toHaveLength(0)
  })

  it('same-topic content links across sessions when tags recall them together', () => {
    const clusters = clusterMemoryScenes([
      member('a', 'preference/a.md', { createdAt: day(0), tags: ['lobehub', 'ui美化'], title: '个人版UI美化模仿LobeHub', text: LOBEHUB_TEXT }),
      member('b', 'fact/b.md', { createdAt: day(1), tags: ['lobehub', 'ui美化'], title: '技能智能体视图设计基准', text: DESIGN_BASELINE_TEXT }),
    ])
    expect(clusters).toHaveLength(1)
    expect(clusters[0]!.members.map(m => m.path)).toEqual(['fact/b.md', 'preference/a.md'])
  })

  it('textless legacy inputs keep the structural rule (compat fallback)', () => {
    const clusters = clusterMemoryScenes([
      member('a', 'fact/a.md', { sourceSession: 's', createdAt: day(0) }),
      member('b', 'fact/b.md', { sourceSession: 's', createdAt: day(1) }),
    ])
    expect(clusters).toHaveLength(1)
  })
})

describe('curated membership authority: sync proposes, the guardian decides', () => {
  async function fixture() {
    const root = await tempRoot()
    const scopeRoot = join(root, 'personal', 'u1')
    const store = new MemoryStore(join(scopeRoot, '个人记忆图谱'), { now: () => NOW })
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })
    return { root, scopeRoot, store, writer }
  }

  it('a same-id claimed curated scene keeps its recorded membership', async () => {
    const { store, writer } = await fixture()
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', sourceSession: 's1' })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', sourceSession: 's1' })
    const listed = await store.listEntries()
    const specs = clusterMemoryScenes(listed.map(entry => ({
      id: entry.id, type: entry.type, path: entry.path, title: entry.id, sourceSession: entry.sourceSession,
    }))).map(sceneSpecFromCluster)
    await writer.syncScenes(specs)
    const sceneId = specs[0]!.id
    await writer.updateScene(sceneId, { title: '口径任务', cues: '口径 / caliber' })

    // A derived spec with the SAME id but a different member set must not overwrite.
    const third = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K3', statement: '丙', sourceSession: 's1' })
    const drifted = { ...specs[0]!, memberPaths: [...specs[0]!.memberPaths, `fact/${third.id}.md`].sort() }
    const result = await writer.syncScenes([drifted])
    expect(result.deferred).toEqual([sceneId])
    const scenes = await writer.listScenes()
    expect(scenes[0]!.members).toEqual(specs[0]!.memberPaths)
  })

  it('update(memberPaths) rewrites sourceRefs and has_member edges; bad paths refused', async () => {
    const { scopeRoot, store, writer } = await fixture()
    const a = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', privacy: 'normal' })
    const b = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', privacy: 'normal' })
    const memberPaths = [`fact/${a.id}.md`, `fact/${b.id}.md`]
    const created = await writer.createScene({ title: '手工主题', cues: '主题 / topic', memberPaths })
    const updated = await writer.updateScene(created.id, { memberPaths: [`fact/${a.id}.md`] })
    expect(updated).toMatchObject({ updated: true })
    const scenes = await writer.listScenes()
    expect(scenes[0]!.members).toEqual([`fact/${a.id}.md`])
    const loaded = await loadGraph(scopeRoot, 'personal-memory')
    expect(validateGraph(loaded)).toEqual([])
    expect(loaded.edges.filter(edge => edge.type === SCENE_MEMBER_EDGE_TYPE)).toHaveLength(1)
    // The semantic membership survives a derived re-sync that proposes both again.
    const specs = clusterMemoryScenes((await store.listEntries()).map(entry => ({
      id: entry.id, type: entry.type, path: entry.path, title: entry.id, sourceSession: entry.sourceSession,
    }))).map(sceneSpecFromCluster)
    await writer.syncScenes(specs)
    expect((await writer.listScenes()).find(scene => scene.id === created.id)!.members).toEqual([`fact/${a.id}.md`])
    await expect(writer.updateScene(created.id, { memberPaths: ['fact/nope.md'] })).rejects.toThrow(/does not exist/)
    await expect(writer.updateScene(created.id, { memberPaths: ['../evil.md'] })).rejects.toThrow(/safe/)
  })

  it('tool sync reports deferred novel members as unassigned for semantic curation', async () => {
    const root = await tempRoot()
    const scopeRoot = join(root, 'personal', 'u1')
    const store = new MemoryStore(join(scopeRoot, '个人记忆图谱'), { now: () => NOW })
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })
    const host: MemoryRecordToolHost = {
      resolveCaller: async () => ({ userId: 'u1' }),
      isGuardianSession: async sessionId => sessionId === 'guardian-1',
      storeFor: async () => store,
      graphWriterFor: () => writer,
      skillsRootFor: async () => join(root, 'skills'),
    }
    const found = createMemoryRecordTools(host).find(definition => definition.name === 'memory_scenes')!
    const tool = found as unknown as { execute(args: Record<string, unknown>, exec: { agent?: { id?: string } }): Promise<Record<string, unknown>> }
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', sourceSession: 's1', privacy: 'normal' })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', sourceSession: 's1', privacy: 'normal' })
    await tool.execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    const scenes = await writer.listScenes()
    await tool.execute({ action: 'update', sceneId: scenes[0]!.id, title: '口径任务', cues: '口径 / caliber' }, { agent: { id: 'guardian-1' } })
    const third = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K3', statement: '丙', sourceSession: 's1', privacy: 'normal' })
    const result = await tool.execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    expect((result.unassignedPaths as string[])).toContain(`fact/${third.id}.md`)
    expect((await writer.listScenes()).find(scene => scene.id === scenes[0]!.id)!.members).toHaveLength(2)
  })

  it('derived drafts cluster only the uncurated remainder, never re-list curated members', async () => {
    const root = await tempRoot()
    const scopeRoot = join(root, 'personal', 'u1')
    const store = new MemoryStore(join(scopeRoot, '个人记忆图谱'), { now: () => NOW })
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })
    const host: MemoryRecordToolHost = {
      resolveCaller: async () => ({ userId: 'u1' }),
      isGuardianSession: async sessionId => sessionId === 'guardian-1',
      storeFor: async () => store,
      graphWriterFor: () => writer,
      skillsRootFor: async () => join(root, 'skills'),
    }
    const found = createMemoryRecordTools(host).find(definition => definition.name === 'memory_scenes')!
    const tool = found as unknown as { execute(args: Record<string, unknown>, exec: { agent?: { id?: string } }): Promise<Record<string, unknown>> }
    const a = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', sourceSession: 's1', privacy: 'normal' })
    const b = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', sourceSession: 's1', privacy: 'normal' })
    await tool.execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    const curatedId = (await writer.listScenes())[0]!.id
    await tool.execute({ action: 'update', sceneId: curatedId, title: '口径任务', cues: '口径 / caliber' }, { agent: { id: 'guardian-1' } })
    // Two novel same-session entries: they may form their own draft, but the
    // curated documents must not be pulled back into any derived scene.
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K3', statement: '丙', sourceSession: 's1', privacy: 'normal' })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K4', statement: '丁', sourceSession: 's1', privacy: 'normal' })
    await tool.execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    const scenes = await writer.listScenes()
    const curated = scenes.find(scene => scene.id === curatedId)!
    expect(curated.members).toEqual([`fact/${a.id}.md`, `fact/${b.id}.md`].sort())
    for (const scene of scenes) {
      if (scene.id === curatedId) continue
      expect(scene.members).not.toContain(`fact/${a.id}.md`)
      expect(scene.members).not.toContain(`fact/${b.id}.md`)
    }
  })
})
