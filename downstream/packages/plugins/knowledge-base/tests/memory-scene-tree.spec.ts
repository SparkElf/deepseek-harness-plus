import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadGraph, type GraphManifest } from '../src/graphModel.ts'
import { exportGraphJson, writeManifest } from '../src/graphStore.ts'
import { MemoryGraphWriter, PERSONAL_MEMORY_GRAPH_ID, SCENE_SUBSCENE_EDGE_TYPE } from '../src/memoryGraphWriter.ts'
import { MemoryStore } from '../src/memoryStore.ts'
import { resolveMemoryContext } from '../src/memoryContext.ts'
import type { GraphViewer } from '../src/graphPolicy.ts'

const bases: string[] = []
const NOW = new Date('2026-12-09T10:00:00+08:00')
afterEach(async () => {
  await Promise.all(bases.splice(0).map(base => rm(base, { recursive: true, force: true })))
})

function viewer(): GraphViewer {
  return { userId: 'u1', isAdmin: false, isSuperAdmin: false, departmentCode: 'D1', visibleDepartmentCodes: ['D1'] }
}

async function fixture() {
  const base = await mkdtemp(join(tmpdir(), 'kb-memory-scene-tree-'))
  bases.push(base)
  const scopeRoot = join(base, 'personal', 'u1')
  const memoryRoot = join(scopeRoot, '个人记忆图谱')
  const usersRoot = join(base, 'users')
  const store = new MemoryStore(memoryRoot, { now: () => NOW })
  const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })
  return { base, scopeRoot, memoryRoot, usersRoot, store, writer }
}

async function manifestAt(scopeRoot: string): Promise<Record<string, unknown> & {
  nodes: Array<{ id: string; path: string }>
  edges: Array<{ id: string; from: string; to: string; type: string }>
}> {
  const text = await exportGraphJson(join(scopeRoot, '.graphs', PERSONAL_MEMORY_GRAPH_ID))
  if (text === undefined) throw new Error('the personal-memory store does not exist')
  return JSON.parse(text) as never
}

/** Inject containment edges directly (the guardian writes them via kg_add). */
async function linkScenes(scopeRoot: string, links: Array<{ id: string; from: string; to: string }>): Promise<void> {
  const manifest = await manifestAt(scopeRoot)
  for (const link of links) {
    manifest.edges.push({ ...link, type: SCENE_SUBSCENE_EDGE_TYPE })
  }
  await writeManifest(join(scopeRoot, '.graphs', PERSONAL_MEMORY_GRAPH_ID), {
    manifest: manifest as unknown as GraphManifest,
    raw: manifest,
  })
}

