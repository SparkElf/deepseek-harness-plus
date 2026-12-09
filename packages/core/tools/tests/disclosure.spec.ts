import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { agentEvents } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createLiveSession, createInboxStub, MemorySessionDataService, unsupportedModel } from '@deepseek-ai/dsh-agent-loop-testkit'
import SessionStore from '@deepseek-ai/dsh-session-store'
import type { Session } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { defineTool } from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import { createScope } from '@deepseek-ai/dsh-scope'
import type { Scope } from '@deepseek-ai/dsh-scope'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'

const testToolSignal = new AbortController().signal

/** Mount the tools service with the session, skill, and registry dependencies disclosure reads. */
async function mount(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(SkillRegistry)
  return ctx
}

function tool(name: string, disclosure?: ToolDefinition['disclosure'], group?: string): ToolDefinition {
  return {
    name,
    description: `tool ${name}`,
    parameters: { type: 'object', properties: {} },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value as string }],
    },
    execute: (): Promise<string> => Promise.resolve(`ran:${name}`),
    ...group !== undefined ? { group } : {},
    ...disclosure !== undefined ? { disclosure } : {},
  }
}

/** The five resident entries plus twenty-nine hidden tools of the acceptance caliber. */
function registerCatalog(ctx: Context): void {
  for (const name of ['kb_search', 'kb_chunk_get', 'kb_outline', 'memory_search', 'memory_context']) {
    ctx.tools.register(tool(name))
  }
  for (const name of ['kb_file_write', 'kb_file_move', 'kb_file_delete', 'kb_file_mkdir', 'kb_file_extract']) {
    ctx.tools.register(tool(name, { default: 'hidden', unlockBy: ['skill:knowledge-base'] }, 'kb-files'))
  }
  for (const name of ['kb_grant_list', 'kb_grant_set', 'kb_review_list', 'kb_review_decide', 'kb_config_get', 'kb_config_update', 'kb_sync', 'kb_index_rebuild', 'kb_vectorize', 'kb_audit_list']) {
    ctx.tools.register(tool(name, { default: 'hidden', unlockBy: ['skill:knowledge-base'] }, 'kb-admin'))
  }
  for (const name of ['kg_add', 'kg_get', 'kg_set', 'kg_del']) {
    ctx.tools.register(tool(name, { default: 'hidden', unlockBy: ['skill:knowledge-base'] }, 'kg'))
  }
  for (const name of ['memory_record', 'memory_scenes', 'memory_guardian_send', 'memory_rule_governance', 'memory_agents_md', 'memory_migrate', 'memory_promote_sop']) {
    ctx.tools.register(tool(name, { default: 'hidden', unlockBy: ['skill:memory'] }, 'mem-write'))
  }
  ctx.tools.register(tool('kb_outline_save', { default: 'hidden', unlockBy: ['skill:knowledge-base'] }, 'kb-files'))
  ctx.tools.register(tool('kb_outline_rewrite', { default: 'hidden', unlockBy: ['skill:knowledge-base'] }, 'kb-files'))
  ctx.tools.register(tool('memory_guardian_run', { default: 'hidden', unlockBy: ['skill:memory'] }, 'mem-write'))
}

const RESIDENT = ['kb_chunk_get', 'kb_outline', 'kb_search', 'memory_context', 'memory_search']

