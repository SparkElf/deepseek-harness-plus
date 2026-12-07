/**
 * The factory's default-composition fallback: an Agent whose creation setup
 * bound no preset joins the Session's recorded preset or the deployment
 * default before publication, so every creation and resume owner composes the
 * same tool set. The incident regression: a baseline life composed WITH the
 * preset (the API/auto-resume owner) followed by a raw resume WITHOUT setup
 * (a plugin trigger owner) must keep the tool set identical and log no
 * tool-removal.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import LlmRuntime, { createUserMessage } from '@deepseek-ai/dsh-llm'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import AgentPresets from '@deepseek-ai/dsh-agent-preset-registry'
import { MockAdapter, textResponse } from './mock-adapter.ts'

const sid = (id: string): SessionId => brandString<SessionId>(id)
const route = { provider: 'mock', model: 'mock' }
const plugin = (name: string): string => new URL(`./fixtures/${name}`, import.meta.url).href
const contribution = (tool: string) => ({ id: tool, plugins: [{ name: plugin('preset-contribute.mjs'), config: { tool } }] })

interface HarnessOptions {
  /** Mount the preset registry; omitted composes a preset-free deployment. */
  registry?: boolean
  /** Deployment default preset; omitted leaves the registry without one. */
  default?: string
  /** Scripted model responses, one entry per model call. */
  responses?: ReturnType<typeof textResponse>[]
}

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup() })

async function harness(options: HarnessOptions = {}): Promise<{ ctx: Context; root: string; adapter: MockAdapter }> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-preset-fallback-'))
  const ctx = new Context()
  cleanups.push(async () => {
    try { await ctx.fiber.dispose() } finally { await rm(root, { recursive: true, force: true }) }
  })
  ctx.baseUrl = new URL('./fixtures/', import.meta.url).href
  const adapter = new MockAdapter(options.responses ?? [])
  await ctx.plugin(Loader)
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt, { personaPrefix: '' })
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  // The backend mounts BEFORE the loop so root teardown unwinds the loop first.
  await ctx.plugin(JsonlSessionPersistence, { root })
  await ctx.plugin(AgentLoop, { agents: [] })
  if (options.registry !== false) {
    await ctx.plugin(AgentPresets, options.default === undefined ? {} : { default: options.default })
    for (const id of ['standard', 'minimal']) {
      await ctx.plugin({
        inject: ['agentPresets'],
        async* apply(child: Context) { yield await child.agentPresets.register(contribution(id)) },
      })
    }
  }
  ctx.llm.registerAdapter(['mock'], adapter)
  return { ctx, root, adapter }
}

/** Run one scripted turn so the request header and tool diff are logged. */
async function turn(agent: Agent): Promise<void> {
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
  await agent.whenIdle()
}

const toolNames = (agent: Agent): string[] => agent.ctx.tools.getAll(agent).map(tool => tool.name)
type DeveloperMessageEvent = Extract<SessionEvent, { type: 'developer/message' }>
const removalEvents = (agent: Agent): DeveloperMessageEvent[] => agent.session.snapshotEvents().filter((event): event is DeveloperMessageEvent =>
  event.type === 'developer/message'
  && event.data.message.source?.kind === 'tool-registry'
  && event.data.message.content.some(block => block.type === 'tool-removal'))