describe('curated scene tree: container parents + sync preservation', () => {
  it('createScene accepts an empty memberPaths container parent with a stable content id', async () => {
    const { scopeRoot, writer } = await fixture()
    const parent = await writer.createScene({ title: '构建链治理', cues: '构建链治理 / build chain governance；别名: 构建, 发布, build, release', memberPaths: [] })
    expect(parent.id).toMatch(/^scene-/)
    expect(parent.members).toBe(0)
    const text = await readFile(join(scopeRoot, '个人记忆图谱', 'scenes', `${parent.id}.md`), 'utf8')
    expect(text).toContain('origin: mixed')
    // Same title+cues → same id (no empty-member hash collision between containers).
    const other = await writer.createScene({ title: '公安月报', cues: '公安月报 / monthly police report', memberPaths: [] })
    expect(other.id).not.toBe(parent.id)
    await expect(writer.createScene({ title: '构建链治理', cues: '构建链治理 / build chain governance；别名: 构建, 发布, build, release', memberPaths: [] }))
      .rejects.toThrow(/already exists/)
  })

  it('sync preserves has_subscene edges and never archives a container parent with live children', async () => {
    const { scopeRoot, store, writer } = await fixture()
    const entry = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '口径', statement: '以财务为准', privacy: 'normal' })
    const parent = await writer.createScene({ title: '构建链治理', cues: '构建链 / build chain', memberPaths: [] })
    const child = await writer.createScene({ title: '发布流水线', cues: '发布 / release pipeline', memberPaths: [entry.path] })
    await writer.syncAll()
    const scenes = await writer.listScenes()
    const parentNodeId = scenes.find(scene => scene.id === parent.id)!.nodeId!
    const childNodeId = scenes.find(scene => scene.id === child.id)!.nodeId!
    await linkScenes(scopeRoot, [{ id: 'sub-1', from: parentNodeId, to: childNodeId }])

    // A derived sync (empty spec list) keeps the container edge and the parent.
    const result = await writer.syncScenes([])
    expect(result.archived).toEqual([])
    const manifest = await manifestAt(scopeRoot)
    expect(manifest.edges).toContainEqual(expect.objectContaining({ id: 'sub-1', type: SCENE_SUBSCENE_EDGE_TYPE }))
    const after = await writer.listScenes()
    const parentAfter = after.find(scene => scene.id === parent.id)!
    expect(parentAfter).toMatchObject({ archived: false, subscenes: [child.id] })
    expect(parentAfter.parent).toBeUndefined()
    expect(after.find(scene => scene.id === child.id)).toMatchObject({ archived: false, parent: parent.id, subscenes: [] })

    // Clearing the child's membership archives the child, and the parent then
    // has no live children → the empty-scene mechanism archives it too.
    await writer.updateScene(child.id, { memberPaths: [] })
    const next = await writer.syncScenes([])
    expect(next.archived).toContain(child.id)
    expect(next.archived).toContain(parent.id)
  })

  it('a curated scene with zero members and zero children is still archived', async () => {
    const { writer } = await fixture()
    const lonely = await writer.createScene({ title: '孤立主题', cues: '孤立 / lonely topic', memberPaths: [] })
    const result = await writer.syncScenes([])
    expect(result.archived).toContain(lonely.id)
  })

  it('listScenes exposes nodeId/parent/subscenes for the guardian kg_add flow', async () => {
    const { scopeRoot, store, writer } = await fixture()
    const entry = await store.upsertLesson({ type: 'lesson', errorSignature: 'e', context: 'c', solution: 's', aliases: ['教训', 'lesson'], privacy: 'normal' })
    const entry2 = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '子任务口径', statement: '子任务的独立事实', privacy: 'normal' })
    const root = await writer.createScene({ title: '领域根', cues: '领域 / domain', memberPaths: [] })
    const mid = await writer.createScene({ title: '任务事件', cues: '任务 / task event', memberPaths: [entry.path] })
    const leaf = await writer.createScene({ title: '子任务', cues: '子任务 / subtask', memberPaths: [entry2.path] })
    await writer.syncAll()
    const scenes = await writer.listScenes()
    const idOf = (sceneId: string) => scenes.find(scene => scene.id === sceneId)!.nodeId!
    await linkScenes(scopeRoot, [
      { id: 'sub-root-mid', from: idOf(root.id), to: idOf(mid.id) },
      { id: 'sub-mid-leaf', from: idOf(mid.id), to: idOf(leaf.id) },
    ])
    const after = await writer.listScenes()
    expect(after.find(scene => scene.id === root.id)).toMatchObject({ subscenes: [mid.id] })
    expect(after.find(scene => scene.id === mid.id)).toMatchObject({ parent: root.id, subscenes: [leaf.id] })
    expect(after.find(scene => scene.id === leaf.id)).toMatchObject({ parent: mid.id, subscenes: [] })
    expect(after.every(scene => typeof scene.nodeId === 'string')).toBe(true)
  })
})