/** Mint an agent whose scope key is the agent itself, with a live store-published session. */
async function mintAgent(ctx: Context, id: string, seed?: readonly SessionEvent[]): Promise<{ agent: Agent; scope: Scope; session: Session }> {
  const sessionId = brandString<SessionId>(id)
  const session = await createLiveSession(ctx, { id: sessionId, ...seed !== undefined ? { seed } : {} })
  const agent: Agent = {
    id: sessionId,
    options: {},
    session,
    model: unsupportedModel(),
    inbox: createInboxStub(),
    status: 'idle',
    ctx: new Context(),
    send: () => {},
    followup: () => {},
    steer: () => {},
    inject: () => {},
    cancel: () => {},
    runMaintenance: task => task(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
  let scope!: Scope
  await ctx.plugin(Object.assign((inner: Context) => { scope = createScope(inner, agent) },
    { inject: ['tools', 'systemPrompt'] }))
  ;(agent as { ctx: Context }).ctx = scope.ctx
  return { agent, scope, session }
}

async function created(ctx: Context, agent: Agent): Promise<void> {
  await agentEvents(ctx, agent).serial('agent/created', { source: 'startup' })
}

function names(ctx: Context, agent: Agent): string[] {
  return ctx.tools.getAll(agent).map(definition => definition.name).sort()
}

async function run(ctx: Context, name: string, agent: Agent): Promise<string> {
  const result = await executeToolFixture(ctx, {
    signal: testToolSignal,
    callId: brandString<ToolCallId>('c1'),
    name,
    arguments: {},
    agent,
  })
  const first = result.content[0]
  return first?.type === 'text' ? first.text : JSON.stringify(result.content)
}

/** Wait for the coordinator's queued recompute to settle on the expected visible names. */
async function expectNames(ctx: Context, agent: Agent, expected: string[]): Promise<void> {
  await vi.waitFor(() => { expect(names(ctx, agent)).toEqual([...expected].sort()) })
}

describe('tool disclosure', () => {
  it('masks declared-hidden tools at agent creation and keeps undeclared tools visible', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    ctx.tools.register(tool('bash'))
    const { agent } = await mintAgent(ctx, 'default-view')
    await created(ctx, agent)
    await expectNames(ctx, agent, [...RESIDENT, 'bash'])
    // The unscoped view and another agent's creation are unaffected by the mask.
    expect(ctx.tools.getAll().map(definition => definition.name)).toHaveLength(35)
  })

  it('unlocks skill-bound groups on a skill/invocation event and keeps other skills hidden', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    const { agent, session } = await mintAgent(ctx, 'skill-unlock')
    await created(ctx, agent)
    await expectNames(ctx, agent, RESIDENT)
    session.append('skill/invocation', { name: 'knowledge-base', via: 'tool' })
    await vi.waitFor(() => { expect(names(ctx, agent)).toContain('kb_file_write') })
    const visible = names(ctx, agent)
    expect(visible).toContain('kb_grant_set')
    expect(visible).not.toContain('memory_record')
    // Without a sections declaration every group bound to the skill is whole-skill.
    expect(visible).toContain('kg_add')
  })

  it('keeps sections-bound groups hidden on skill load and unlocks them on the bound reference read', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    ctx.skills.register({
      name: 'knowledge-base',
      description: 'kb skill',
      content: 'body',
      source: 'runtime',
      metadata: { sections: [{ ref: 'references/graph.md', tools: ['kg'] }] },
    })
    const { agent, session } = await mintAgent(ctx, 'ref-unlock')
    await created(ctx, agent)
    session.append('skill/invocation', { name: 'knowledge-base', via: 'tool' })
    await vi.waitFor(() => { expect(names(ctx, agent)).toContain('kb_file_write') })
    expect(names(ctx, agent)).not.toContain('kg_add')
    session.append('skill/reference-read', { name: 'knowledge-base', ref: 'references/graph.md' })
    await vi.waitFor(() => { expect(names(ctx, agent)).toContain('kg_add') })
    // An unbound reference read unlocks nothing.
    session.append('skill/reference-read', { name: 'knowledge-base', ref: 'references/other.md' })
    await expectNames(ctx, agent, [...RESIDENT, 'kb_file_write', 'kb_file_move', 'kb_file_delete', 'kb_file_mkdir', 'kb_file_extract',
      'kb_grant_list', 'kb_grant_set', 'kb_review_list', 'kb_review_decide', 'kb_config_get', 'kb_config_update', 'kb_sync',
      'kb_index_rebuild', 'kb_vectorize', 'kb_audit_list', 'kg_add', 'kg_get', 'kg_set', 'kg_del',
      'kb_outline_save', 'kb_outline_rewrite'])
  })

  it('unlocks a group through a sections binding even without a matching ref unlockBy entry', async () => {
    const ctx = await mount()
    ctx.tools.register(tool('entry'))
    ctx.tools.register(tool('bound_tool', { default: 'hidden', unlockBy: ['skill:demo'] }, 'bound'))
    ctx.skills.register({
      name: 'demo',
      description: 'demo skill',
      content: 'body',
      source: 'runtime',
      metadata: { sections: [{ ref: 'references/part.md', tools: ['bound'] }] },
    })
    const { agent, session } = await mintAgent(ctx, 'sections-only')
    await created(ctx, agent)
    await expectNames(ctx, agent, ['entry'])
    session.append('skill/invocation', { name: 'demo', via: 'user' })
    await vi.waitFor(() => { expect(names(ctx, agent)).toEqual(['entry']) })
    session.append('skill/reference-read', { name: 'demo', ref: 'references/part.md' })
    await vi.waitFor(() => { expect(names(ctx, agent)).toEqual(['bound_tool', 'entry']) })
  })

  it('exempts a session the exemption service names, keeping every declared tool visible', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    ctx.provide('toolDisclosureExemptions', { isExempt: (sessionId: SessionId) => sessionId === ('guardian' as SessionId) })
    const { agent } = await mintAgent(ctx, 'guardian')
    await created(ctx, agent)
    expect(names(ctx, agent)).toHaveLength(34)
    const ordinary = await mintAgent(ctx, 'ordinary')
    await created(ctx, ordinary.agent)
    await expectNames(ctx, ordinary.agent, RESIDENT)
  })

  it('leaves a session unmasked when the exemption check fails', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    ctx.provide('toolDisclosureExemptions', { isExempt: () => { throw new Error('identity store unavailable') } })
    const { agent } = await mintAgent(ctx, 'exemption-failure')
    await created(ctx, agent)
    expect(names(ctx, agent)).toHaveLength(34)
  })

  it('lifts a mask installed while a slow exemption check was pending', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    let resolveExempt!: (value: boolean) => void
    ctx.provide('toolDisclosureExemptions', { isExempt: () => new Promise<boolean>(resolve => { resolveExempt = resolve }) })
    const { agent, session } = await mintAgent(ctx, 'slow-exempt')
    const createdPromise = agentEvents(ctx, agent).serial('agent/created', { source: 'startup' })
    session.append('skill/invocation', { name: 'knowledge-base', via: 'tool' })
    await vi.waitFor(() => { expect(names(ctx, agent)).not.toContain('memory_record') })
    resolveExempt(true)
    await createdPromise
    expect(names(ctx, agent)).toHaveLength(34)
  })

  it('fails a hard call to a masked tool as UNKNOWN_TOOL and runs it after unlock', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    const { agent, session } = await mintAgent(ctx, 'hard-call')
    await created(ctx, agent)
    await expectNames(ctx, agent, RESIDENT)
    expect(await run(ctx, 'kb_file_write', agent)).toBe('Error: unknown tool "kb_file_write"')
    session.append('skill/invocation', { name: 'knowledge-base', via: 'tool' })
    await vi.waitFor(() => { expect(names(ctx, agent)).toContain('kb_file_write') })
    expect(await run(ctx, 'kb_file_write', agent)).toBe('ran:kb_file_write')
  })

  it('releases the mask when the agent scope unwinds and starts a new session at the default view', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    const first = await mintAgent(ctx, 'ending-session')
    await created(ctx, first.agent)
    first.session.append('skill/invocation', { name: 'knowledge-base', via: 'tool' })
    await vi.waitFor(() => { expect(names(ctx, first.agent)).toContain('kb_file_write') })
    await agentEvents(ctx, first.agent).emit('agent/disposed', {})
    await first.scope.dispose()
    expect(ctx.tools.getAll(first.agent).map(definition => definition.name)).toHaveLength(34)
    const second = await mintAgent(ctx, 'fresh-session')
    await created(ctx, second.agent)
    await expectNames(ctx, second.agent, RESIDENT)
  })

  it('keeps two sessions independent: one unlocks, the other stays masked', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    const a = await mintAgent(ctx, 'session-a')
    const b = await mintAgent(ctx, 'session-b')
    await created(ctx, a.agent)
    await created(ctx, b.agent)
    a.session.append('skill/invocation', { name: 'knowledge-base', via: 'tool' })
    await vi.waitFor(() => { expect(names(ctx, a.agent)).toContain('kb_file_write') })
    expect(names(ctx, b.agent)).toEqual(RESIDENT)
    expect(await run(ctx, 'kb_file_write', b.agent)).toBe('Error: unknown tool "kb_file_write"')
  })

  it('replays durable skill facts from history when an agent is created on a resumed session', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    ctx.skills.register({
      name: 'knowledge-base',
      description: 'kb skill',
      content: 'body',
      source: 'runtime',
      metadata: { sections: [{ ref: 'references/graph.md', tools: ['kg'] }] },
    })
    const seed: SessionEvent[] = [
      { type: 'skill/invocation', seq: SessionSeq(0), time: 0, data: { name: 'knowledge-base', via: 'tool' } },
      { type: 'skill/reference-read', seq: SessionSeq(1), time: 0, data: { name: 'knowledge-base', ref: 'references/graph.md' } },
    ]
    const { agent } = await mintAgent(ctx, 'resumed-session', seed)
    await created(ctx, agent)
    await vi.waitFor(() => { expect(names(ctx, agent)).toContain('kg_add') })
    expect(names(ctx, agent)).toContain('kb_file_write')
    expect(names(ctx, agent)).not.toContain('memory_record')
  })

  it('replays legacy skill-invocation injections recorded before the skill events existed', async () => {
    const ctx = await mount()
    registerCatalog(ctx)
    const { agent, session } = await mintAgent(ctx, 'legacy-session')
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'skill body' }],
      source: { kind: 'skill-invocation', name: 'knowledge-base', form: 'instructions' },
    }), { surfaceOp: 'append' })
    await created(ctx, agent)
    await vi.waitFor(() => { expect(names(ctx, agent)).toContain('kb_file_write') })
  })

  it('masks tools registered after agent creation and tracks registration unwind', async () => {
    const ctx = await mount()
    ctx.tools.register(tool('entry'))
    const { agent, session } = await mintAgent(ctx, 'late-registration')
    await created(ctx, agent)
    await expectNames(ctx, agent, ['entry'])
    const disposeLate = ctx.tools.register(tool('late', { default: 'hidden', unlockBy: ['skill:late-skill'] }, 'late'))
    ctx.tools.register(tool('other', { default: 'hidden', unlockBy: ['skill:late-skill'] }, 'late'))
    await vi.waitFor(() => { expect(names(ctx, agent)).toEqual(['entry']) })
    disposeLate()
    await vi.waitFor(() => { expect(names(ctx, agent)).toEqual(['entry']) })
    session.append('skill/invocation', { name: 'late-skill', via: 'tool' })
    await vi.waitFor(() => { expect(names(ctx, agent)).toEqual(['entry', 'other']) })
  })

  it('rejects malformed disclosure declarations at registration', async () => {
    const ctx = await mount()
    expect(() => ctx.tools.register(tool('bad-default', { default: 'sometimes' as 'visible' }))).toThrow(/disclosure\.default/)
    expect(() => ctx.tools.register(tool('bad-key', { default: 'hidden', unlockBy: ['group:kb'] }))).toThrow(/unlockBy/)
    expect(() => ctx.tools.register(tool('empty-skill', { default: 'hidden', unlockBy: ['skill:'] }))).toThrow(/unlockBy/)
    expect(() => ctx.tools.register(tool('escaping-ref', { default: 'hidden', unlockBy: ['ref:kb:../outside.md'] }))).toThrow(/unlockBy/)
    expect(() => ctx.tools.register(tool('absolute-ref', { default: 'hidden', unlockBy: ['ref:kb:/etc/passwd'] }))).toThrow(/unlockBy/)
    expect(() => ctx.tools.register(tool('empty-group', { default: 'hidden' }, ''))).toThrow(/group/)
  })

  it('carries group and disclosure through defineTool without projecting them', async () => {
    const ctx = await mount()
    const definition = defineTool({
      name: 'defined-hidden',
      description: 'defined hidden tool',
      parameters: {},
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      group: 'defined',
      disclosure: { default: 'hidden', unlockBy: ['skill:defined-skill'] },
      execute: () => Promise.resolve('ran'),
    })
    expect(definition.group).toBe('defined')
    expect(definition.disclosure).toEqual({ default: 'hidden', unlockBy: ['skill:defined-skill'] })
    ctx.tools.register(definition)
    const { agent, session } = await mintAgent(ctx, 'defined-tool')
    await created(ctx, agent)
    await expectNames(ctx, agent, [])
    session.append('skill/invocation', { name: 'defined-skill', via: 'tool' })
    await vi.waitFor(() => { expect(names(ctx, agent)).toEqual(['defined-hidden']) })
  })

  it('keeps groups whole-skill when the skill definition cannot be read', async () => {
    const ctx = await mount()
    ctx.tools.register(tool('entry'))
    ctx.tools.register(tool('guarded', { default: 'hidden', unlockBy: ['skill:broken'] }, 'guarded'))
    ctx.skills.register({
      name: 'broken',
      description: 'broken skill',
      content: 'body',
      source: 'runtime',
      metadata: { sections: [{ ref: 'references/part.md', tools: ['guarded'] }] },
    })
    const { agent, session } = await mintAgent(ctx, 'broken-sections')
    await created(ctx, agent)
    const registry = ctx.get('skills') as SkillRegistry
    vi.spyOn(registry, 'get').mockRejectedValue(new Error('provider unavailable'))
    session.append('skill/invocation', { name: 'broken', via: 'tool' })
    // Without readable sections the group stays whole-skill: more visible, never less.
    await vi.waitFor(() => { expect(names(ctx, agent)).toEqual(['entry', 'guarded']) })
  })
})