describe('factory default-composition fallback', () => {
  it('composes the deployment default for a creation whose setup binds no preset', async () => {
    const { ctx, root } = await harness({ registry: true, default: 'standard', responses: [textResponse('ok')] })
    const handle = await ctx.agents.create({ sessionId: sid('fallback-create'), meta: { cwd: root }, agentOptions: route })
    const agent = handle.agent
    expect(ctx.agentPresets.composedPreset(agent.ctx)).toBe('standard')
    expect(toolNames(agent)).toEqual(['standard'])
    await turn(agent)
    expect(agent.session.requestHeader()?.tools?.map(tool => tool.name)).toEqual(['standard'])
    expect(agent.session.snapshotEvents()
      .filter(event => event.type === 'agent-preset/selected')
      .map(event => event.data.agentPreset)).toEqual(['standard'])
  })

  it('keeps the tool set identical across a raw resume of a preset-composed baseline and logs no removal', async () => {
    const { ctx, root } = await harness({ registry: true, default: 'standard', responses: [textResponse('first'), textResponse('second')] })
    // First life: the API/auto-resume owner composes the preset through setup.
    const first = await ctx.agents.create({
      sessionId: sid('fallback-resume'),
      meta: { cwd: root },
      agentOptions: route,
      setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'standard') },
    })
    await turn(first.agent)
    const baseline = first.agent.session.requestHeader()?.tools?.map(tool => tool.name)
    expect(baseline).toEqual(['standard'])
    await first.dispose()
    // Second life: a plugin trigger resumes through the raw factory, no setup.
    const second = await ctx.agents.resume({ resumeSessionId: sid('fallback-resume'), agentOptions: route })
    expect(ctx.agentPresets.composedPreset(second.agent.ctx)).toBe('standard')
    expect(toolNames(second.agent)).toEqual(['standard'])
    await turn(second.agent)
    expect(second.agent.session.requestHeader()?.tools?.map(tool => tool.name)).toEqual(baseline)
    expect(removalEvents(second.agent)).toEqual([])
  })

  it('prefers the Session-recorded preset over the deployment default', async () => {
    const { ctx, root } = await harness({ registry: true, default: 'standard' })
    const handle = await ctx.agents.create({ sessionId: sid('fallback-recorded'), meta: { cwd: root, agentPreset: 'minimal' }, agentOptions: route })
    expect(ctx.agentPresets.composedPreset(handle.agent.ctx)).toBe('minimal')
    expect(toolNames(handle.agent)).toEqual(['minimal'])
    expect(handle.agent.session.snapshotEvents().some(event => event.type === 'agent-preset/selected')).toBe(false)
  })

  it('does not override a preset the setup already bound', async () => {
    const { ctx, root } = await harness({ registry: true, default: 'standard' })
    const handle = await ctx.agents.create({
      sessionId: sid('fallback-bound'),
      meta: { cwd: root },
      agentOptions: route,
      setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'minimal') },
    })
    expect(ctx.agentPresets.composedPreset(handle.agent.ctx)).toBe('minimal')
    expect(toolNames(handle.agent)).toEqual(['minimal'])
  })

  it('still logs a real tool removal when a resume genuinely changes the composition', async () => {
    const { ctx, root } = await harness({ registry: true, default: 'standard', responses: [textResponse('first'), textResponse('second')] })
    const first = await ctx.agents.create({
      sessionId: sid('fallback-real-removal'),
      meta: { cwd: root },
      agentOptions: route,
      setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'standard') },
    })
    await turn(first.agent)
    await first.dispose()
    const second = await ctx.agents.resume({
      resumeSessionId: sid('fallback-real-removal'),
      agentOptions: route,
      setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'minimal') },
    })
    await turn(second.agent)
    const removals = removalEvents(second.agent)
    expect(removals).toHaveLength(1)
    expect(removals[0]?.data.message.content).toEqual([
      { type: 'tool-addition', toolName: 'minimal' },
      { type: 'tool-removal', toolName: 'standard' },
    ])
  })

  it('leaves a preset-free deployment unchanged', async () => {
    const { ctx, root } = await harness({ registry: false })
    const handle = await ctx.agents.create({ sessionId: sid('fallback-free'), meta: { cwd: root }, agentOptions: route })
    expect(ctx.get('agentPresets')).toBeUndefined()
    expect(toolNames(handle.agent)).toEqual([])
    expect(handle.agent.session.snapshotEvents().some(event => event.type === 'agent-preset/selected')).toBe(false)
  })

  it('leaves an unbound Agent alone when the registry has no default and the Session records none', async () => {
    const { ctx, root } = await harness({ registry: true })
    const handle = await ctx.agents.create({ sessionId: sid('fallback-no-default'), meta: { cwd: root }, agentOptions: route })
    expect(ctx.agentPresets.composedPreset(handle.agent.ctx)).toBeUndefined()
    expect(toolNames(handle.agent)).toEqual([])
    expect(handle.agent.session.snapshotEvents().some(event => event.type === 'agent-preset/selected')).toBe(false)
  })
})
