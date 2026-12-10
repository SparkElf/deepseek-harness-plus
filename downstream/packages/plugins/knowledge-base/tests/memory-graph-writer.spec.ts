import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadGraph, validateGraph, type GraphManifest } from '../src/graphModel.ts'
import { exportGraphJson, writeManifest } from '../src/graphStore.ts'
import {
  MemoryGraphWriter,
  MemoryGraphWriterError,
  PERSONAL_MEMORY_GRAPH_ID,
  syncPersonalMemoryGraph,
} from '../src/memoryGraphWriter.ts'
import { MemoryStore } from '../src/memoryStore.ts'

const bases: string[] = []
const NOW = new Date('2026-11-12T10:00:00+08:00')

interface Fixture {
  base: string
  scopeRoot: string
  memoryRoot: string
  store: MemoryStore
  writer: MemoryGraphWriter
}

async function fixture(options: { memoryRoot?: string } = {}): Promise<Fixture> {
  const base = await mkdtemp(join(tmpdir(), 'kb-memory-graph-'))
  bases.push(base)
  const scopeRoot = join(base, 'personal')
  const memoryRoot = join(scopeRoot, options.memoryRoot ?? '个人记忆图谱')
  const store = new MemoryStore(memoryRoot, { now: () => NOW })
  const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW, ...(options.memoryRoot === undefined ? {} : { memoryRoot: options.memoryRoot }) })
  return { base, scopeRoot, memoryRoot, store, writer }
}

async function manifestAt(scopeRoot: string): Promise<Record<string, unknown> & {
  version: number
  nodes: Array<{ id: string; path: string; title?: string; summary?: string }>
  edges: Array<{ id: string; from: string; to: string; type: string }>
}> {
  const text = await exportGraphJson(join(scopeRoot, '.graphs', PERSONAL_MEMORY_GRAPH_ID))
  if (text === undefined) throw new Error('the personal-memory store does not exist')
  return JSON.parse(text) as never
}

async function seedAll(store: MemoryStore): Promise<void> {
  await store.upsertPreference({ type: 'preference', topic: '输出风格', value: '先给结论' })
  await store.upsertLesson({ type: 'lesson', errorSignature: 'ECONNRESET', context: 'c', solution: 's' })
  await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K', statement: 'S' })
  await store.appendLog({
    type: 'episodic',
    summary: '做了一次下钻',
    sourceTime: '2026-11-12T09:00:00+08:00',
  })
  await store.writeSop({ type: 'sop', title: 'SOP A', trigger: 't', steps: ['s'] })
  await store.writeSop({ type: 'sop', title: 'SOP B', trigger: 't', steps: ['s'] })
}

afterEach(async () => {
  await Promise.all(bases.splice(0).map(base => rm(base, { recursive: true, force: true })))
})

describe('ensureGraph', () => {
  it('creates an empty valid personal-memory graph on first access', async () => {
    const { scopeRoot, writer } = await fixture()

    const result = await writer.ensureGraph()

    expect(result.changed).toBe(true)
    expect(result.nodeCount).toBe(0)
    const manifest = await manifestAt(scopeRoot)
    expect(manifest).toMatchObject({
      schemaVersion: 1,
      id: 'personal-memory',
      name: '个人记忆图谱',
      scope: 'personal',
      status: 'draft',
      visibility: 'private',
      nodes: [],
      edges: [],
    })
    expect(manifest.version).toBe(1)

    const loaded = await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID)
    expect(validateGraph(loaded)).toEqual([])

    const again = await writer.ensureGraph()
    expect(again).toMatchObject({ changed: false, nodeCount: 0 })
  })
})