describe('top-down recall routing with ancestor-cue inheritance', () => {
  async function treeFixture() {
    const f = await fixture()
    const { scopeRoot, memoryRoot, usersRoot, store, writer } = f
    const factA = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '发布口径', statement: '发布前核对镜像标签', privacy: 'normal' })
    const factB = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '镜像口径', statement: '镜像以 digest 为准', privacy: 'normal' })
    const unrelated = await store.upsertFact({ type: 'fact', factKind: 'decision', key: '无关', statement: '完全无关的内容', privacy: 'normal' })
    const root = await writer.createScene({ title: '构建链治理', cues: '构建链治理 / build chain governance；别名: 构建, build', memberPaths: [] })
    const child = await writer.createScene({ title: '发布流水线', cues: '发布流水线 / release pipeline', memberPaths: [factA.path] })
    const grand = await writer.createScene({ title: '镜像核对', cues: '镜像核对 / mirror check', memberPaths: [factB.path] })
    const otherRoot = await writer.createScene({ title: '无关领域', cues: '无关领域 / unrelated domain', memberPaths: [] })
    const otherChild = await writer.createScene({ title: '无关任务', cues: '无关任务 / unrelated task', memberPaths: [unrelated.path] })
    await writer.syncAll()
    const scenes = await writer.listScenes()
    const idOf = (sceneId: string) => scenes.find(scene => scene.id === sceneId)!.nodeId!
    await linkScenes(scopeRoot, [
      { id: 'sub-1', from: idOf(root.id), to: idOf(child.id) },
      { id: 'sub-2', from: idOf(child.id), to: idOf(grand.id) },
      { id: 'sub-3', from: idOf(otherRoot.id), to: idOf(otherChild.id) },
    ])
    const graph = await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID)
    const resolve = (query: string) => resolveMemoryContext({
      viewer: viewer(), usersRoot, userId: 'u1', graphs: [graph], personalMemoryRoot: memoryRoot, query,
    })
    return { ...f, root, child, grand, otherRoot, otherChild, resolve }
  }

  it('a root cue hit shortlists the whole live subtree via ancestor inheritance', async () => {
    const f = await treeFixture()
    const result = await f.resolve('构建链')
    const scenes = result.entries.filter(entry => entry.mode === 'scene')
    const ids = scenes.map(entry => entry.sourceId)
    expect(ids).toContain(f.root.id)
    expect(ids).toContain(f.child.id)
    expect(ids).toContain(f.grand.id)
    // The unrelated subtree never surfaces: no lexical connection to the query.
    expect(ids).not.toContain(f.otherRoot.id)
    expect(ids).not.toContain(f.otherChild.id)
    // Root is an own-cue hit; descendants are inherited-only and say so.
    const rootEntry = scenes.find(entry => entry.sourceId === f.root.id)!
    expect(rootEntry.body).not.toContain('命中来源')
    const childEntry = scenes.find(entry => entry.sourceId === f.child.id)!
    expect(childEntry.body).toContain(`祖先 cues 继承（${f.root.id}）`)
    expect(childEntry.body).toContain('树位置（tree）: 构建链治理 → 发布流水线')
    const grandEntry = scenes.find(entry => entry.sourceId === f.grand.id)!
    expect(grandEntry.body).toContain('树位置（tree）: 构建链治理 → 发布流水线 → 镜像核对')
    // Own hit outranks inherited-only hits; member full text is never expanded.
    expect(scenes[0]!.sourceId).toBe(f.root.id)
    expect(childEntry.memberCount).toBe(1)
    expect(result.entries.some(entry => entry.mode === 'personal' && entry.snippet !== true)).toBe(false)
  })

  it('a mid-tree own hit surfaces its descendants but not its ancestors', async () => {
    const f = await treeFixture()
    const result = await f.resolve('发布流水线')
    const ids = result.entries.filter(entry => entry.mode === 'scene').map(entry => entry.sourceId)
    expect(ids).toContain(f.child.id)
    expect(ids).toContain(f.grand.id) // inherits the child's cues
    expect(ids).not.toContain(f.root.id) // the root's own cues do not match
  })

  it('sub-scene navigation lines expose drill-down candidates', async () => {
    const f = await treeFixture()
    const result = await f.resolve('构建链')
    const rootEntry = result.entries.find(entry => entry.mode === 'scene' && entry.sourceId === f.root.id)!
    expect(rootEntry.body).toContain(`子场景（subscenes）: 发布流水线 (${f.child.id})`)
  })

  it('an archived ancestor stops inheritance and is itself excluded', async () => {
    const f = await treeFixture()
    const rootPath = join(f.memoryRoot, 'scenes', `${f.root.id}.md`)
    const text = await readFile(rootPath, 'utf8')
    await writeFile(rootPath, text.replace('origin: mixed', 'origin: mixed\nstatus: archived'), 'utf8')
    const result = await f.resolve('构建链')
    const ids = result.entries.filter(entry => entry.mode === 'scene').map(entry => entry.sourceId)
    expect(ids).not.toContain(f.root.id)
    expect(ids).not.toContain(f.child.id)
    expect(ids).not.toContain(f.grand.id)
  })

  it('without containment edges the flat cue matching is unchanged', async () => {
    const f = await fixture()
    const entry = await f.store.upsertFact({ type: 'fact', factKind: 'decision', key: '口径', statement: '以财务为准', privacy: 'normal' })
    const scene = await f.writer.createScene({ title: '指标口径任务', cues: '指标口径 / metric definition；别名: 口径, caliber', memberPaths: [entry.path] })
    await f.writer.syncAll()
    const graph = await loadGraph(f.scopeRoot, PERSONAL_MEMORY_GRAPH_ID)
    const result = await resolveMemoryContext({
      viewer: viewer(), usersRoot: f.usersRoot, userId: 'u1', graphs: [graph], personalMemoryRoot: f.memoryRoot, query: '口径',
    })
    const hit = result.entries.find(entry => entry.mode === 'scene')!
    expect(hit.sourceId).toBe(scene.id)
    expect(hit.body).toContain('caliber')
    expect(hit.body).not.toContain('树位置')
    expect(hit.body).not.toContain('命中来源')
  })
})
