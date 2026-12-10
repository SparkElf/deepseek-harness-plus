/**
 * Return-briefing aggregation and the unified delivery payload.
 *
 * Trigger (final plan §2.5): the first user turn after a silence gap ≥6h, or a
 * heartbeat delivery while the user is online (last_active <5min). Aggregate
 * active proposals (empty feedback) + due commitments + patrol alerts into one
 * L2 page (high urgency goes L3 separately); at most one page per day, with
 * same-day increments merged into the existing page.
 *
 * Payload (§6.1): {delivery_id, intent_type, urgency, user_load, payload{title,
 * why_now, body_markdown, source_refs, actions[]}} with five intent types and
 * a fixed genui component mapping. Urgency routes: silent → store quietly,
 * low/medium → briefing, high → immediate approval card (quiet hours downgrade
 * everything except P0).
 *
 * @module @sparkelf/dsh-proactive-agent/briefing
 */
import type { Proposal } from './directory.ts'

/** Silence gap that makes the next user turn a "return". */
export const SILENCE_GAP_MS = 6 * 60 * 60 * 1000
/** A user active within this window counts as online. */
export const ONLINE_WINDOW_MS = 5 * 60 * 1000

/** The five intent types. */
export const INTENT_TYPES = ['insight', 'prework', 'digest', 'alert', 'approval'] as const
export type IntentType = typeof INTENT_TYPES[number]

/** Urgency levels of the unified payload. */
export type Urgency = 'silent' | 'low' | 'medium' | 'high'

/** Derived user load (dimension 5): injected into the payload, never stored. */
export type UserLoad = 'idle' | 'normal' | 'busy'

/** One due commitment fed into the briefing (from the guardian-owned ledger). */
export interface DueCommitment {
  id: string
  title: string
  due_at: string
  overdue: boolean
  thread_ref?: string
}

/** One patrol alert fed into the briefing. */
export interface PatrolAlert {
  id: string
  title: string
  severity: 'warning' | 'critical'
}

/** The unified semantic payload (§6.1). */
export interface DeliveryPayload {
  delivery_id: string
  intent_type: IntentType
  urgency: Urgency
  user_load: UserLoad
  payload: {
    title: string
    why_now: string
    body_markdown: string
    source_refs: string[]
    actions: string[]
  }
}

/** Trigger decision for the return briefing. */
export type BriefingTrigger = 'brief' | 'merge' | 'skip'

/** Inputs for {@link shouldReturnBriefing}. */
export interface BriefingTriggerInput {
  now: Date
  /** Last user activity timestamp (any user-facing session), ISO. */
  lastUserActivityAt: string | undefined
  /** Whether this event is the first user turn of a session after the gap. */
  firstUserTurn: boolean
  /** Whether the user is online right now (last_active <5min). */
  userOnline: boolean
  /** Date (YYYY-MM-DD) of the last delivered briefing page, if any. */
  lastBriefDate: string | undefined
}

/**
 * Decide whether to brief. One page per day: the first trigger of a day builds
 * a page; later triggers the same day merge increments into it; a day with no
 * trigger candidate skips.
 */
export function shouldReturnBriefing(input: BriefingTriggerInput): BriefingTrigger {
  const today = input.now.toISOString().slice(0, 10)
  // No activity baseline (e.g. right after a Host restart) cannot prove a
  // silence gap; the trigger stays silent rather than guessing one.
  const gap = input.lastUserActivityAt === undefined ? undefined : input.now.getTime() - Date.parse(input.lastUserActivityAt)
  const returnedAfterSilence = input.firstUserTurn && gap !== undefined && Number.isFinite(gap) && gap >= SILENCE_GAP_MS
  if (!returnedAfterSilence && !input.userOnline) return 'skip'
  if (input.lastBriefDate === today) return 'merge'
  return 'brief'
}

/** Whether the user counts as online for heartbeat delivery routing. */
export function isUserOnline(lastActiveAt: string | undefined, now: Date): boolean {
  if (lastActiveAt === undefined) return false
  const last = Date.parse(lastActiveAt)
  return Number.isFinite(last) && now.getTime() - last < ONLINE_WINDOW_MS
}

/** One aggregated briefing item. */
export interface BriefingItem {
  kind: 'commitment' | 'patrol' | 'proposal'
  label: string
  status: string
  ref: string
}

