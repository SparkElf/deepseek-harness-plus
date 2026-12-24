/**
 * Context-trim ladder behavior: escalation drops on model-switch pressure and
 * overflow recovery, the summarizer route fallback chain, and the
 * default-model change hook.
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import BasicCompactionEngine from '@deepseek-ai/dsh-compaction-basic'
import type { BasicCompactionConfig } from '@deepseek-ai/dsh-compaction-basic'
import { toolPairingBalancedAfter, toolPairingBalancedBefore } from '@deepseek-ai/dsh-compaction'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  createUserMessage,
  createMessage,
  createSystemMessage,
  createToolResultMessage,
  LlmAdapter,
  LlmRuntime,
  CONTEXT_WINDOW_EXCEEDED_CODE,
} from '@deepseek-ai/dsh-llm'
import type {
  ContentBlock,
  GenerateOptions,
  LlmAttemptId,
  LlmFailure,
  LlmResolvedModelInfo,
  StreamChunk,
  ToolCallId,
} from '@deepseek-ai/dsh-llm'
import { buildForkSeed, SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { SessionId, Session as SessionInterface } from '@deepseek-ai/dsh-session'
import { type Session } from '@deepseek-ai/dsh-session-store'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import ToolResultPruner, { SHADOW_MARKER } from '@deepseek-ai/dsh-compaction-tool-result-pruner'
import { agentEvents, type Agent, type RequestFinishAction } from '@deepseek-ai/dsh-agent'
import { createUnpublishedSession, MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import type {} from '@deepseek-ai/dsh-settings'
import type { SettingsNamespace } from '@deepseek-ai/dsh-settings'

const SIGNAL = new AbortController().signal
const MODEL = 'test-model'
const SMALL = 'small'
const AUTH_FAILURE = { kind: 'error', failure: { code: 'AUTH', message: 'previous route unavailable' } } as const

/** Adapter declaring one fixed context window; never summarizes. */
class ContextAdapter extends LlmAdapter {
  constructor(private readonly contextWindow: number) {
    super()
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({
      provider,
      id: model,
      name: model,
      context: { contextWindow: this.contextWindow },
    })
  }

  override async * stream(): AsyncIterable<StreamChunk> {
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

/** Scripted summarization adapter recording the exact request envelope. */
class ScriptedAdapter extends LlmAdapter {
  lastOptions: GenerateOptions | undefined
  calls = 0

  constructor(
    private readonly blocks: readonly ContentBlock[],
    private readonly finish: (StreamChunk & { type: 'finish' })['reason'] = { kind: 'stop' },
    private readonly contextWindow?: number,
  ) {
    super()
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({
      provider,
      id: model,
      name: model,
      ...this.contextWindow === undefined ? {} : { context: { contextWindow: this.contextWindow } },
    })
  }

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.lastOptions = options
    this.calls += 1
    for (const [index, block] of this.blocks.entries()) {
      yield { type: 'block-start', index, blockType: block.type }
      if (block.type === 'text') {
        yield { type: 'text-delta', index, text: block.text }
      } else {
        yield { type: 'block-end', index, block }
      }
    }
    yield { type: 'finish', reason: this.finish }
  }
}

function createContext(): Context {
  const ctx = new Context()
  void new LlmRuntime(ctx)
  void new SessionStore(ctx)
  new PersistedSessionDataService(ctx)
  new SessionProjectionRegistry(ctx)
  void new TokenMeter(ctx)
  onTestFinished(() => ctx.fiber.dispose())
  return ctx
}

/** Declare the small destination window for switch and overflow pricing. */
function smallWindow(ctx: Context, window = 1_000): void {
  ctx.llm.registerAdapter([SMALL], new ContextAdapter(window))
}

function agent(session: SessionInterface, model?: string): Agent {
  return {
    session,
    options: model === undefined ? {} : { provider: model, model },
    model: { current: () => undefined },
  } as Agent
}

/** Closed two-message turns followed by one open turn, optionally with a system head. */
async function conversation(
  ctx: Context,
  turns = 4,
  text = 'fixture '.repeat(80),
  system?: string,
): Promise<Session> {
  const session = await createUnpublishedSession(ctx, { id: brandString<SessionId>(`trim-conversation-${turns}`) })
  for (let turn = 1; turn <= turns; turn += 1) {
    session.append('turn/start', { turn })
    if (turn === 1 && system !== undefined) {
      session.append('system/message', {
        turn,
        step: 1,
        message: createSystemMessage(system),
      }, { surfaceOp: 'append' })
    }
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: `${text} user ${turn}` }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    session.append('step/start', { turn, step: 1 })
    if (turn === 1) {
      session.append('request/header', {
        header: { config: { provider: MODEL, model: MODEL } },
        reason: 'initial',
      })
    }
    session.append('assistant/message', {
      stream: [],
      turn,
      step: 1,
      message: createMessage({
        role: 'assistant',
        content: [{ type: 'text', text: `${text} assistant ${turn}` }],
        source: { kind: 'model', provider: MODEL, model: MODEL },
      }),
    }, { surfaceOp: 'append' })
    session.append('step/end', { turn, step: 1 })
    session.append('turn/end', { turn, reason: { kind: 'completed' } })
  }
  session.append('turn/start', { turn: turns + 1 })
  return session
}

