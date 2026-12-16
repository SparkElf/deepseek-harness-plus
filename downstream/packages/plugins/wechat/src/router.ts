/**
 * Group→session routing: one persistent DSH session per whitelisted group.
 * Inbound admission happens in the poll loop; this router owns dedup, session
 * resolve/create, the official auto-resume delivery shape (resolveAgent →
 * followup → flush), reply capture from the session event feed, and the
 * rate-limited outbound send. All host services enter as structural faces so
 * the whole loop runs against mocks.
 * @module @sparkelf/dsh-wechat/router
 */
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { RateLimiter, type QuoteInfo, type SendResult } from './protocol.ts'
import type { GroupRecord, StoredMessage } from './storage.ts'
import type { AuditEntry } from './audit.ts'

/** The live-agent facts delivery needs (structural, proactive precedent). */
export interface RouterAgentRef {
  readonly status?: string
  followup(message: unknown): void
  readonly session?: unknown
}

/** The session-controller/agents/sessions seam. */
export interface RouterSessionFace {
  withoutInitiator<T>(operation: () => T): T
  resolveAgent(sessionId: string): Promise<{ agent?: RouterAgentRef; error?: unknown }>
  create(request: { sessionId?: string; cwd?: string; agentId?: string; agentPreset?: string }): Promise<{ sessionId: string }>
  flush(session: unknown): Promise<boolean>
}

/** The store face the router reads and writes. */
export interface RouterStoreFace {
  getGroup(roomId: string): GroupRecord | undefined
  putGroup(record: GroupRecord): Promise<void>
  seenId(msgId: string): boolean
  markSeen(msgId: string): Promise<void>
  putMessage(message: StoredMessage): Promise<void>
}

/** One session event as the feed delivers it (structural). */
export interface SessionEventLike {
  type?: unknown
  data?: unknown
}

/** The session fields the feed listener reads. */
export interface SessionLike {
  id?: unknown
}

/** The host session-event feed seam. */
export interface ReplyFeedFace {
  onSessionEvent(listener: (session: SessionLike, event: SessionEventLike) => void): () => void
}

/** Router configuration read live per delivery. */
export interface RouterConfig {
  replyTimeoutMs: number
  atSender: boolean
  sessionCwd: string
  sessionAgentId: string
  sessionPreset: string
  sendMinIntervalMs: number
  sendJitterMs: number
}

/** Router construction inputs. */
export interface RouterOptions {
  sessions: RouterSessionFace
  store: RouterStoreFace
  feed: ReplyFeedFace
  send: (request: { roomId: string; text: string; atWxids?: string[] }) => Promise<SendResult>
  /** Operation audit sink; called only when the plugin config enables auditing. */
  audit?: (entry: AuditEntry) => void
  config: () => RouterConfig
  /** Shared send rate limiter; the plugin's manual sends reserve on the same one. */
  limiter?: RateLimiter
  logger?: { warn(...args: unknown[]): void }
  now?: () => number
  random?: () => number
  sleep?: (ms: number) => Promise<void>
}

/** The outcome of one routed event. */
export type RouteOutcome = 'delivered' | 'ignored' | 'failed'

/** The effective agent id a room binds to: room override, config agent id, or legacy preset fallback. */
export function resolveRoomAgentId(
  group: Pick<GroupRecord, 'agentId' | 'preset'>,
  config: { sessionAgentId: string; sessionPreset: string },
): string {
  if (group.agentId !== '') return group.agentId
  if (config.sessionAgentId !== '') return config.sessionAgentId
  if (group.preset !== '') return group.preset
  return config.sessionPreset
}

/** One event-shaped message the router accepts from the poll loop. */
export interface RoutedEvent {
  id: string
  ts: number
  roomId: string
  senderWxid: string
  senderName: string
  text: string
  type: string
  quote?: QuoteInfo
}

interface ReplyWatcher {
  readonly deliveryId: string
  claimed: boolean
  turn: number | undefined
  text: string
  settle: (result: { ok: boolean; text: string }) => void
  timer: ReturnType<typeof setTimeout>
}

/** Extract the assistant text blocks of one committed message event. */
function assistantText(data: Record<string, unknown> | undefined): string {
  const message = data?.message as { content?: Array<{ type?: unknown; text?: unknown }> } | undefined
  return (message?.content ?? [])
    .filter(block => block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text as string)
    .join('\n')
}

/** One persistent session per group; events of one room serialize in arrival order. */
export class BridgeRouter {
  private readonly watchers = new Map<string, ReplyWatcher[]>()
  private readonly roomChains = new Map<string, Promise<void>>()
  private readonly offFeed: () => void
  private readonly limiter: RateLimiter
  private readonly sleep: (ms: number) => Promise<void>
  private disposed = false

