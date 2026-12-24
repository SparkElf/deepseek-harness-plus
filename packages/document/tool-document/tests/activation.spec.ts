/** Skill activation and request-header retention through real AgentLoop and Session lifecycles. */
import { Context } from '@deepseek-ai/cordis'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { type Agent } from '@deepseek-ai/dsh-agent'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, LlmAdapter, type ToolCallId, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { PtcInspectableValue, PtcRuntime, type PtcRunRequest, type PtcRunResult, type PtcRunSpec } from '@deepseek-ai/dsh-ptc-runtime'
import { type SessionId, SessionLogOffset } from '@deepseek-ai/dsh-session'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import * as ToolSkill from '@deepseek-ai/dsh-tool-skill'
import { executeToolFixture, stepToolNames } from '@deepseek-ai/dsh-tool-testkit'
import { projectToolSchema } from '@deepseek-ai/dsh-tools'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'
import * as ToolDocument from '../src/index.ts'

const NAMES = ['document_convert', 'document_recalculate', 'document_render']
const SKILLS = ['office']

function response(name?: string, args: object = {}): StreamChunk[] {
  if (name === undefined) return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text: 'Done' },
    { type: 'block-end', index: 0, block: { type: 'text', text: 'Done' } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
  const block = { type: 'tool-call' as const, id: brandString<ToolCallId>('load'), name, arguments: JSON.stringify(args) }
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: 0, id: block.id, name, argumentsDelta: block.arguments },
    { type: 'block-end', index: 0, block },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
}

class ScriptedAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  constructor(private readonly script: StreamChunk[][]) { super() }
  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const next = this.script.shift()
    if (next === undefined) throw new Error('Office test script exhausted')
    yield* next
  }
}

class SkillRuntime extends PtcRuntime {
  readonly language = 'typescript'
  readonly isolation = 'fixture'
  skill = 'office'
  resolve(request: PtcRunRequest): PtcRunSpec {
    return { ...request, cwd: request.cwd ?? process.cwd(), timeoutMs: request.timeoutMs ?? 120_000 }
  }
  async run(request: PtcRunRequest): Promise<PtcRunResult> {
    const resolved = await request.bindings[0]!.functions.skill!({ name: this.skill })
    return { output: [], value: resolved instanceof PtcInspectableValue ? resolved.value : resolved }
  }
}

async function harness(script: StreamChunk[][] = [], options: {
  ptc?: boolean
  root?: string
  skills?: string[]
  officeFirst?: boolean
} = {}) {
  const ctx = new Context()
  const cwd = await mkdtemp(join(tmpdir(), 'office-activation-'))
  onTestFinished(async () => { await ctx.fiber.dispose(); await rm(cwd, { recursive: true, force: true }) })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true, tools: { mode: options.ptc ? 'ptc' : 'native' } })
  if (options.ptc) await ctx.plugin(SkillRuntime)
  if (options.root !== undefined) await ctx.plugin(JsonlPersistence, { root: options.root, compression: 'none' })
  const loop = await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(SkillRegistry)
  for (const name of [...SKILLS, 'office-docx', 'other', 'custom-office']) ctx.skills.register({ name, source: 'runtime', description: name, content: `${name} instructions` })
  if (!options.officeFirst) await ctx.plugin(ToolSkill)
  const fiber = await ctx.plugin(ToolDocument, options.skills === undefined ? {} : { activationSkills: options.skills })
  if (options.officeFirst) await ctx.plugin(ToolSkill)
  const adapter = new ScriptedAdapter(script)
  ctx.llm.registerAdapter(['fixture'], adapter)
  const agent = await loop.create(brandString<SessionId>(`office-${randomUUID()}`), { provider: 'fixture', model: 'fixture' }, { cwd })
  return { ctx, agent, adapter, fiber }
}

async function turn(agent: Agent, text = 'Continue'): Promise<void> {
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
  await agent.whenIdle()
}

/** Office tools the Agent currently sees, as native declarations or PTC bindings. */
function admitted(ctx: Context, agent: Agent): string[] {
  return ctx.tools.getAll(agent).map(tool => tool.name).filter(name => NAMES.includes(name)).sort()
}

/** Office tools an Agent's next step can call: its native entries, or the bindings a PTC step declares in its SDK. */
async function callable(ctx: Context, agent: Agent): Promise<string[]> {
  const assembly = await ctx.systemPrompt.assemble({ scope: agent, agent, toolStep: ToolStep.capture(ctx.tools, agent) })
  return stepToolNames(assembly).filter(name => NAMES.includes(name))
}

