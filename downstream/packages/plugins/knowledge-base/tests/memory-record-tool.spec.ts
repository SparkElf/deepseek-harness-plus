import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryRecordTools, type MemoryRecordToolHost } from '../src/memoryRecordTool.ts'
import { MemoryStore } from '../src/memoryStore.ts'
import { MemoryGraphWriter, PERSONAL_MEMORY_GRAPH_ID, SCENE_SUBSCENE_EDGE_TYPE } from '../src/memoryGraphWriter.ts'
import { exportGraphJson, writeManifest } from '../src/graphStore.ts'
import type { GraphManifest } from '../src/graphModel.ts'

const roots: string[] = []
async function tempRoot(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'kb-record-tool-'))
  roots.push(directory)
  return directory
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

function hostFor(root: string, guardian = true): MemoryRecordToolHost {
  const scopeRoot = join(root, 'personal', 'u1')
  const store = new MemoryStore(join(scopeRoot, '个人记忆图谱'))
  const writer = new MemoryGraphWriter({ scopeRoot })
  return {
    resolveCaller: async () => ({ userId: 'u1' }),
    isGuardianSession: async sessionId => guardian && sessionId === 'guardian-1',
    storeFor: async () => store,
    graphWriterFor: () => writer,
    skillsRootFor: async () => join(root, 'skills'),
  }
}

function tool(name: string, host: MemoryRecordToolHost) {
  const found = createMemoryRecordTools(host).find(definition => definition.name === name)
  if (found === undefined) throw new Error('missing tool ' + name)
  return found as unknown as { execute(args: Record<string, unknown>, exec: { agent?: { id?: string; session?: { id?: string; seq?: number } } }): Promise<Record<string, unknown>> }
}

describe('memory_record tool', () => {
  it('writes a preference and registers the graph node for the guardian session', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const result = await tool('memory_record', host).execute({
      type: 'preference', topic: '输出风格', value: '结论先行', app: 'report', privacy: 'private',
      aliases: ['conclusion first', 'output style'],
    }, { agent: { id: 'guardian-1' } })
    expect(result.ok).toBe(true)
    const text = await readFile(join(root, 'personal', 'u1', '个人记忆图谱', 'preference', `${result.id as string}.md`), 'utf8')
    expect(text).toContain('结论先行')
    const exported = await exportGraphJson(join(root, 'personal', 'u1', '.graphs', 'personal-memory'))
    expect(exported).toBeDefined()
    const manifest = JSON.parse(exported!)
    // per-entry 布局：新写入注册的是 `preference/<id>.md` 节点（汇总文件已退役）。
    expect(manifest.nodes.some((node: { path: string }) => node.path.startsWith('个人记忆图谱/preference/'))).toBe(true)
  })

  it('auto-injects sourceSession/sourceSeqs/origin/displayTitle from exec, ignoring AI restatement', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const result = await tool('memory_record', host).execute({
      type: 'preference', topic: '输出风格', value: '结论先行',
      aliases: ['conclusion first', 'output style'],
      // AI 不再复述溯源；即便误传也被系统注入覆盖。
      sourceSession: 'ai-faked', sourceSeqs: [999], origin: 'explicit', displayTitle: 'AI 标题',
    }, { agent: { id: 'guardian-1', session: { id: 'session-real', seq: 42 } } })
    expect(result.ok).toBe(true)
    const entry = await (await host.storeFor('u1')).getEntry(result.id as string)
    expect(entry?.sourceSession).toBe('session-real')
    expect(entry?.sourceSeqs).toEqual([41])
    expect(entry?.origin).toBe('auto')
    expect(entry?.displayTitle).not.toBe('AI 标题')
    expect(typeof entry?.displayTitle).toBe('string')
  })

  it('refuses a normal session', async () => {
    const root = await tempRoot()
    await expect(tool('memory_record', hostFor(root)).execute({
      type: 'fact', factKind: 'requirement', key: 'x', statement: 'y',
    }, { agent: { id: 'ordinary' } })).rejects.toThrow(/guardian/i)
  })

  it('rejects a plaintext secret even with a privacy label', async () => {
    const root = await tempRoot()
    await expect(tool('memory_record', hostFor(root)).execute({
      type: 'fact', factKind: 'clarification', key: 'token', statement: 'api_key=sk-1234567890abcdef',
    }, { agent: { id: 'guardian-1' } })).rejects.toThrow()
  })

  it('promotes structured SOP fields even when the SOP has a short body note', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    await tool('memory_record', host).execute({
      type: 'sop', slug: 'metric-check-body', title: '指标排查', trigger: '指标异常时',
      steps: ['查上游', '查口径'], tools: ['kb_search'], successCriteria: ['找到根因'],
      body: '这是备注，不是正文。', status: 'testing',
    }, { agent: { id: 'guardian-1' } })
    await tool('memory_promote_sop', host).execute({ slug: 'metric-check-body' }, { agent: { id: 'guardian-1' } })
    const skill = await readFile(join(root, 'skills', 'metric-check-body', 'SKILL.md'), 'utf8')
    expect(skill).toContain('触发条件：指标异常时')
    expect(skill).toContain('1. 查上游')
    expect(skill).toContain('kb_search')
    expect(skill).toContain('找到根因')
    expect(skill).toContain('这是备注，不是正文。')
  })

  it('promotes a SOP to a skill and deletes the SOP', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    await tool('memory_record', host).execute({
      type: 'sop', slug: 'metric-check', title: '指标排查', trigger: '指标异常时',
      steps: ['查上游', '查口径'], status: 'testing',
    }, { agent: { id: 'guardian-1' } })
    const result = await tool('memory_promote_sop', host).execute({ slug: 'metric-check' }, { agent: { id: 'guardian-1' } })
    expect(result.skillPath).toBe(join(root, 'skills', 'metric-check', 'SKILL.md'))
    await expect(readFile(join(root, 'personal', 'u1', '个人记忆图谱', 'SOP', 'metric-check.md'), 'utf8')).rejects.toThrow()
  })
})