/** Aggregated briefing content: sorted items + merged counts. */
export interface BriefingAggregate {
  items: BriefingItem[]
  counts: { overdue: number; patrol: number; proposals: number }
}

/**
 * Aggregate active proposals + due commitments + patrol alerts. Order:
 * overdue commitments > patrol alerts > pending proposals; counts merge into
 * one line when the page grows past the fold limit.
 */
export function aggregateBriefing(input: {
  proposals: readonly Proposal[]
  commitments: readonly DueCommitment[]
  patrolAlerts: readonly PatrolAlert[]
}): BriefingAggregate {
  const items: BriefingItem[] = []
  const overdue = input.commitments.filter(commitment => commitment.overdue)
  const due = input.commitments.filter(commitment => !commitment.overdue)
  for (const commitment of [...overdue, ...due]) {
    items.push({
      kind: 'commitment',
      label: commitment.title,
      status: commitment.overdue ? '已逾期' : '今日到期',
      ref: commitment.id,
    })
  }
  for (const alert of input.patrolAlerts) {
    items.push({ kind: 'patrol', label: alert.title, status: alert.severity === 'critical' ? '严重' : '警告', ref: alert.id })
  }
  for (const proposal of input.proposals) {
    items.push({
      kind: 'proposal',
      label: proposal.frontmatter.id,
      status: '待拍板',
      ref: proposal.relPath,
    })
  }
  return {
    items,
    counts: { overdue: overdue.length, patrol: input.patrolAlerts.length, proposals: input.proposals.length },
  }
}

/** Fixed genui component mapping per intent type (§6.1). */
export const INTENT_COMPONENTS: Record<IntentType, readonly string[]> = {
  insight: ['callout', 'choices'],
  prework: ['card', 'accordion', 'submit'],
  digest: ['table', 'accordion'],
  alert: ['callout-danger', 'submit'],
  approval: ['submit', 'choices'],
}

/** Where one urgency routes. */
export type UrgencyRoute = 'silent' | 'digest' | 'interrupt'

/**
 * Route urgency: silent stores quietly, low/medium join the briefing, high
 * interrupts with an approval card — except inside the quiet window, where
 * everything below P0 downgrades to the briefing.
 */
export function routeUrgency(input: { urgency: Urgency; quietHours: boolean; p0?: boolean }): UrgencyRoute {
  if (input.urgency === 'silent') return 'silent'
  if (input.urgency === 'high') return input.quietHours && input.p0 !== true ? 'digest' : 'interrupt'
  return 'digest'
}

/** Build one unified delivery payload. */
export function buildDeliveryPayload(input: {
  intentType: IntentType
  urgency: Urgency
  userLoad: UserLoad
  title: string
  whyNow: string
  bodyMarkdown: string
  sourceRefs: readonly string[]
  actions?: readonly string[]
  now?: Date
  random?: () => string
}): DeliveryPayload {
  const now = input.now ?? new Date()
  const random = input.random ?? (() => Math.random().toString(36).slice(2, 10))
  return {
    delivery_id: `dlv-${now.toISOString().slice(0, 10)}-${random()}`,
    intent_type: input.intentType,
    urgency: input.urgency,
    user_load: input.userLoad,
    payload: {
      title: input.title,
      why_now: input.whyNow,
      body_markdown: input.bodyMarkdown,
      source_refs: [...input.sourceRefs],
      actions: [...(input.actions ?? [])],
    },
  }
}

/** Render one briefing page as markdown (the digest payload body). */
export function renderBriefingMarkdown(aggregate: BriefingAggregate, foldLimit = 12): string {
  const lines: string[] = []
  const visible = aggregate.items.slice(0, foldLimit)
  for (const item of visible) lines.push(`- **${item.label}** — ${item.status}（${item.ref}）`)
  if (aggregate.items.length > foldLimit) {
    lines.push(`- …另有 ${aggregate.items.length - foldLimit} 项（计数合并：逾期 ${aggregate.counts.overdue} / 巡检 ${aggregate.counts.patrol} / 待拍板 ${aggregate.counts.proposals}）`)
  }
  if (lines.length === 0) lines.push('（无活跃事项）')
  return lines.join('\n')
}

/**
 * Feedback consequence (§6.1): `ignored` pauses the proactive schedules —
 * the attitude loop. Other feedback values only archive the proposal.
 */
export function feedbackConsequence(feedback: string): { pauseSchedules: boolean } {
  return { pauseSchedules: feedback === 'ignored' }
}
