/**
 * A delegating Agent's model switch follows its existing subagent tree:
 * continuable children and deeper descendants, including cold ones, record
 * the same route and effort. The latest choice on either side wins; the
 * propagation never fans out from a selection it wrote itself.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { type GenerateOptions, LlmAdapter, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { type SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { brandString } from '@deepseek-ai/dsh-brand'
import { textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import { mountWorkingDirectoryFixture } from './working-directory-fixture.ts'
import { TestSessionQuery } from './test-session-query.ts'
import { loadStoredSession } from './persistence-helpers.ts'
import SubagentRuntime from '../src/index.ts'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import { subagentManager } from './manager-internals.ts'

/** Script entry: stream response chunks after an optional gate opens. */
interface GatedEntry {
  chunks: StreamChunk[]
  gate?: Promise<undefined>
}

/** Adapter whose scripted entries can hold open so children stay live for recursion. */
class GatedAdapter extends LlmAdapter {
  private readonly script: GatedEntry[]

  constructor(entries: GatedEntry[]) {
    super()
    this.script = [...entries]
  }

  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const entry = this.script.shift()
    if (!entry) throw new Error('GatedAdapter: script exhausted')
    if (entry.gate) await entry.gate
    for (const chunk of entry.chunks) {
      if (options.signal?.aborted) throw new Error('aborted')
      yield chunk
    }
  }
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  const errors: unknown[] = []
  for (const cleanup of cleanups.splice(0)) {
    try { await cleanup() } catch (error) { errors.push(error) }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new AggregateError(errors, 'temp-root cleanup failed')
})

async function setup(adapter: LlmAdapter) {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  const root = mkdtempSync(join(tmpdir(), 'dsh-subagent-model-follow-'))
  const persistenceFiber = await ctx.plugin(JsonlSessionPersistence, { root })
  cleanups.push(async () => {
    await persistenceFiber.dispose()
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(TestSessionQuery)
  await mountWorkingDirectoryFixture(ctx)
  await ctx.plugin(SubagentRuntime, { maxDepth: 2 })
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  ctx.llm.registerAdapter(['mock'], adapter)
  cleanups.push(async () => { await ctx.fiber.dispose() })
  const parent = (await ctx.agents.create({ sessionId: brandString<SessionId>('parent'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
  return { ctx, parent }
}

function startSpec(parent: Agent, maxDepth = 2) {
  return {
    provider: 'spawn',
    label: 'child task',
    prompt: [{ type: 'text' as const, text: 'child task' }],
    parent,
    signal: new AbortController().signal,
    maxDepth,
  }
}

async function waitNoActivation(ctx: Context, childId: SessionId): Promise<void> {
  await vi.waitFor(() => {
    expect(ctx.agents.get(childId)).toBeUndefined()
  }, { timeout: 15_000 })
}

async function recordedSelections(ctx: Context, id: SessionId): Promise<string[]> {
  const loaded = await loadStoredSession(ctx.sessionPersistence, id)
  return loaded.events
    .filter(event => event.type === 'model/selection')
    .map(event => event.data.model)
}

async function waitSelections(ctx: Context, id: SessionId, expected: string[]): Promise<void> {
  await vi.waitFor(async () => {
    expect(await recordedSelections(ctx, id)).toEqual(expected)
  }, { timeout: 15_000 })
}

describe('subagent model follow', () => {
  it('follows a parent switch through cold children and grandchildren, and the latest switch wins', { timeout: 30_000 }, async () => {
    const gate = Promise.withResolvers<undefined>()
    const adapter = new GatedAdapter([
      { chunks: textResponse('child done'), gate: gate.promise },
      { chunks: textResponse('grandchild done'), gate: gate.promise },
      { chunks: textResponse('later child done') },
    ])
    const { ctx, parent } = await setup(adapter)
    const child = await ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' })
    const childAgent = ctx.agents.get(child.childId)
    expect(childAgent).toBeDefined()
    const grandchild = await ctx.subagents.startActivation({ ...startSpec(childAgent!), delivery: 'parent' })
    gate.resolve(undefined)
    await waitNoActivation(ctx, child.childId)
    await waitNoActivation(ctx, grandchild.childId)
    expect(await recordedSelections(ctx, child.childId)).toEqual(['mock'])
    expect(await recordedSelections(ctx, grandchild.childId)).toEqual(['mock'])

    const calls = vi.spyOn(subagentManager(ctx), 'selectModel')
    parent.model.select({ provider: 'mock', model: 'mock-2' })
    await waitSelections(ctx, child.childId, ['mock', 'mock-2'])
    await waitSelections(ctx, grandchild.childId, ['mock', 'mock-2'])
    expect(calls).toHaveBeenCalledTimes(2)
    // No self-written child event fans out again: the call count stays put.
    await new Promise(resolve => setImmediate(resolve))
    expect(calls).toHaveBeenCalledTimes(2)

    // A child's own explicit switch moves its own subtree; the parent stays put.
    await ctx.subagents.selectModel(child.childId, { provider: 'mock', model: 'mock-3' }, { kind: 'user' }, new AbortController().signal)
    await waitSelections(ctx, child.childId, ['mock', 'mock-2', 'mock-3'])
    await waitSelections(ctx, grandchild.childId, ['mock', 'mock-2', 'mock-3'])
    expect(parent.model.current()).toMatchObject({ provider: 'mock', model: 'mock-2' })

    // The parent's next switch follows the child back into line.
    parent.model.select({ provider: 'mock', model: 'mock-4' })
    await waitSelections(ctx, child.childId, ['mock', 'mock-2', 'mock-3', 'mock-4'])
    await waitSelections(ctx, grandchild.childId, ['mock', 'mock-2', 'mock-3', 'mock-4'])

    // A child created after the switch inherits the parent's current route.
    const later = await ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' })
    await waitNoActivation(ctx, later.childId)
    expect(await recordedSelections(ctx, later.childId)).toEqual(['mock-4'])
  })

  it('coalesces a burst of parent switches into the latest selection', { timeout: 20_000 }, async () => {
    const adapter = new GatedAdapter([{ chunks: textResponse('child done') }])
    const { ctx, parent } = await setup(adapter)
    const child = await ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' })
    await waitNoActivation(ctx, child.childId)
    await waitSelections(ctx, child.childId, ['mock'])

    const calls = vi.spyOn(subagentManager(ctx), 'selectModel')
    parent.model.select({ provider: 'mock', model: 'mock-2' })
    parent.model.select({ provider: 'mock', model: 'mock-3' })
    await waitSelections(ctx, child.childId, ['mock', 'mock-3'])
    expect(calls).toHaveBeenCalledTimes(1)
  })
})