  constructor(private readonly options: RouterOptions) {
    const config = options.config()
    this.limiter = options.limiter ?? new RateLimiter(config.sendMinIntervalMs, config.sendJitterMs, options.now, options.random)
    this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
    this.offFeed = options.feed.onSessionEvent((session, event) => { this.onSessionEvent(session, event) })
  }

  /** Route one admitted event; same-room events serialize on a promise chain. */
  handleEvent(event: RoutedEvent): Promise<RouteOutcome> {
    const previous = this.roomChains.get(event.roomId) ?? Promise.resolve()
    const next = previous.then(() => this.processEvent(event)).catch((): RouteOutcome => 'failed')
    this.roomChains.set(event.roomId, next.then(() => undefined))
    return next
  }

  private async processEvent(event: RoutedEvent): Promise<RouteOutcome> {
    if (this.disposed) return 'ignored'
    const store = this.options.store
    if (store.seenId(event.id)) return 'ignored'
    await store.markSeen(event.id)
    const group = store.getGroup(event.roomId)
    if (group === undefined || !group.enabled) return 'ignored'
    await store.putMessage({
      key: `${event.roomId}:${event.id}`,
      roomId: event.roomId,
      msgId: event.id,
      ts: event.ts,
      senderWxid: event.senderWxid,
      senderName: event.senderName,
      text: event.text,
      direction: 'in',
      type: event.type,
    })
    const config = this.options.config()
    const agentId = resolveRoomAgentId(group, config)
    const agentFields = agentId === '' ? {} : { agentId }
    // Revoke notices are cached for observability only; they never start a turn.
    if (event.type === 'revoke') {
      this.options.audit?.({ action: 'revoke', roomId: event.roomId, ...agentFields, text: event.text, ok: true, msgId: event.id })
      return 'ignored'
    }
    this.options.audit?.({ action: 'inbound', roomId: event.roomId, ...agentFields, text: event.text, ok: true, msgId: event.id })
    try {
      const sessionId = await this.ensureSession(group)
      const reply = await this.deliverAndAwaitReply(sessionId, group, event)
      if (!reply.ok || reply.text.trim() === '') return 'failed'
      const wait = this.limiter.reserve()
      if (wait > 0) await this.sleep(wait)
      if (this.disposed) return 'ignored'
      const atWxids = config.atSender ? [event.senderWxid] : []
      const request = {
        roomId: event.roomId,
        text: reply.text,
        ...atWxids.length === 0 ? {} : { atWxids },
      }
      let result: SendResult
      try {
        result = await this.options.send(request)
      } catch (error) {
        this.options.audit?.({
          action: 'send', roomId: event.roomId, ...agentFields, text: reply.text,
          ...atWxids.length === 0 ? {} : { atWxids },
          ok: false, error: error instanceof Error ? error.message : String(error),
        })
        throw error
      }
      this.options.audit?.({
        action: 'send', roomId: event.roomId, ...agentFields, text: reply.text,
        ...atWxids.length === 0 ? {} : { atWxids },
        ok: result.ok,
        ...result.msgId === undefined ? {} : { msgId: result.msgId },
        ...result.ok ? {} : { error: result.error ?? 'send failed' },
      })
      if (!result.ok) {
        this.options.logger?.warn('wechat-bridge: send failed', result.error)
        return 'failed'
      }
      await store.putMessage({
        key: `${event.roomId}:out:${result.msgId ?? `${String(event.id)}-${String(Date.now())}`}`,
        roomId: event.roomId,
        msgId: result.msgId ?? '',
        ts: Math.floor(Date.now() / 1000),
        senderWxid: '',
        senderName: 'bot',
        text: reply.text,
        direction: 'out',
        type: 'text',
      })
      return 'delivered'
    } catch (error) {
      this.options.logger?.warn('wechat-bridge: routing failed', error)
      return 'failed'
    }
  }

  /** Resolve the bound session, creating (and rebinding) one when missing. */
  private async ensureSession(group: GroupRecord): Promise<string> {
    const config = this.options.config()
    if (group.sessionId !== '') {
      const resolved = await this.options.sessions.resolveAgent(group.sessionId)
      if (resolved.agent !== undefined) return group.sessionId
    }
    const request: { cwd?: string; agentId?: string; agentPreset?: string } = {}
    if (group.cwd !== '' || config.sessionCwd !== '') request.cwd = group.cwd !== '' ? group.cwd : config.sessionCwd
    const agentId = group.agentId !== '' ? group.agentId : config.sessionAgentId
    if (agentId !== '') {
      // A bot preset id equals its bot id; bind the session to both fields.
      request.agentId = agentId
      request.agentPreset = agentId
    } else if (group.preset !== '' || config.sessionPreset !== '') {
      // Legacy per-group/config preset path for rows written before agentId.
      request.agentPreset = group.preset !== '' ? group.preset : config.sessionPreset
    }
    const created = await this.options.sessions.create(request)
    await this.options.store.putGroup({ ...group, sessionId: created.sessionId })
    return created.sessionId
  }