describe('memory_record lesson type', () => {
  it('requires bilingual aliases for a lesson write', async () => {
     const root = await tempRoot()
     await expect(tool('memory_record', hostFor(root)).execute({
       type: 'lesson', errorSignature: 'E1', context: 'c', solution: 's',
     }, { agent: { id: 'guardian-1' } })).rejects.toThrow(/aliases/)
  })

  it('writes a lesson with aliases and maps the legacy pitfall value to lesson', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const result = await tool('memory_record', host).execute({
      type: 'pitfall', errorSignature: 'ECONNRESET', context: '大表查询', solution: '分页重试',
      aliases: ['踩坑', 'pitfall', '教训', 'lesson'],
    }, { agent: { id: 'guardian-1' } })
    expect(result.ok).toBe(true)
    const entry = await (await host.storeFor('u1')).getEntry(result.id as string)
    expect(entry).toMatchObject({ type: 'lesson', aliases: ['踩坑', 'pitfall', '教训', 'lesson'] })
    expect(entry!.path.startsWith('lesson/')).toBe(true)
    const text = await readFile(join(root, 'personal', 'u1', '个人记忆图谱', ...entry!.path.split('/')), 'utf8')
    // Compat mode (no SQLite seam) keeps frontmatter; the aliases ride it.
    expect(text).toMatch(/aliases:.*pitfall/u)
    expect(text).toContain('踩坑')
  })
})

