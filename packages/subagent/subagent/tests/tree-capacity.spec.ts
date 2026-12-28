import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { liveConfig } from '../../../settings/settings/tests/live-config.ts'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { type SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import { type GenerateOptions, LlmAdapter, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { brandString } from '@deepseek-ai/dsh-brand'
import { textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { mountWorkingDirectoryFixture } from './working-directory-fixture.ts'
import { TestSessionQuery } from './test-session-query.ts'
import SubagentRuntime from '../src/index.ts'

/** One scripted response that waits on a caller-released gate before streaming. */
interface GatedEntry {
  chunks: StreamChunk[]
  gate?: Promise<undefined>
}

/** Adapter whose entries hold every model call open until the test releases them. */
class GatedAdapter extends LlmAdapter {
  constructor(private script: GatedEntry[]) {
    super()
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

/** Boot the continuable stack with the configured default capacity left at 8. */
async function setup(adapter: LlmAdapter) {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  const root = mkdtempSync(join(tmpdir(), 'dsh-subagent-tree-capacity-'))
  const persistenceFiber = await ctx.plugin(JsonlSessionPersistence, { root })
  cleanups.push(async () => {
    await persistenceFiber.dispose()
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(TestSessionQuery)
  await mountWorkingDirectoryFixture(ctx)
  if (ctx.get('sessionProjections') === undefined) await ctx.plugin(SessionProjectionRegistry)
  const config = await liveConfig(ctx, SubagentRuntime, {})
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  ctx.llm.registerAdapter(['mock'], adapter)
  const parent = (await ctx.agents.create({ sessionId: brandString<SessionId>('parent'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
  return { ctx, parent, config }
}

const testSignal = new AbortController().signal

function startSpec(parent: Agent) {
  return {
    provider: 'spawn',
    label: 'child task',
    prompt: [{ type: 'text' as const, text: 'child task' }], parent,
    signal: testSignal,
  }
}

/** Keep the root's own turn from consuming adapter entries. */
function parkParent(ctx: Context, parent: Agent): void {
  ctx.on('agent/pre-step', async ({ agent: subject }, next) => {
    if (subject !== parent) return next()
    return { kind: 'reject' as const }
  })
}

async function waitNoActivation(ctx: Context, childId: SessionId): Promise<void> {
  await vi.waitFor(() => {
    expect(ctx.agents.get(childId)).toBeUndefined()
  }, { timeout: 5_000 })
}

/** Assert one synchronous call rejects with the typed invalid-capacity failure. */
function expectInvalidCapacity(call: () => void): void {
  let caught: unknown
  try { call() } catch (error) { caught = error }
  expect(caught).toMatchObject({ code: 'INVALID_CAPACITY' })
}

/** Identical gated entries so concurrent starts cannot race the script order. */
function gatedEntries(count: number, gate: Promise<undefined>): GatedEntry[] {
  return Array.from({ length: count }, () => ({ chunks: textResponse('done'), gate }))
}

describe('per-tree capacity override', () => {
  it('bounds the guardian tree at 4 while an ordinary tree keeps the default 8', async () => {
    const release = Promise.withResolvers<undefined>()
    const adapter = new GatedAdapter(gatedEntries(12, release.promise))
    const { ctx, parent } = await setup(adapter)
    const guardian = (await ctx.agents.create({ sessionId: brandString<SessionId>('guardian'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    parkParent(ctx, parent)
    parkParent(ctx, guardian)
    try {
      ctx.subagents.setTreeCapacity(guardian.id, 4)
      expect(ctx.subagents.capacityOf(guardian)).toEqual({ running: 0, limit: 4 })
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 0, limit: 8 })
      const guardianChildren = []
      for (let index = 0; index < 4; index += 1) {
        guardianChildren.push(await ctx.subagents.startActivation({ ...startSpec(guardian), delivery: 'parent' }))
      }
      expect(ctx.subagents.capacityOf(guardian)).toEqual({ running: 4, limit: 4 })
      await expect(ctx.subagents.startActivation({ ...startSpec(guardian), delivery: 'parent' }))
        .rejects.toMatchObject({ code: 'ACTIVATION_LIMIT_REACHED', message: expect.stringContaining('active child limit: 4') })
      // A resident member observes its root's override, not the configured default.
      expect(ctx.subagents.capacityOf(ctx.agents.get(guardianChildren[0]!.childId)!)).toEqual({ running: 4, limit: 4 })
      const ordinaryChildren = []
      for (let index = 0; index < 8; index += 1) {
        ordinaryChildren.push(await ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' }))
      }
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 8, limit: 8 })
      await expect(ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' }))
        .rejects.toMatchObject({ code: 'ACTIVATION_LIMIT_REACHED', message: expect.stringContaining('active child limit: 8') })
      release.resolve(undefined)
      await Promise.all([...guardianChildren, ...ordinaryChildren].map(child => waitNoActivation(ctx, child.childId)))
      expect(ctx.subagents.capacityOf(guardian)).toEqual({ running: 0, limit: 4 })
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 0, limit: 8 })
    } finally {
      release.resolve(undefined)
      await ctx.fiber.dispose()
    }
  })

  it('applies an override keyed by the durable root session id before the root Agent exists', async () => {
    const release = Promise.withResolvers<undefined>()
    const { ctx, parent } = await setup(new GatedAdapter(gatedEntries(1, release.promise)))
    parkParent(ctx, parent)
    try {
      const lateRootId = brandString<SessionId>('late-root')
      ctx.subagents.setTreeCapacity(lateRootId, 4)
      const late = (await ctx.agents.create({ sessionId: lateRootId, agentOptions: { provider: 'mock', model: 'mock' } })).agent
      parkParent(ctx, late)
      expect(ctx.subagents.capacityOf(late)).toEqual({ running: 0, limit: 4 })
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 0, limit: 8 })
      const child = await ctx.subagents.startActivation({ ...startSpec(late), delivery: 'parent' })
      expect(ctx.subagents.capacityOf(ctx.agents.get(child.childId)!)).toEqual({ running: 1, limit: 4 })
      release.resolve(undefined)
      await waitNoActivation(ctx, child.childId)
    } finally {
      release.resolve(undefined)
      await ctx.fiber.dispose()
    }
  })

  it('revoking the override restores the configured default for new admissions', async () => {
    const release = Promise.withResolvers<undefined>()
    const { ctx, parent } = await setup(new GatedAdapter(gatedEntries(2, release.promise)))
    parkParent(ctx, parent)
    try {
      ctx.subagents.setTreeCapacity(parent.id, 1)
      const first = await ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' })
      await expect(ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' }))
        .rejects.toMatchObject({ code: 'ACTIVATION_LIMIT_REACHED' })
      ctx.subagents.setTreeCapacity(parent.id, undefined)
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 1, limit: 8 })
      const second = await ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' })
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 2, limit: 8 })
      // Revoking a tree without an override is an accepted no-op.
      ctx.subagents.setTreeCapacity(brandString<SessionId>('unknown-root'), undefined)
      release.resolve(undefined)
      await Promise.all([first, second].map(child => waitNoActivation(ctx, child.childId)))
    } finally {
      release.resolve(undefined)
      await ctx.fiber.dispose()
    }
  })

  it('keeps the override across configured-default edits while other trees follow them', async () => {
    const release = Promise.withResolvers<undefined>()
    const { ctx, parent, config } = await setup(new GatedAdapter(gatedEntries(1, release.promise)))
    const guardian = (await ctx.agents.create({ sessionId: brandString<SessionId>('guardian'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    parkParent(ctx, parent)
    parkParent(ctx, guardian)
    try {
      ctx.subagents.setTreeCapacity(guardian.id, 4)
      await config.update({ maxActiveSubagents: 2 })
      expect(ctx.subagents.capacityOf(guardian)).toEqual({ running: 0, limit: 4 })
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 0, limit: 2 })
      await config.update({ maxActiveSubagents: 10 })
      expect(ctx.subagents.capacityOf(guardian)).toEqual({ running: 0, limit: 4 })
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 0, limit: 10 })
      expect(ctx.subagents.maxActiveSubagents).toBe(10)
    } finally {
      release.resolve(undefined)
      await ctx.fiber.dispose()
    }
  })

  it('lowering an override below the occupied count keeps resident children running', async () => {
    const release = Promise.withResolvers<undefined>()
    const { ctx, parent } = await setup(new GatedAdapter(gatedEntries(3, release.promise)))
    parkParent(ctx, parent)
    try {
      const children = []
      for (let index = 0; index < 3; index += 1) {
        children.push(await ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' }))
      }
      ctx.subagents.setTreeCapacity(parent.id, 2)
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 3, limit: 2 })
      for (const child of children) expect(ctx.agents.get(child.childId)).toBeDefined()
      await expect(ctx.subagents.startActivation({ ...startSpec(parent), delivery: 'parent' }))
        .rejects.toMatchObject({ code: 'ACTIVATION_LIMIT_REACHED' })
      ctx.subagents.setTreeCapacity(parent.id, undefined)
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 3, limit: 8 })
      release.resolve(undefined)
      await Promise.all(children.map(child => waitNoActivation(ctx, child.childId)))
    } finally {
      release.resolve(undefined)
      await ctx.fiber.dispose()
    }
  })

  it('rejects invalid overrides without changing the effective limit', async () => {
    const { ctx, parent } = await setup(new GatedAdapter([]))
    try {
      for (const value of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
        expectInvalidCapacity(() => ctx.subagents.setTreeCapacity(parent.id, value))
      }
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 0, limit: 8 })
      ctx.subagents.setTreeCapacity(parent.id, 4)
      expectInvalidCapacity(() => ctx.subagents.setTreeCapacity(parent.id, 0))
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 0, limit: 4 })
      ctx.subagents.setTreeCapacity(parent.id, 1)
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 0, limit: 1 })
      ctx.subagents.setTreeCapacity(parent.id, Number.MAX_SAFE_INTEGER)
      expect(ctx.subagents.capacityOf(parent)).toEqual({ running: 0, limit: Number.MAX_SAFE_INTEGER })
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
