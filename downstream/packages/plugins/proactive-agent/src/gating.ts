/**
 * Input-face gating: deterministic boolean gates, no scoring, no state machine.
 *
 * The first rule of the skill is the first rule here: a task with no real
 * input source outputs NO_ACTION — the model never fabricates input. The
 * specialized gates operationalize the three hard guardrails (final plan §6.2):
 * 1:1 conversations without third-party commitment evidence extract nothing;
 * meeting tasks without a connector and without explicit meeting info guess
 * nothing; insight delivery needs ≥2 independent sources plus a concrete
 * engineering/decision consequence.
 *
 * @module @sparkelf/dsh-proactive-agent/gating
 */

/** Gate verdict: proceed, or NO_ACTION with a human-readable reason. */
export type GateResult = { action: 'PROCEED' } | { action: 'NO_ACTION'; reason: string }

/** Insight gate verdict: deliver, or archive-only (never disturb). */
export type InsightGateResult = { action: 'DELIVER' } | { action: 'ARCHIVE_ONLY'; reason: string }

const proceed: GateResult = { action: 'PROCEED' }
const noAction = (reason: string): GateResult => ({ action: 'NO_ACTION', reason })

/** The three input-source states (v7): connector, group chat, user-explicit. */
export interface InputSources {
  connector?: boolean
  groupChat?: boolean
  userExplicit?: boolean
}

/** Master gate: no real input source → NO_ACTION; fabricating input is forbidden. */
export function gateInputSource(sources: InputSources): GateResult {
  if (sources.connector === true || sources.groupChat === true || sources.userExplicit === true) return proceed
  return noAction('无真实输入源（连接器/群聊/用户显式三态皆无），禁补造输入')
}

/**
 * Commitment extraction (task 1): a 1:1 conversation without third-party
 * commitment evidence extracts nothing — prevents hallucinated promises.
 */
export function gateCommitmentExtraction(input: { participants: number; thirdPartyEvidence: boolean }): GateResult {
  if (input.participants <= 2 && !input.thirdPartyEvidence) {
    return noAction('1:1 会话且无第三方承诺证据，不抽承诺')
  }
  return proceed
}

/**
 * Meeting-family tasks (6/7/8): no connector and no explicit meeting info →
 * NO_ACTION; the model never guesses a meeting into existence.
 */
export function gateMeeting(input: { connectorPresent: boolean; explicitMeetingInfo: boolean }): GateResult {
  if (!input.connectorPresent && !input.explicitMeetingInfo) {
    return noAction('无日历/会议连接器且无显式会议信息，不猜会议')
  }
  return proceed
}

/** Task 2 chain gate: task 1 disabled or the commitment ledger is empty → NO_ACTION. */
export function gatePromiseDue(input: { extractEnabled: boolean; ledgerCount: number }): GateResult {
  if (!input.extractEnabled) return noAction('任务 1 未启用，链式门控不做到期提醒')
  if (input.ledgerCount <= 0) return noAction('承诺账本为空，链式门控不做空提醒')
  return proceed
}

/**
 * Insight delivery boolean gate: ≥2 independent session/document source_refs
 * AND a concrete engineering/decision consequence. Anything else archives
 * silently and never disturbs the user.
 */
export function gateInsightDelivery(input: { sourceRefs: readonly string[]; engineeringConsequence: boolean }): InsightGateResult {
  const independent = new Set(input.sourceRefs.filter(ref => ref.trim() !== ''))
  if (independent.size < 2) {
    return { action: 'ARCHIVE_ONLY', reason: `独立信源不足（${independent.size}<2），只存档不打扰` }
  }
  if (!input.engineeringConsequence) {
    return { action: 'ARCHIVE_ONLY', reason: '无明确工程/决策后果，只存档不打扰' }
  }
  return { action: 'DELIVER' }
}

/**
 * Cooldown gate: same-kind reminders inside their cooldown window are dropped
 * or downgraded. reminder 24h / proposal 7d / digest once per day.
 */
export function gateCooldown(input: { lastAt: string | undefined; now: Date; windowMs: number }): GateResult {
  if (input.lastAt === undefined) return proceed
  const last = Date.parse(input.lastAt)
  if (!Number.isFinite(last)) return proceed
  if (input.now.getTime() - last < input.windowMs) return noAction('同类提醒冷却未过')
  return proceed
}

/** Quiet-hours window: 23:00–08:00 local (host timezone) downgrades L3 to L2. */
export function inQuietHours(now: Date): boolean {
  const hour = now.getHours()
  return hour >= 23 || hour < 8
}