describe('memory_scenes tool', () => {
  it('syncs the derived scene layer for the guardian and lists/refines scenes', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const store = await host.storeFor('u1')
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', sourceSession: 'session-1' })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', sourceSession: 'session-1' })
    const synced = await tool('memory_scenes', host).execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    expect(synced).toMatchObject({ ok: true, sceneCount: 1 })
    const scenes = synced.scenes as Array<{ id: string }>
    const listed = await tool('memory_scenes', host).execute({ action: 'list' }, { agent: { id: 'guardian-1' } })
    expect((listed.scenes as unknown[]).length).toBe(1)
    const updated = await tool('memory_scenes', host).execute({
      action: 'update', sceneId: scenes[0]!.id, cues: '指标口径 / metric definition；别名: 口径, caliber',
    }, { agent: { id: 'guardian-1' } })
    expect(updated).toMatchObject({ ok: true, updated: true })
  })

  it('refuses a normal session', async () => {
    const root = await tempRoot()
    await expect(tool('memory_scenes', hostFor(root)).execute({ action: 'sync' }, { agent: { id: 'ordinary' } }))
      .rejects.toThrow(/guardian/i)
  })
})

describe('conflict pending-review + reorg pipeline surfaces', () => {
  it('memory_record fact conflict returns conflict:true plus a conflictReview hint', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const first = await tool('memory_record', host).execute({
      type: 'fact', factKind: 'decision', key: '发布口径', statement: '以财务为准', aliases: ['finance baseline'],
    }, { agent: { id: 'guardian-1' } })
    expect(first).toMatchObject({ ok: true, created: true, conflict: false })
    expect(first.conflictReview).toBeUndefined()
    const second = await tool('memory_record', host).execute({
      type: 'fact', factKind: 'decision', key: '发布口径', statement: '以产品为准', aliases: ['product baseline'],
    }, { agent: { id: 'guardian-1' } })
    expect(second).toMatchObject({ ok: true, conflict: true, superseded: first.id })
    expect(String(second.conflictReview)).toContain('【冲突待复核】')
    expect(String(second.conflictReview)).toContain('dream')
    // The old entry stays on disk, marked superseded (replace, not delete);
    // getEntry/listEntries read active only, so inspect the retained file.
    const oldText = await readFile(join(root, 'personal', 'u1', '个人记忆图谱', first.path as string), 'utf8')
    expect(oldText).toContain('status: superseded')
    expect(oldText).toContain(`supersededBy: ${String(second.id)}`)
  })

  it('memory_scenes create accepts an empty memberPaths container parent', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const created = await tool('memory_scenes', host).execute({
      action: 'create', title: '构建链治理', cues: '构建链 / build chain；别名: 构建, build', memberPaths: [],
    }, { agent: { id: 'guardian-1' } })
    expect(created).toMatchObject({ ok: true, members: 0 })
    const listed = await tool('memory_scenes', host).execute({ action: 'list' }, { agent: { id: 'guardian-1' } })
    const scenes = listed.scenes as Array<{ id: string; origin: string; subscenes: string[] }>
    expect(scenes.find(scene => scene.id === created.id)).toMatchObject({ origin: 'mixed', subscenes: [] })
  })

  it('memory_scenes sync returns deterministic reorgSignals with a reorg-first note', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const store = await host.storeFor('u1')
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K1', statement: '甲', sourceSession: 'session-1' })
    await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K2', statement: '乙', sourceSession: 'session-1' })
    const synced = await tool('memory_scenes', host).execute({ action: 'sync' }, { agent: { id: 'guardian-1' } })
    const signals = synced.reorgSignals as Array<{ signal: string; evidence: string[]; verdict: string; action: string }>
    expect(signals.length).toBeGreaterThan(0)
    // The derived draft is unrefined → E6; no signal ever instructs forgetting.
    expect(signals.some(row => row.signal === 'E6')).toBe(true)
    for (const row of signals) {
      expect(row.evidence.length).toBeGreaterThan(0)
      expect(row.action).not.toMatch(/forget|真删/i)
    }
    expect(String(synced.reorgNote)).toContain('整理优先')
    expect(String(synced.reorgNote)).toContain('绝不自动遗忘')
  })

  it('memory_scenes get exposes the containment parent and subscenes', async () => {
    const root = await tempRoot()
    const host = hostFor(root)
    const store = await host.storeFor('u1')
    const entry = await store.upsertFact({ type: 'fact', factKind: 'decision', key: 'K', statement: 'S' })
    const parent = await tool('memory_scenes', host).execute({
      action: 'create', title: '领域根', cues: '领域 / domain', memberPaths: [],
    }, { agent: { id: 'guardian-1' } })
    const child = await tool('memory_scenes', host).execute({
      action: 'create', title: '任务事件', cues: '任务 / task event', memberPaths: [entry.path],
    }, { agent: { id: 'guardian-1' } })
    // The guardian links parent→child via kg_add has_subscene; inject the edge here.
    const listed = await tool('memory_scenes', host).execute({ action: 'list' }, { agent: { id: 'guardian-1' } })
    const scenes = listed.scenes as Array<{ id: string; nodeId?: string }>
    const parentNodeId = scenes.find(scene => scene.id === parent.id)!.nodeId!
    const childNodeId = scenes.find(scene => scene.id === child.id)!.nodeId!
    const scopeRoot = join(root, 'personal', 'u1')
    const exported = await exportGraphJson(join(scopeRoot, '.graphs', PERSONAL_MEMORY_GRAPH_ID))
    const manifest = JSON.parse(exported!) as GraphManifest
    manifest.edges.push({ id: 'sub-1', from: parentNodeId, to: childNodeId, type: SCENE_SUBSCENE_EDGE_TYPE })
    await writeManifest(join(scopeRoot, '.graphs', PERSONAL_MEMORY_GRAPH_ID), { manifest, raw: manifest as unknown as Record<string, unknown> })

    const got = await tool('memory_scenes', host).execute({ action: 'get', sceneId: child.id }, { agent: { id: 'guardian-1' } })
    expect(got).toMatchObject({ ok: true, parent: parent.id, subscenes: [] })
    const gotParent = await tool('memory_scenes', host).execute({ action: 'get', sceneId: parent.id }, { agent: { id: 'guardian-1' } })
    expect(gotParent).toMatchObject({ ok: true, subscenes: [child.id] })
    expect(gotParent.parent).toBeUndefined()
  })
})

