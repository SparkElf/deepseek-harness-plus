/**
 * Delivery: the official auto-resume shape, reused verbatim.
 *
 * `agents.withoutInitiator` → `sessionController.resolveAgent(target)` →
 * superseded check → `agent.followup(createUserMessage({content, source}))` →
 * `sessions.flush`. No private channel, no second queue: DSH's own inbox is
 * the queue, and a busy recipient runs the message after its current turn.
 *
 * Source kinds mirror the packages that own them (structural shapes, cast at
 * the createUserMessage boundary like task-bus does, so this package needs no
 * dependency on subagent/schedule/webhook):
 * - heartbeat → super-assistant user session: `agent-message` (relay + sender);
 * - schedule/event → heartbeat wake: `schedule` / `webhook`.
 *
 * @module @sparkelf/dsh-proactive-agent/delivery
 */
import { createUserMessage } from '@deepseek-ai/dsh-llm'

/** The live-agent facts delivery needs. Structural on purpose. */
export interface DeliveryAgentRef {
  readonly status?: string
  followup(message: unknown): void
  readonly session?: unknown
}

/** Host services behind the delivery seam. */
export interface DeliveryFace {
  withoutInitiator<T>(operation: () => T): T
  resolveAgent(sessionId: string): Promise<{ agent?: DeliveryAgentRef; error?: unknown }>
  flush(session: unknown): Promise<boolean>
  logger?: { warn?(...args: unknown[]): void }
}

/** The three delivery directions this plugin uses. */
export type DeliveryKind = 'agent-message' | 'schedule' | 'webhook'

/** Webhook attribution fields required by the webhook source shape. */
export interface WebhookAttribution {
  provider: string
  source: string
  deliveryId: string
  ruleId: string
  summary: string
}

/** One delivery request. */
export interface DeliveryRequest {
  sessionId: string
  text: string
  kind: DeliveryKind
  /** Required for agent-message: the heartbeat session that authored the text. */
  senderSessionId?: string
  /** Required for webhook. */
  webhook?: WebhookAttribution
  /** One-line account for schedule/webhook notice forms. */
  summary?: string
  /** Extra skip predicate (e.g. the plugin is stopping). */
  superseded?: () => boolean
}

/** Delivery outcome; `unsaved` still started the turn (auto-resume semantics). */
export type DeliveryOutcome = 'delivered' | 'unsaved' | 'superseded' | 'not-found' | 'error'

/** Result of one delivery attempt. */
export interface DeliveryResult {
  outcome: DeliveryOutcome
  error?: unknown
}

/** Build the durable source attribution for one kind. */
export function buildSource(request: DeliveryRequest): Record<string, unknown> {
  switch (request.kind) {
    case 'agent-message':
      if (request.senderSessionId === undefined || request.senderSessionId === '') {
        throw new Error('proactive-delivery: agent-message requires senderSessionId')
      }
      return { kind: 'agent-message', form: 'relay', senderSessionId: request.senderSessionId }
    case 'schedule':
      return request.summary === undefined
        ? { kind: 'schedule' }
        : { kind: 'schedule', form: 'notice', summary: request.summary }
    case 'webhook': {
      const attribution = request.webhook
      if (attribution === undefined) throw new Error('proactive-delivery: webhook requires attribution')
      return {
        kind: 'webhook',
        form: 'notice',
        provider: attribution.provider,
        source: attribution.source,
        deliveryId: attribution.deliveryId,
        ruleId: attribution.ruleId,
        summary: attribution.summary,
      }
    }
  }
}

/**
 * Deliver one text message through the auto-resume shape.
 *
 * Wake kinds (schedule/webhook) skip a running target: the heartbeat is already
 * awake, and a second wake would only duplicate work. `agent-message` queues
 * behind a running turn instead — the recipient's inbox is the queue.
 */
export async function deliverProactiveMessage(face: DeliveryFace, request: DeliveryRequest): Promise<DeliveryResult> {
  const source = buildSource(request)
  const skipWhenRunning = request.kind !== 'agent-message'
  return face.withoutInitiator(async () => {
    const resolved = await face.resolveAgent(request.sessionId)
    if (resolved.error !== undefined || resolved.agent === undefined) {
      const code = typeof resolved.error === 'object' && resolved.error !== null && 'code' in resolved.error
        ? (resolved.error as { code?: unknown }).code
        : undefined
      return { outcome: code === 'session/not-found' ? 'not-found' : 'error', error: resolved.error }
    }
    const agent = resolved.agent
    const superseded = (): boolean =>
      request.superseded?.() === true || (skipWhenRunning && agent.status === 'running')
    if (superseded()) return { outcome: 'superseded' }
    // The cast mirrors task-bus: the kind shapes are owned by the
    // subagent/schedule/webhook packages; this package stays independent of them.
    agent.followup(createUserMessage({
      content: [{ type: 'text', text: request.text }],
      source: source as never,
    }))
    try {
      const saved = await face.flush(agent.session)
      return { outcome: saved ? 'delivered' : 'unsaved' }
    } catch (error) {
      // The queued message already started its turn; a failed flush is not a failed delivery.
      face.logger?.warn?.(`proactive-delivery: flushing session "${request.sessionId}" failed`, error)
      return { outcome: 'unsaved', error }
    }
  })
}