describe('registerPath', () => {
  it('adds one scope-relative node and stays idempotent', async () => {
    const { scopeRoot, store, writer } = await fixture()
    const written = await store.upsertPreference({ type: 'preference', topic: '输出风格', value: '先给结论' })

    // 纯 per-entry：注册的是 `preference/<id>.md` 节点，不再有汇总文件。
    const first = await writer.registerPath(written.path)
    expect(first.changed).toBe(true)
    expect(first.nodeCount).toBe(1)

    const manifest = await manifestAt(scopeRoot)
    expect(manifest.nodes).toHaveLength(1)
    expect(manifest.nodes[0]).toMatchObject({
      id: `memory-个人记忆图谱-${written.path.replace(/\.md$/u, '').replace(/\//gu, '-')}`,
      path: `个人记忆图谱/${written.path}`,
    })
    // 显示缓存：标题可读，绝不是 mem-uuid 文件 stem。
    expect(manifest.nodes[0]?.title).toBeTruthy()
    expect(manifest.nodes[0]?.title?.startsWith('mem-')).toBe(false)
    expect(manifest.version).toBe(2)

    const loaded = await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID)
    expect(validateGraph(loaded)).toEqual([])
    expect(loaded.nodes[0]).toMatchObject({ path: `个人记忆图谱/${written.path}`, missing: false })

    const again = await writer.registerPath(written.path)
    expect(again).toMatchObject({ changed: false, nodeCount: 1 })
    expect((await manifestAt(scopeRoot)).version).toBe(2)
  })

  it('registers daily logs and SOP files as separate nodes', async () => {
    const { scopeRoot, store, writer } = await fixture()
    await store.appendLog({ type: 'episodic', summary: '事件', sourceTime: '2026-11-12T09:00:00+08:00' })
    await store.writeSop({ type: 'sop', title: '指标口径排查', trigger: 't', steps: ['s'] })

    await writer.registerPath('记忆日志/2026-11-12.md')
    const result = await writer.registerPath('SOP/指标口径排查.md')

    expect(result.nodeCount).toBe(2)
    const manifest = await manifestAt(scopeRoot)
    expect(manifest.nodes.map(node => node.path)).toEqual([
      '个人记忆图谱/记忆日志/2026-11-12.md',
      '个人记忆图谱/SOP/指标口径排查.md',
    ].sort())
  })

  it('refuses a missing document and a path outside the memory root', async () => {
    const { writer } = await fixture()

    await expect(writer.registerPath('偏好.md')).rejects.toMatchObject({
      name: 'MemoryGraphWriterError',
      code: 'missing-memory-document',
    } satisfies Partial<MemoryGraphWriterError>)

    await expect(writer.registerPath('../escape.md')).rejects.toMatchObject({ code: 'unsafe-path' })
  })
})