describe('Resident document tools', () => {
  it.each([false, true])('admits all tools for every agent without a skill load (PTC=%s)', async (ptc) => {
    const { ctx, agent } = await harness([response()], { ptc })
    expect(await callable(ctx, agent)).toEqual(NAMES)
    if (!ptc) expect(admitted(ctx, agent)).toEqual(NAMES)
  })

  it('admits tools for agents created after the plugin', async () => {
    const { ctx } = await harness()
    const other = (await ctx.agents.create({ sessionId: brandString<SessionId>(`office-other-${randomUUID()}`) })).agent
    expect(admitted(ctx, other)).toEqual(NAMES)
  })

  it('admits tools for agents that exist when the plugin loads', async () => {
    const ctx = new Context()
    const cwd = await mkdtemp(join(tmpdir(), 'office-resident-'))
    onTestFinished(async () => { await ctx.fiber.dispose(); await rm(cwd, { recursive: true, force: true }) })
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true, tools: { mode: 'native' } })
    const loop = await mountAgentLoopTestHarness(ctx)
    const agent = await loop.create(brandString<SessionId>(`office-pre-${randomUUID()}`), { provider: 'fixture', model: 'fixture' }, { cwd })
    expect(admitted(ctx, agent)).toEqual([])
    await ctx.plugin(ToolDocument)
    expect(admitted(ctx, agent)).toEqual(NAMES)
  })

  it('restores resident tools for existing agents after a plugin reload', async () => {
    const { ctx, agent, fiber } = await harness()
    expect(admitted(ctx, agent)).toEqual(NAMES)
    await fiber.dispose()
    expect(admitted(ctx, agent)).toEqual([])
    await ctx.plugin(ToolDocument)
    expect(admitted(ctx, agent)).toEqual(NAMES)
  })

  it('validates the legacy activationSkills schema', () => {
    for (const activationSkills of [[], [''], ['Office'], ['has space'], [1]]) expect(() => ToolDocument.Config({ activationSkills } as never)).toThrow()
    expect(() => ToolDocument.Config({ activationSkills: ['office'] })).not.toThrow()
  })

  it.each([false, true])('keeps resident tools across persisted resume and fork (PTC=%s)', async (ptc) => {
    const root = await mkdtemp(join(tmpdir(), 'office-resume-'))
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const first = await harness([response(), response()], { root, ptc })
    await turn(first.agent)
    const sessionId = first.agent.session.id
    const seed = first.agent.session.snapshotEvents()
    expect(await callable(first.ctx, first.agent)).toEqual(NAMES)
    await first.ctx.fiber.dispose()

    const next = await harness([response(), response()], { root, ptc })
    const resumed = (await next.ctx.agents.resume({ resumeSessionId: sessionId })).agent
    expect(await callable(next.ctx, resumed)).toEqual(ptc ? [] : NAMES)
    await turn(resumed)
    const data = await next.ctx.sessionData.create(
      brandString<SessionId>('office-fork'),
      { isSeeded: true, parentSession: sessionId },
      { seed, inheritedEventCount: SessionLogOffset(seed.length) },
    )
    const forked = await next.ctx.agents.createFromData(data)
    expect(forked.agent.session.requestHeader()?.tools).toEqual(first.agent.session.requestHeader()?.tools)
    expect(await callable(next.ctx, forked.agent)).toEqual(ptc ? [] : NAMES)
    await turn(forked.agent)
    expect(next.adapter.requests.map(names)).toEqual(ptc ? [[], []] : [NAMES, NAMES])
  })

  it('keeps the header after replacing conversation history with a summary', async () => {
    const { ctx, agent, fiber } = await harness([response(), response()])
    await turn(agent, '/office')
    await turn(agent)
    const header = agent.session.requestHeader()
    const users = agent.session.snapshotEvents().filter(event => event.type === 'user/message')
    const start = users[0]!
    agent.session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Summary' }], source: { kind: 'user' } }), {
      surfaceOp: { op: 'replace', startSeq: start.seq, endSeq: start.seq },
      sourceEventSeqs: [start.seq],
    })
    expect(agent.session.requestHeader()).toBe(header)
    // Reload the plugin so that only the retained header can restore the tools.
    await fiber.dispose()
    await ctx.plugin(ToolDocument)
    expect(admitted(ctx, agent)).toEqual(NAMES)
  })

  it('loses a pre-header activation when the plugin reloads and activates again on the next skill load', async () => {
    const { ctx, agent, fiber } = await harness([response()])
    await turn(agent, '/office')
    expect(admitted(ctx, agent)).toEqual(NAMES)
    expect(agent.session.requestHeader()?.tools?.map(tool => tool.name).filter(name => NAMES.includes(name))).toEqual([])
    await fiber.dispose()
    expect(admitted(ctx, agent)).toEqual([])
    await ctx.plugin(ToolDocument)
    expect(admitted(ctx, agent)).toEqual([])
    await executeToolFixture(ctx, { name: 'skill', arguments: { name: 'office' }, agent, callId: brandString<ToolCallId>('reload'), signal })
    expect(admitted(ctx, agent)).toEqual(NAMES)
  })
})