/** Closed tool-call/result turns followed by one open turn. */
async function toolConversation(ctx: Context, turns = 3): Promise<Session> {
  const session = await createUnpublishedSession(ctx, { id: brandString<SessionId>('trim-tools') })
  for (let turn = 1; turn <= turns; turn += 1) {
    const callId = brandString<ToolCallId>(`trim-call-${turn}`)
    session.append('turn/start', { turn })
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: `request ${turn} `.repeat(300) }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    session.append('step/start', { turn, step: 1 })
    if (turn === 1) {
      session.append('request/header', {
        header: { config: { provider: MODEL, model: MODEL } },
        reason: 'initial',
      })
    }
    session.append('assistant/message', {
      stream: [],
      turn,
      step: 1,
      message: createMessage({
        role: 'assistant',
        content: [
          { type: 'text', text: `calling ${turn} `.repeat(300) },
          { type: 'tool-call', id: callId, name: 'read', arguments: '{}' },
        ],
        source: { kind: 'model', provider: MODEL, model: MODEL },
      }),
    }, { surfaceOp: 'append' })
    session.append('tool/call', { turn, step: 1, callId, name: 'read', arguments: '{}' })
    session.append('tool/result', {
      turn,
      step: 1,
      message: createToolResultMessage({
        callId,
        content: [{ type: 'text', text: `result ${turn} `.repeat(300) }],
        isError: false,
      }),
    }, { surfaceOp: 'append' })
    session.append('step/end', { turn, step: 1 })
    session.append('turn/end', { turn, reason: { kind: 'completed' } })
  }
  session.append('turn/start', { turn: turns + 1 })
  return session
}

/** Propose a step on the selected route through the real pre-step waterfall. */
async function requestAs(ctx: Context, owner: Agent, provider: string, model: string, signal = SIGNAL): Promise<void> {
  await agentEvents(ctx, owner).waterfall(
    'agent/pre-step',
    { turn: 5, step: 1, signal, messages: [], modelSelection: { provider, model } },
    () => Promise.resolve({ kind: 'enter' as const, messages: [] }),
  )
}

function request(ctx: Context, session: SessionInterface, provider: string, model: string, signal = SIGNAL): Promise<void> {
  return requestAs(ctx, agent(session, MODEL), provider, model, signal)
}

/** Dispatch one canonical overflow failure through the real request-finish waterfall. */
async function recover(ctx: Context, owner: Agent, signal = SIGNAL): Promise<boolean> {
  const failure: LlmFailure = { message: 'provider overflow', code: CONTEXT_WINDOW_EXCEEDED_CODE }
  const turn = owner.session.snapshotEvents().findLast(event => event.type === 'turn/start')?.data.turn ?? 1
  const action = await agentEvents(ctx, owner).waterfall(
    'agent/request-finish',
    {
      turn,
      step: 1,
      attemptId: brandString<LlmAttemptId>('test:1'),
      config: { provider: 'test', model: 'test' },
      reason: { kind: 'error', failure },
      startTime: 0,
      endTime: 0,
      retryPolicy: undefined,
      signal,
    },
    () => Promise.resolve(undefined as RequestFinishAction),
  )
  return action?.kind === 'retry'
}