describe('syncAll', () => {
  it('creates the empty graph when syncAll is the first access', async () => {
    const { scopeRoot, writer } = await fixture()

    const result = await writer.syncAll()

    expect(result).toMatchObject({ changed: true, nodeCount: 0 })
    const loaded = await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID)
    expect(loaded.manifest.nodes).toEqual([])
    expect(validateGraph(loaded)).toEqual([])
  })

  it('reconciles every store file into the graph and keeps the manifest valid', async () => {
    const { scopeRoot, store, writer } = await fixture()
    await seedAll(store)

    const result = await writer.syncAll()

    expect(result.nodeCount).toBe(6)
    const manifest = await manifestAt(scopeRoot)
    const paths = manifest.nodes.map(node => node.path)
    expect(paths).toEqual([...paths].sort())
    // per-entry 布局：三类去重记忆各一个 `preference|lesson|fact/<id>.md` 节点，
    // 聚合视图不再入图；日文档与两份 SOP 仍是独立节点。
    expect(paths).toContain('个人记忆图谱/SOP/SOP-A.md')
    expect(paths).toContain('个人记忆图谱/SOP/SOP-B.md')
    expect(paths).toContain('个人记忆图谱/记忆日志/2026-11-12.md')
    expect(paths.filter(path => path.startsWith('个人记忆图谱/preference/'))).toHaveLength(1)
    expect(paths.filter(path => path.startsWith('个人记忆图谱/lesson/'))).toHaveLength(1)
    expect(paths.filter(path => path.startsWith('个人记忆图谱/fact/'))).toHaveLength(1)
    expect(new Set(manifest.nodes.map(node => node.id)).size).toBe(6)
    for (const path of paths) expect(path.startsWith('个人记忆图谱/')).toBe(true)

    const loaded = await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID)
    expect(validateGraph(loaded)).toEqual([])
    expect(loaded.nodes.every(node => node.missing === false)).toBe(true)

    const stable = await writer.syncAll()
    expect(stable).toMatchObject({ changed: false, nodeCount: 6 })
    expect((await manifestAt(scopeRoot)).version).toBe(manifest.version)
  })

  it('removes a deleted SOP node and any edge that referenced it', async () => {
    const { scopeRoot, store, writer } = await fixture()
    await seedAll(store)
    await writer.syncAll()

    const manifest = await manifestAt(scopeRoot)
    const logNode = manifest.nodes.find(node => node.path.endsWith('2026-11-12.md'))
    const sopNode = manifest.nodes.find(node => node.path.endsWith('SOP-A.md'))
    expect(logNode).toBeDefined()
    expect(sopNode).toBeDefined()
    manifest.edges.push({
      id: 'edge-log-sop',
      from: logNode!.id,
      to: sopNode!.id,
      type: 'derived_from',
    })
    await writeManifest(join(scopeRoot, '.graphs', PERSONAL_MEMORY_GRAPH_ID), {
      manifest: manifest as unknown as GraphManifest,
      raw: manifest,
    })
    expect(validateGraph(await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID))).toEqual([])

    await store.deleteSop('SOP-A')
    const result = await writer.syncAll()

    expect(result.nodeCount).toBe(5)
    const next = await manifestAt(scopeRoot)
    expect(next.nodes.some(node => node.path.endsWith('SOP-A.md'))).toBe(false)
    expect(next.edges).toEqual([])
    expect(validateGraph(await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID))).toEqual([])
  })

  it('keeps existing node ids stable when new files appear', async () => {
    const { scopeRoot, store, writer } = await fixture()
    await store.upsertPreference({ type: 'preference', topic: 'T', value: 'V' })
    await writer.syncAll()
    const before = await manifestAt(scopeRoot)
    const preferenceId = before.nodes[0]?.id

    await store.writeSop({ type: 'sop', title: '新 SOP', trigger: 't', steps: ['s'] })
    await writer.syncAll()
    const after = await manifestAt(scopeRoot)
    expect(after.nodes.find(node => node.path.startsWith('个人记忆图谱/preference/'))?.id).toBe(preferenceId)
    expect(after.version).toBe(before.version + 1)
  })
})

describe('removePath and custom layout', () => {
  it('removes one node by memory-relative path', async () => {
    const { scopeRoot, store, writer } = await fixture()
    const written = await store.upsertPreference({ type: 'preference', topic: 'T', value: 'V' })
    await writer.registerPath(written.path)

    const result = await writer.removePath(written.path)

    expect(result).toMatchObject({ changed: true, nodeCount: 0 })
    expect((await manifestAt(scopeRoot)).nodes).toEqual([])
    expect(validateGraph(await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID))).toEqual([])
  })

  it('supports a nested custom memory root and the one-shot helper', async () => {
    const { scopeRoot, store } = await fixture({ memoryRoot: '记忆/个人' })
    await store.upsertPreference({ type: 'preference', topic: 'T', value: 'V' })

    const result = await syncPersonalMemoryGraph({ scopeRoot, memoryRoot: '记忆/个人', now: () => NOW })

    expect(result.nodeCount).toBe(1)
    const manifest = await manifestAt(scopeRoot)
    expect(manifest.nodes[0]?.path.startsWith('记忆/个人/preference/')).toBe(true)
    expect(validateGraph(await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID))).toEqual([])
  })
})