  /** Deliver through the official auto-resume shape and await the turn's reply. */
  private async deliverAndAwaitReply(
    sessionId: string,
    group: GroupRecord,
    event: RoutedEvent,
  ): Promise<{ ok: boolean; text: string }> {
    const resolved = await this.options.sessions.resolveAgent(sessionId)
    const agent = resolved.agent
    if (agent === undefined) throw new Error(`wechat-bridge: session ${sessionId} did not resolve`)
    const config = this.options.config()
    const reply = new Promise<{ ok: boolean; text: string }>((resolve) => {
      const watcher: ReplyWatcher = {
        deliveryId: event.id,
        claimed: false,
        turn: undefined,
        text: '',
        settle: resolve,
        timer: setTimeout(() => {
          this.removeWatcher(sessionId, watcher)
          resolve({ ok: false, text: '' })
        }, config.replyTimeoutMs),
      }
      const queue = this.watchers.get(sessionId) ?? []
      queue.push(watcher)
      this.watchers.set(sessionId, queue)
    })
    const groupName = group.name === '' ? event.senderName : group.name
    const quoteTitle = event.quote?.title ?? ''
    const quoteRef = event.quote?.ref ?? ''
    const quoteText = quoteTitle !== '' ? quoteTitle : quoteRef
    const quoted = quoteText === '' ? '' : `\n[引用] ${quoteText}`
    await this.options.sessions.withoutInitiator(async () => {
      agent.followup(createUserMessage({
        content: [{ type: 'text', text: `[微信群 ${groupName}] ${event.senderName}: ${event.text}${quoted}` }],
        source: {
          kind: 'webhook',
          form: 'notice',
          provider: 'wechat',
          source: event.roomId,
          deliveryId: event.id,
          ruleId: 'wechat-bridge',
          summary: '微信群 @机器人消息',
        } as never,
      }))
      try {
        await this.options.sessions.flush(agent.session)
      } catch (error) {
        // The queued message already started its turn; a failed flush is not a failed delivery.
        this.options.logger?.warn('wechat-bridge: session flush failed', error)
      }
    })
    return reply
  }

  private removeWatcher(sessionId: string, watcher: ReplyWatcher): void {
    clearTimeout(watcher.timer)
    const queue = this.watchers.get(sessionId)
    if (queue === undefined) return
    const index = queue.indexOf(watcher)
    if (index >= 0) queue.splice(index, 1)
    if (queue.length === 0) this.watchers.delete(sessionId)
  }

  private settle(watcher: ReplyWatcher, sessionId: string, ok: boolean): void {
    this.removeWatcher(sessionId, watcher)
    watcher.settle({ ok, text: watcher.text })
  }

  /** Bind turns FIFO: the inbox is sequential, so the oldest claimed watcher owns the next turn. */
  private onSessionEvent(session: SessionLike, event: SessionEventLike): void {
    const sessionId = typeof session.id === 'string' ? session.id : undefined
    if (sessionId === undefined) return
    const queue = this.watchers.get(sessionId)
    if (queue === undefined || queue.length === 0) return
    const data = event.data as Record<string, unknown> | undefined
    switch (event.type) {
      case 'user/message': {
        const source = data?.source as { deliveryId?: unknown } | undefined
        for (const watcher of queue) {
          if (source?.deliveryId === watcher.deliveryId) watcher.claimed = true
        }
        return
      }
      case 'turn/start': {
        const turn = data?.turn
        if (typeof turn !== 'number') return
        const next = queue.find(watcher => watcher.claimed && watcher.turn === undefined)
        if (next !== undefined) next.turn = turn
        return
      }
      case 'assistant/message': {
        const turn = data?.turn
        const watcher = queue.find(candidate => candidate.turn !== undefined && candidate.turn === turn)
        if (watcher === undefined) return
        const text = assistantText(data)
        if (text !== '') watcher.text = text
        return
      }
      case 'turn/end': {
        const turn = data?.turn
        const watcher = queue.find(candidate => candidate.turn !== undefined && candidate.turn === turn)
        if (watcher === undefined) return
        const reason = (data?.reason as { kind?: unknown } | undefined)?.kind
        this.settle(watcher, sessionId, reason !== 'interrupted')
        return
      }
      default:
        return
    }
  }

  /** Stop routing: settle every pending watcher as cancelled and leave the feed. */
  dispose(): void {
    this.disposed = true
    this.offFeed()
    for (const [sessionId, queue] of [...this.watchers]) {
      for (const watcher of [...queue]) this.settle(watcher, sessionId, false)
    }
    this.roomChains.clear()
  }
}