function trimMarkers(session: SessionInterface): Array<{ droppedTurns: number; summary: string | undefined; text: string }> {
  return session.snapshotEvents().flatMap(event => {
    if (event.type !== 'user/message' || event.data.source.kind !== 'context-trim') return []
    const source = event.data.source
    return [{
      droppedTurns: source.droppedTurns,
      summary: source.form === 'notice' ? source.summary : undefined,
      text: event.data.content.map(block => block.type === 'text' ? block.text : '').join(''),
    }]
  })
}

/** The deadlock configuration: an absolute retention floor at/above the small window's threshold. */
const DEADLOCK_CONFIG: BasicCompactionConfig = {
  headroomTokens: 0,
  maxTokens: 32,
  thresholdRatio: 0.9,
  retainTail: true,
  retainTokens: 900,
}

/** Register a failing or answering summarizer on the previous route. */
function previousRoute(ctx: Context, fails: boolean): ScriptedAdapter {
  const adapter = new ScriptedAdapter([{ type: 'text', text: 'checkpoint' }], fails ? AUTH_FAILURE : { kind: 'stop' })
  ctx.llm.registerAdapter([MODEL], adapter)
  return adapter
}

describe('context trim ladder', () => {
  let fixtureCtx!: Context
  beforeEach(async () => {
    fixtureCtx = new Context()
    await fixtureCtx.plugin(MemorySessionDataService)
    // The upstream session-state-map change reads requestHeader() from the session
    // state graph; SessionStore registers requestHeaderStateDefinition, matching the
    // production profile mount so the fixture's sessions fold their committed header.
    await fixtureCtx.plugin(SessionStore)
  })
  afterEach(async () => {
    await fixtureCtx.fiber.dispose()
  })

  it('drops the oldest turns model-free when the retention floor deadlocks a smaller window', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    const adapter = previousRoute(ctx, true)
    void new BasicCompactionEngine(ctx, DEADLOCK_CONFIG)
    const session = await conversation(fixtureCtx, 4)
    const previous = session.requestHeader()
    expect(ctx.tokenMeter.measure(session, { config: { provider: SMALL, model: SMALL } }).totalTokens)
      .toBeGreaterThan(1_000)

    await request(ctx, session, SMALL, SMALL)

    // The failed summary escalates to model-free drops; no summary ever commits.
    expect(adapter.calls).toBe(1)
    expect(session.snapshotEvents().some(event => event.type === 'compaction/summary')).toBe(false)
    const markers = trimMarkers(session)
    // One marker event per round; the latest carries the cumulative facts.
    expect(markers).toHaveLength(2)
    // Each marker records its own round's delta; whole-log counters sum them.
    expect(markers.map(marker => marker.droppedTurns)).toEqual([1, 1])
    expect(markers.at(-1)!.summary).toContain('dropped 2 turns')
    expect(markers.at(-1)!.summary).toContain(`${SMALL}/${SMALL}`)
    expect(markers.at(-1)!.text).toContain('2 earlier conversation turns were dropped')
    expect(ctx.tokenMeter.measure(session, { config: { provider: SMALL, model: SMALL } }).totalTokens)
      .toBeLessThan(900)
    // The switch check never commits the destination header itself.
    expect(session.requestHeader()).toEqual(previous)
    // Every drop round is priced by an adjacent compaction/prune record.
    expect(session.snapshotEvents().filter(event => event.type === 'compaction/prune').length)
      .toBeGreaterThanOrEqual(2)
  })

  it('summarizes with the lowered floor and escalates drops until the estimate fits', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    const adapter = previousRoute(ctx, false)
    void new BasicCompactionEngine(ctx, { ...DEADLOCK_CONFIG, thresholdRatio: 0.8 })
    // Twelve ~88-token turns: the lowered-floor summary lands between threshold
    // (800) and budget (1000), so one escalation drop must finish the fit.
    const session = await conversation(fixtureCtx, 12, 'fixture '.repeat(20))

    await request(ctx, session, SMALL, SMALL)

    expect(adapter.calls).toBeGreaterThanOrEqual(1)
    expect(adapter.lastOptions).toMatchObject({ provider: MODEL, model: MODEL, purpose: 'compaction' })
    const markers = trimMarkers(session)
    expect(markers.length).toBeGreaterThanOrEqual(1)
    expect(markers.at(-1)!.droppedTurns).toBeGreaterThanOrEqual(1)
    expect(ctx.tokenMeter.measure(session, { config: { provider: SMALL, model: SMALL } }).totalTokens)
      .toBeLessThan(800)
    expect(session.snapshotEvents().some(event => event.type === 'compaction/summary')).toBe(true)
  })

  it('keeps every turn when the overflow summary already fits the window', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    previousRoute(ctx, false)
    void new BasicCompactionEngine(ctx, { headroomTokens: 0, maxTokens: 32, thresholdRatio: 1 })
    const session = await conversation(fixtureCtx, 4)
    session.append('request/header', {
      header: { config: { provider: SMALL, model: SMALL } },
      reason: 'change',
    })
    const generation = session.surface.replaceGeneration

    expect(await recover(ctx, agent(session, SMALL))).toBe(true)

    expect(session.surface.replaceGeneration).toBeGreaterThan(generation)
    expect(trimMarkers(session)).toHaveLength(0)
    expect(ctx.tokenMeter.measure(session).totalTokens).toBeLessThan(1_000)
  })

  it('runs the ladder after a failed overflow summary and authorizes the retry', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    previousRoute(ctx, true)
    void new BasicCompactionEngine(ctx, { headroomTokens: 0, maxTokens: 32, thresholdRatio: 1 })
    const session = await conversation(fixtureCtx, 4)
    session.append('request/header', {
      header: { config: { provider: SMALL, model: SMALL } },
      reason: 'change',
    })
    const generation = session.surface.replaceGeneration

    expect(await recover(ctx, agent(session, SMALL))).toBe(true)

    expect(session.surface.replaceGeneration).toBeGreaterThan(generation)
    expect(trimMarkers(session).length).toBeGreaterThanOrEqual(1)
    expect(ctx.tokenMeter.measure(session).totalTokens).toBeLessThan(1_000)
  })

  it('fails loud with guidance when maxDropTurns is zero and the floor deadlocks', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    previousRoute(ctx, false)
    void new BasicCompactionEngine(ctx, { ...DEADLOCK_CONFIG, maxDropTurns: 0 })
    const session = await conversation(fixtureCtx, 4)
    const previous = session.requestHeader()
    const nodes = [...session.surface.nodes]

    const switching = request(ctx, session, SMALL, SMALL)
    await expect(switching).rejects.toMatchObject({ code: 'MODEL_SWITCH_COMPACTION_FAILED' })
    await expect(switching).rejects.toThrow('select a model with a larger context window or start a new session')

    expect(session.requestHeader()).toEqual(previous)
    expect(trimMarkers(session)).toHaveLength(0)
    // The retained recent turns survive verbatim.
    expect(session.surface.nodes).toContain(nodes[nodes.length - 1]!)
    expect(session.surface.nodes).toContain(nodes[nodes.length - 2]!)
  })

  it('stops dropping at maxDropTurns and fails loud preserving the previous model', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    previousRoute(ctx, true)
    void new BasicCompactionEngine(ctx, { ...DEADLOCK_CONFIG, maxDropTurns: 1 })
    const session = await conversation(fixtureCtx, 8)
    const previous = session.requestHeader()

    const switching = request(ctx, session, SMALL, SMALL)
    await expect(switching).rejects.toMatchObject({ code: 'MODEL_SWITCH_COMPACTION_FAILED' })
    await expect(switching).rejects.toThrow('The trim ladder preserves the system prompt')

    expect(session.requestHeader()).toEqual(previous)
    const markers = trimMarkers(session)
    expect(markers).toHaveLength(1)
    expect(markers[0]!.droppedTurns).toBe(1)
  })

  it('never drops below the minRetainTurns floor and fails loud on an indivisible tail', async () => {
    const ctx = createContext()
    smallWindow(ctx, 500)
    previousRoute(ctx, false)
    void new BasicCompactionEngine(ctx, { headroomTokens: 0, maxTokens: 32, thresholdRatio: 0.9, retainTokens: 0 })
    // One oversized turn: the summary cannot shrink below the threshold and no
    // turn is droppable inside the two-turn floor — refuse, never clear.
    const session = await conversation(fixtureCtx, 1, 'large '.repeat(400))
    const tail = session.surface.nodes[session.surface.nodes.length - 1]!

    const switching = request(ctx, session, SMALL, SMALL)
    await expect(switching).rejects.toMatchObject({ code: 'MODEL_SWITCH_COMPACTION_FAILED' })
    await expect(switching).rejects.toThrow('The trim ladder preserves the system prompt')

    expect(session.surface.nodes).toContain(tail)
    expect(trimMarkers(session)).toHaveLength(0)
  })

  it('protects the inherited fork seed from drops', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    previousRoute(ctx, true)
    void new BasicCompactionEngine(ctx, { ...DEADLOCK_CONFIG, minRetainTurns: 1 })
    const parent = await conversation(fixtureCtx, 2, 'seed history '.repeat(40))
    const parentEvents = parent.snapshotEvents()
    const boundary = parentEvents.at(-1)!.seq
    const seed = buildForkSeed(parentEvents, boundary)
    const child = await createUnpublishedSession(fixtureCtx, {
      id: brandString<SessionId>('trim-forked'),
      seed,
      inheritedEventCount: SessionLogOffset(boundary + 1),
      meta: { isSeeded: true },
    })
    const seedNodes = [...child.surface.nodes]
    for (let turn = 4; turn <= 7; turn += 1) {
      child.append('turn/start', { turn })
      child.append('user/message', createUserMessage({
        content: [{ type: 'text', text: `${'live history '.repeat(40)} user ${turn}` }],
        source: { kind: 'user' },
      }), { surfaceOp: 'append' })
      child.append('step/start', { turn, step: 1 })
      child.append('assistant/message', {
        stream: [],
        turn,
        step: 1,
        message: createMessage({
          role: 'assistant',
          content: [{ type: 'text', text: `live answer ${turn}` }],
          source: { kind: 'model', provider: MODEL, model: MODEL },
        }),
      }, { surfaceOp: 'append' })
      child.append('step/end', { turn, step: 1 })
      child.append('turn/end', { turn, reason: { kind: 'completed' } })
    }
    child.append('turn/start', { turn: 8 })

    await request(ctx, child, SMALL, SMALL)

    // Every inherited seed node survives; live turns were dropped instead.
    for (const seq of seedNodes) expect(child.surface.nodes).toContain(seq)
    expect(trimMarkers(child).length).toBeGreaterThanOrEqual(1)
    expect(ctx.tokenMeter.measure(child, { config: { provider: SMALL, model: SMALL } }).totalTokens).toBeLessThan(900)
  })

  it('drops whole tool-call/result pairs and keeps the surface balanced', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    previousRoute(ctx, true)
    void new BasicCompactionEngine(ctx, { headroomTokens: 0, maxTokens: 32, thresholdRatio: 0.9, retainTokens: 0, minRetainTurns: 1 })
    const session = await toolConversation(fixtureCtx, 3)

    await request(ctx, session, SMALL, SMALL)

    const nodes = session.surface.nodes
    for (let index = 0; index < nodes.length; index += 1) {
      expect(toolPairingBalancedBefore(session, nodes[index]!)).toBe(true)
      expect(toolPairingBalancedAfter(session, nodes[index]!)).toBe(true)
    }
    // No orphan tool result survives without its assistant tool-call.
    const events = session.snapshotEvents()
    const surfaceSeqs = new Set(nodes)
    for (const seq of surfaceSeqs) {
      const event = events.find(candidate => candidate.seq === seq)!
      if (event.type === 'tool/result') {
        const callId = event.data.message.source.callId
        const assistant = events.find(candidate => candidate.type === 'assistant/message'
          && candidate.data.message.content.some(block => block.type === 'tool-call' && block.id === callId))
        expect(assistant).toBeDefined()
        expect(surfaceSeqs.has(assistant!.seq)).toBe(true)
      }
    }
    const markers = trimMarkers(session)
    expect(markers.map(marker => marker.droppedTurns)).toEqual([1, 1, 1])
    expect(markers.at(-1)!.summary).toContain('dropped 3 turns')
  })

  it('keeps the pre-ladder behavior verbatim when autoTrimOnOverflow is off', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    const adapter = previousRoute(ctx, false)
    void new BasicCompactionEngine(ctx, { ...DEADLOCK_CONFIG, autoTrimOnOverflow: false })
    const session = await conversation(fixtureCtx, 4)
    const previous = session.requestHeader()
    const nodes = [...session.surface.nodes]
    const events = session.snapshotEvents()

    const switching = request(ctx, session, SMALL, SMALL)
    await expect(switching).rejects.toMatchObject({ code: 'MODEL_SWITCH_COMPACTION_FAILED' })
    await expect(switching).rejects.toThrow('retainTokens (900) must be less than threshold tokens 900')

    expect(session.requestHeader()).toEqual(previous)
    expect(session.surface.nodes).toEqual(nodes)
    expect(session.snapshotEvents()).toEqual(events)
    expect(adapter.calls).toBe(0)
  })

  it('omits the notice presentation when trimNotice is off but keeps the durable marker', async () => {
    const ctx = createContext()
    smallWindow(ctx)
    previousRoute(ctx, false)
    void new BasicCompactionEngine(ctx, { ...DEADLOCK_CONFIG, trimNotice: false })
    const session = await conversation(fixtureCtx, 4)

    await request(ctx, session, SMALL, SMALL)

    const markers = trimMarkers(session)
    expect(markers).toHaveLength(1)
    expect(markers[0]!.summary).toBeUndefined()
    expect(markers[0]!.text).toContain('dropped to fit')
    expect(markers[0]!.droppedTurns).toBe(1)
  })

  it('deep-shadows old tool results while the retained tail keeps its truncated form', async () => {
    const ctx = createContext()
    smallWindow(ctx, 2_000)
    previousRoute(ctx, true)
    void new ToolResultPruner(ctx, { thresholdChars: 100, headChars: 20, tailChars: 10 })
    void new BasicCompactionEngine(ctx, { headroomTokens: 0, maxTokens: 32, thresholdRatio: 0.9, retainTokens: 0, minRetainTurns: 2 })
    const session = await toolConversation(fixtureCtx, 3)

    await request(ctx, session, SMALL, SMALL)

    const texts = session.snapshotEvents()
      .filter(event => event.type === 'tool/result')
      .map(event => event.data.message.content.map(block => block.type === 'text' ? block.text : '').join(''))
    // Old results are fully shadowed; the newest retained result keeps head+tail truncation.
    expect(texts.some(text => text === SHADOW_MARKER)).toBe(true)
    expect(texts.some(text => text.includes('tool result middle pruned'))).toBe(true)
    expect(ctx.tokenMeter.measure(session, { config: { provider: SMALL, model: SMALL } }).totalTokens).toBeLessThan(1_800)
  })
})