describe('node display cache', () => {
  it('fills title/summary from the injected meta authority and loads them back', async () => {
    const { scopeRoot, store } = await fixture()
    const written = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K', statement: 'S' })
    const meta = new Map([[written.path, { title: '事实：K 决策', summary: '一句话事实摘要。' }]])
    const writer = new MemoryGraphWriter({
      scopeRoot,
      now: () => NOW,
      displayMeta: () => Promise.resolve(meta),
    })

    await writer.syncAll()

    const manifest = await manifestAt(scopeRoot)
    const node = manifest.nodes.find(candidate => candidate.path === `个人记忆图谱/${written.path}`)
    expect(node).toMatchObject({ title: '事实：K 决策', summary: '一句话事实摘要。' })
    const loaded = await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID)
    expect(validateGraph(loaded)).toEqual([])
    expect(loaded.nodes.find(candidate => candidate.path === node?.path)).toMatchObject({
      title: '事实：K 决策',
      summary: '一句话事实摘要。',
    })
  })

  it('never uses a mem-uuid stem as the title and derives the summary from the body', async () => {
    const { scopeRoot } = await fixture()
    const directory = join(scopeRoot, '个人记忆图谱', 'fact')
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'mem-deadbeef.md'), 'key: K\nstatement: 第一句。第二句更长。\n', 'utf8')
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })

    await writer.syncAll()

    const manifest = await manifestAt(scopeRoot)
    expect(manifest.nodes[0]).toMatchObject({ title: '事实记录', summary: '第一句。' })
    expect(manifest.nodes[0]?.title).not.toContain('mem-')
  })

  it('keeps a front-matter title (refined scene) when meta has no entry', async () => {
    const { scopeRoot } = await fixture()
    const directory = join(scopeRoot, '个人记忆图谱', 'scenes')
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'scene-x.md'),
      '---\nid: memory-个人记忆图谱-scenes-scene-x\ntitle: 手工场景\ntype: topic\norigin: mixed\n---\n\n线索正文。\n', 'utf8')
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })

    await writer.syncAll()

    const manifest = await manifestAt(scopeRoot)
    expect(manifest.nodes[0]).toMatchObject({ title: '手工场景', summary: '线索正文。' })
    expect(validateGraph(await loadGraph(scopeRoot, PERSONAL_MEMORY_GRAPH_ID))).toEqual([])
  })

  it('refreshes the cache when the meta title changes', async () => {
    const { scopeRoot, store } = await fixture()
    const written = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K', statement: 'S' })
    let title = '旧标题'
    const writer = new MemoryGraphWriter({
      scopeRoot,
      now: () => NOW,
      displayMeta: () => Promise.resolve(new Map([[written.path, { title, summary: '摘要。' }]])),
    })
    await writer.syncAll()
    const before = await manifestAt(scopeRoot)
    expect(before.nodes[0]?.title).toBe('旧标题')

    title = '新标题'
    const result = await writer.syncAll()

    expect(result.changed).toBe(true)
    const after = await manifestAt(scopeRoot)
    expect(after.nodes[0]?.title).toBe('新标题')
    expect(after.version).toBe(before.version + 1)
  })

  it('caps the derived summary at one sentence of at most 60 characters', async () => {
    const { scopeRoot } = await fixture()
    const directory = join(scopeRoot, '个人记忆图谱', 'fact')
    await mkdir(directory, { recursive: true })
    const long = '这是一个非常长的句子'.repeat(10)
    await writeFile(join(directory, 'mem-long.md'), `statement: ${long}。第二句。\n`, 'utf8')
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })

    await writer.syncAll()

    const summary = (await manifestAt(scopeRoot)).nodes[0]?.summary ?? ''
    expect(summary.length).toBeLessThanOrEqual(60)
    expect(summary).not.toContain('\n')
    expect(summary.endsWith('…')).toBe(true)
  })

  it('derives a SOP title/summary from the legacy H1+marker+frontmatter layout', async () => {
    const { scopeRoot } = await fixture()
    const directory = join(scopeRoot, '个人记忆图谱', 'SOP')
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'fanout-demo.md'),
      '# 并行收口协议\n\n<!-- memory:entry -->\n---\nid: memory-个人记忆图谱-SOP-fanout-demo\ntype: sop\ntitle: 并行收口协议\ntrigger: fan-out 子任务超范围扩面。第二句。\n---\n\n低置信：保留观察。\n', 'utf8')
    const writer = new MemoryGraphWriter({ scopeRoot, now: () => NOW })

    await writer.syncAll()

    const manifest = await manifestAt(scopeRoot)
    // The trigger is the one-line summary; the `<!-- memory:entry -->` marker
    // must never leak into it (it once cut to `<!` at the comment's `!`).
    expect(manifest.nodes[0]).toMatchObject({ title: '并行收口协议', summary: 'fan-out 子任务超范围扩面。' })
    expect(manifest.nodes[0]?.summary).not.toContain('<!')
  })
})