describe('memory_agents_md tool', () => {
  function agentsHost(root: string): MemoryRecordToolHost {
    return { ...hostFor(root), agentsMdPathFor: async () => join(root, 'AGENTS.md') }
  }

  it('reads and curates the fenced auto section with evidence', async () => {
    const root = await tempRoot()
    const host = agentsHost(root)
    const read = await tool('memory_agents_md', host).execute({ action: 'read' }, { agent: { id: 'guardian-1' } })
    expect(read).toMatchObject({ ok: true, exists: false })
    const written = await tool('memory_agents_md', host).execute({
      action: 'write', rules: [{ text: '改动后必须跑门禁', sourceRef: 'mem-1' }],
    }, { agent: { id: 'guardian-1' } })
    expect(written).toMatchObject({ ok: true, changed: true, lineCount: 1 })
    const text = await readFile(join(root, 'AGENTS.md'), 'utf8')
    expect(text).toContain('<!-- dsh:auto:start -->')
    expect(text).toContain('改动后必须跑门禁')
    // The evidence gate rejects an unattributed rule.
    await expect(tool('memory_agents_md', host).execute({
      action: 'write', rules: [{ text: '无证据' }],
    }, { agent: { id: 'guardian-1' } })).rejects.toThrow(/sourceRef/)
    // An explicit user directive bypasses the gate.
    const bypass = await tool('memory_agents_md', host).execute({
      action: 'write', rules: [{ text: '用户全局硬指令' }], explicitUserDirective: true,
    }, { agent: { id: 'guardian-1' } })
    expect(bypass).toMatchObject({ ok: true, changed: true })
  })

  it('refuses writes when the deployment wires no AGENTS.md path', async () => {
    const root = await tempRoot()
    await expect(tool('memory_agents_md', hostFor(root)).execute({
      action: 'write', rules: [{ text: 'x', sourceRef: 'mem-1' }],
    }, { agent: { id: 'guardian-1' } })).rejects.toThrow(/personal deployments/)
  })
})