describe('summarizer route fallback chain', () => {
  let fixtureCtx!: Context
  beforeEach(async () => {
    fixtureCtx = new Context()
    await fixtureCtx.plugin(MemorySessionDataService)
    // The upstream session-state-map change reads requestHeader() from the session
    // state graph; SessionStore registers requestHeaderStateDefinition, matching the
    // production profile mount so the fixture's sessions fold their committed header.
    await fixtureCtx.plugin(SessionStore)
  })
  afterEach(async () => {
    await fixtureCtx.fiber.dispose()
  })

  /** Switch harness whose previous route fails or succeeds on script. */
  function harness(config: BasicCompactionConfig, previousFails: boolean) {
    const ctx = createContext()
    const previous = new ScriptedAdapter([{ type: 'text', text: 'checkpoint' }], previousFails ? AUTH_FAILURE : { kind: 'stop' })
    const target = new ScriptedAdapter([{ type: 'text', text: 'checkpoint' }], { kind: 'stop' }, 1_000)
    const explicit = new ScriptedAdapter([{ type: 'text', text: 'checkpoint' }])
    ctx.llm.registerAdapter([MODEL], previous)
    ctx.llm.registerAdapter([SMALL], target)
    ctx.llm.registerAdapter(['summary'], explicit)
    void new BasicCompactionEngine(ctx, { headroomTokens: 0, maxTokens: 32, thresholdRatio: 0.5, retainTokens: 0, ...config })
    return { ctx, previous, target, explicit }
  }

  /** Agent whose captured next-step selection is the small target route. */
  function selectingAgent(session: SessionInterface): Agent {
    return {
      session,
      options: { provider: MODEL, model: MODEL },
      model: { current: () => ({ provider: SMALL, model: SMALL }) },
    } as unknown as Agent
  }

  it('keeps the previous route when it still answers', async () => {
    const { ctx, previous, target, explicit } = harness({}, false)
    const session = await conversation(fixtureCtx, 2)
    await requestAs(ctx, selectingAgent(session), SMALL, SMALL)
    expect(previous.calls).toBe(1)
    expect(target.calls).toBe(0)
    expect(explicit.calls).toBe(0)
  })

  it('falls back to the selected target with the shrunk prefix when it fits its window', async () => {
    const { ctx, previous, target, explicit } = harness({}, true)
    const session = await conversation(fixtureCtx, 2)
    await requestAs(ctx, selectingAgent(session), SMALL, SMALL)
    expect(previous.calls).toBe(1)
    expect(target.calls).toBe(1)
    expect(target.lastOptions).toMatchObject({ provider: SMALL, model: SMALL, purpose: 'compaction' })
    expect(explicit.calls).toBe(0)
  })

  it('skips a target whose window cannot host the region and uses the configured summarizer', async () => {
    const { ctx, previous, target, explicit } = harness({
      summarizationProvider: 'summary',
      summarizationModel: 'summary',
      modelPolicies: [{
        provider: MODEL,
        model: MODEL,
        summarizationProvider: 'broken',
        summarizationModel: 'broken',
      }],
    }, true)
    const broken = new ScriptedAdapter([{ type: 'text', text: 'unused' }], AUTH_FAILURE)
    ctx.llm.registerAdapter(['broken'], broken)
    // Four large turns: the selected region exceeds the small target window.
    const session = await conversation(fixtureCtx, 4)
    await requestAs(ctx, selectingAgent(session), SMALL, SMALL)
    // The per-model override is the primary; the chain reaches the top-level explicit target.
    expect(broken.calls).toBe(1)
    expect(previous.calls).toBe(0)
    expect(target.calls).toBe(0)
    expect(explicit.calls).toBe(1)
    expect(explicit.lastOptions).toMatchObject({ provider: 'summary', model: 'summary' })
  })

  it('fails loud with the original failure when no fallback applies and drops are disabled', async () => {
    const { ctx, target, explicit } = harness({ maxDropTurns: 0 }, true)
    const session = await conversation(fixtureCtx, 4)
    const switching = requestAs(ctx, selectingAgent(session), SMALL, SMALL)
    await expect(switching).rejects.toMatchObject({ code: 'MODEL_SWITCH_COMPACTION_FAILED' })
    await expect(switching).rejects.toThrow('previous route unavailable')
    expect(target.calls).toBe(0)
    expect(explicit.calls).toBe(0)
  })
})

describe('default-model change hook', () => {
  let fixtureCtx!: Context
  beforeEach(async () => {
    fixtureCtx = new Context()
    await fixtureCtx.plugin(MemorySessionDataService)
    // The upstream session-state-map change reads requestHeader() from the session
    // state graph; SessionStore registers requestHeaderStateDefinition, matching the
    // production profile mount so the fixture's sessions fold their committed header.
    await fixtureCtx.plugin(SessionStore)
  })
  afterEach(async () => {
    await fixtureCtx.fiber.dispose()
  })

  /** Idle fake agent following the default, with a captured maintenance promise. */
  function hookHarness(config: BasicCompactionConfig = DEADLOCK_CONFIG) {
    const ctx = createContext()
    smallWindow(ctx)
    previousRoute(ctx, false)
    void new BasicCompactionEngine(ctx, config)
    vi.spyOn(ctx.sessions, 'flush').mockResolvedValue(false)
    let selection = { provider: SMALL, model: SMALL }
    ctx.provide('agentDefaultModel', { currentSelection: () => selection } as never)
    const maintenance: Array<Promise<unknown>> = []
    const makeAgent = (session: SessionInterface, status: 'idle' | 'running', route = selection): Agent => ({
      session,
      status,
      options: {},
      model: { current: () => route },
      runMaintenance<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> {
        const promise = task(SIGNAL)
        maintenance.push(promise)
        return promise
      },
    } as unknown as Agent)
    return { ctx, maintenance, makeAgent }
  }

  it('pre-trims an idle session following the changed default without waiting for a request', async () => {
    const { ctx, maintenance, makeAgent } = hookHarness()
    const session = await conversation(fixtureCtx, 4)
    session.append('turn/end', { turn: 5, reason: { kind: 'completed' } })
    ctx.provide('agents', { list: () => [makeAgent(session, 'idle')] } as never)

    ctx.emit('settings/document-updated', brandString<SettingsNamespace>('default-model'), 1)
    await vi.waitFor(() => { expect(maintenance).toHaveLength(1) })
    await maintenance[0]

    expect(trimMarkers(session).length).toBeGreaterThanOrEqual(1)
    expect(ctx.tokenMeter.measure(session, { config: { provider: SMALL, model: SMALL } }).totalTokens).toBeLessThan(900)
  })

  it('summarizes in the background and drops only what the summary cannot fit', async () => {
    const { ctx, maintenance, makeAgent } = hookHarness({ ...DEADLOCK_CONFIG, thresholdRatio: 0.8 })
    const session = await conversation(fixtureCtx, 12, 'fixture '.repeat(20))
    session.append('turn/end', { turn: 13, reason: { kind: 'completed' } })
    ctx.provide('agents', { list: () => [makeAgent(session, 'idle')] } as never)

    ctx.emit('settings/document-updated', brandString<SettingsNamespace>('default-model'), 1)
    await vi.waitFor(() => { expect(maintenance).toHaveLength(1) })
    await maintenance[0]

    expect(session.snapshotEvents().some(event => event.type === 'compaction/summary')).toBe(true)
    expect(trimMarkers(session).length).toBeGreaterThanOrEqual(1)
    expect(ctx.tokenMeter.measure(session, { config: { provider: SMALL, model: SMALL } }).totalTokens).toBeLessThan(800)
  })

  it('skips running agents, recorded selections, and a disabled ladder', async () => {
    const { ctx, maintenance, makeAgent } = hookHarness()
    const running = await conversation(fixtureCtx, 4)
    const recorded = await conversation(fixtureCtx, 4)
    running.append('turn/end', { turn: 5, reason: { kind: 'completed' } })
    recorded.append('turn/end', { turn: 5, reason: { kind: 'completed' } })
    ctx.provide('agents', {
      list: () => [
        makeAgent(running, 'running'),
        makeAgent(recorded, 'idle', { provider: 'other', model: 'other' }),
      ],
    } as never)
    ctx.emit('settings/document-updated', brandString<SettingsNamespace>('default-model'), 1)
    await Promise.resolve()
    expect(maintenance).toHaveLength(0)

    const off = hookHarness({ ...DEADLOCK_CONFIG, autoTrimOnOverflow: false })
    const idle = await conversation(fixtureCtx, 4)
    idle.append('turn/end', { turn: 5, reason: { kind: 'completed' } })
    off.ctx.provide('agents', { list: () => [off.makeAgent(idle, 'idle')] } as never)
    off.ctx.emit('settings/document-updated', brandString<SettingsNamespace>('default-model'), 1)
    await Promise.resolve()
    expect(off.maintenance).toHaveLength(0)
    expect(trimMarkers(idle)).toHaveLength(0)
  })
})
