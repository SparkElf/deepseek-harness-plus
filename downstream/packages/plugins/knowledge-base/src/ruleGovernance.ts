/**
 * Per-rule governance counters: delivery misses and attributed violations.
 *
 * The governance plan replaces the authority label as the promotion criterion
 * with two observed signals, both absolute counts (never ratios):
 *
 * - **missCount** — observations that a rule was not delivered to a session
 *   that needed it. Above the threshold the rule is PROMOTED as an AGENTS.md
 *   curation candidate ("没看到 → 保证看到"; the guardian curates it into the
 *   fenced AGENTS.md auto section — nothing is injected into the system prompt).
 * - **violationCount** — user negative feedback attributed to the rule.
 *   Above the threshold the rule becomes ENFORCED ("看到还犯 → 硬强制";
 *   again an AGENTS.md curation candidate).
 *
 * Decisions are PURE COUNTING. The LLM's job is attribution (which rule an
 * observation belongs to) and submitting the observation; a self-reported
 * 0-1 confidence is hallucination-prone and never gates a decision. An
 * observation either attributes to a rule and counts, or it stays
 * unattributed. Below-threshold counts simply do not decide yet
 * ("计数不足不晋升") — there is no review queue.
 *
 * Counts are sliding-window + decayed: every signal is a timestamped event,
 * events older than the window are pruned, and each remaining event weighs
 * `0.5 ^ (ageDays / halfLifeDays)`. The effective counts are materialized on
 * the record at every governance write so readers (the context resolver, the
 * prompt injection) never need deployment configuration; decisions always
 * recompute from the events with the pass clock.
 *
 * Storage is one atomic JSON file per user, beside the bindings and guardian
 * state: `<usersRoot>/<userId>/rule-governance.json`. Legacy records may carry
 * `confidence` on events and a `pendingReview` queue from the old
 * confidence-gated design; reads drop both — every recorded event counts.
 *
 * @module @sparkelf/dsh-knowledge-base/rule-governance
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { assertPathSegment, writeFileAtomic } from './memoryBindings.ts'
import { ensureChunkColumns, ensureSchema, openIndexDb, withBusyRetry, withIndexLock } from './ftsIndex.ts'

/** Tunable governance thresholds; every value is an absolute count or a day span. */
export interface RuleGovernanceThresholds {
  /** Effective missCount strictly above this marks the rule an AGENTS.md curation candidate. */
  missThreshold: number
  /** Effective violationCount strictly above this enforces the rule (pure counting). */
  violationThreshold: number
  /** Signals older than this many days are pruned. */
  windowDays: number
  /** Exponential decay half-life in days applied inside the window. */
  halfLifeDays: number
}

/** Product defaults; a deployment overrides them through plugin configuration. */
export const DEFAULT_RULE_GOVERNANCE_THRESHOLDS: RuleGovernanceThresholds = {
  missThreshold: 3,
  violationThreshold: 3,
  windowDays: 30,
  halfLifeDays: 14,
}

/** Fill omitted thresholds with the product defaults. */
export function resolveGovernanceThresholds(
  partial?: Partial<RuleGovernanceThresholds>,
): RuleGovernanceThresholds {
  return { ...DEFAULT_RULE_GOVERNANCE_THRESHOLDS, ...partial }
}

/** One timestamped governance signal kept as decay/audit evidence. */
export interface RuleSignalEvent {
  at: string
  sessionId?: string
  note?: string
}

/** One rule's governance state. `ruleId` is the graph node/edge id. */
export interface RuleGovernanceRecord {
  ruleId: string
  graphId: string
  /** Effective (windowed + decayed) miss count as of the last governance write. */
  missCount: number
  /** Effective (windowed + decayed) violation count as of the last governance write. */
  violationCount: number
  missEvents: RuleSignalEvent[]
  violationEvents: RuleSignalEvent[]
  /** Auto-enforced by a violation decision (a redline is enforced by mapping anyway). */
  enforced: boolean
  /** Promoted as an AGENTS.md curation candidate by a miss decision. */
  promoted: boolean
  updatedAt: string
  lastDecisionAt?: string
}

/** The per-user governance document. */
export interface RuleGovernanceState {
  version: 1
  userId: string
  rules: RuleGovernanceRecord[]
  updatedAt: string
}

/** One signal a governance pass records. */
export interface RuleSignal {
  ruleId: string
  graphId: string
  kind: 'miss' | 'violation'
  /** Defaults to the pass clock. */
  at?: string
  sessionId?: string
  note?: string
}

/** The decisions one end-of-pass application produced. */
export interface RuleGovernanceDecisions {
  /** Rules newly auto-enforced by this pass. */
  enforced: Array<{ ruleId: string; graphId: string }>
  /** Rules newly marked AGENTS.md curation candidates by this pass. */
  promoted: Array<{ ruleId: string; graphId: string }>
}

const DAY_MS = 86_400_000

/** Round an effective count to two decimals so JSON stays stable and readable. */
const roundCount = (value: number): number => Math.round(value * 100) / 100

/**
 * Effective count of one event list: prune nothing here, weigh every event
 * inside the window by its exponential decay. A future timestamp (clock skew)
 * weighs as fresh.
 */
function effectiveCount(events: readonly RuleSignalEvent[], nowMs: number, thresholds: RuleGovernanceThresholds): number {
  const windowMs = thresholds.windowDays * DAY_MS
  const halfLifeMs = thresholds.halfLifeDays * DAY_MS
  let total = 0
  for (const event of events) {
    const age = nowMs - Date.parse(event.at)
    if (age > windowMs) continue
    total += Math.pow(0.5, Math.max(0, age) / halfLifeMs)
  }
  return roundCount(total)
}

/** Drop events that fell out of the sliding window. */
function pruneEvents(events: RuleSignalEvent[], nowMs: number, windowDays: number): RuleSignalEvent[] {
  const windowMs = windowDays * DAY_MS
  return events.filter(event => nowMs - Date.parse(event.at) <= windowMs)
}

function emptyRecord(ruleId: string, graphId: string, now: string): RuleGovernanceRecord {
  return {
    ruleId,
    graphId,
    missCount: 0,
    violationCount: 0,
    missEvents: [],
    violationEvents: [],
    enforced: false,
    promoted: false,
    updatedAt: now,
  }
}

/**
 * Drop the legacy confidence-gating fields from one stored record: every
 * recorded event counts under pure counting, and the old `pendingReview`
 * queue (never-counted low-confidence attributions) is discarded on read.
 */
function normalizeRecord(record: RuleGovernanceRecord): RuleGovernanceRecord {
  const cleanEvent = (event: RuleSignalEvent): RuleSignalEvent => ({
    at: event.at,
    ...(event.sessionId === undefined ? {} : { sessionId: event.sessionId }),
    ...(event.note === undefined ? {} : { note: event.note }),
  })
  return {
    ruleId: record.ruleId,
    graphId: record.graphId,
    missCount: record.missCount,
    violationCount: record.violationCount,
    missEvents: (record.missEvents ?? []).map(cleanEvent),
    violationEvents: (record.violationEvents ?? []).map(cleanEvent),
    enforced: record.enforced === true,
    promoted: record.promoted === true,
    updatedAt: record.updatedAt,
    ...(record.lastDecisionAt === undefined ? {} : { lastDecisionAt: record.lastDecisionAt }),
  }
}

/**
 * Refresh the materialized effective counts from the event lists. Called on
 * every governance write so a config-free reader sees the last pass's answer.
 */
function refreshCounts(record: RuleGovernanceRecord, nowMs: number, thresholds: RuleGovernanceThresholds): void {
  record.missCount = effectiveCount(record.missEvents, nowMs, thresholds)
  record.violationCount = effectiveCount(record.violationEvents, nowMs, thresholds)
}

/** 治理存储选项：注入 indexPath 后权威迁到 SQLite kb_rule_governance，JSON 仅兼容读/回退。 */
export interface RuleGovernanceStoreOptions {
  /** 知识索引库路径；缺省保持 rule-governance.json 文件权威（兼容/测试基线）。 */
  indexPath?: string
}

/**
 * Durable per-user governance state. Reads tolerate a missing or corrupt file
 * as "no state" (the same contract as guardian.json); writes are atomic.
 *
 * 注入 `indexPath` 后，计数/事件/决策的权威是 SQLite `kb_rule_governance`；
 * `rule-governance.json` 降为兼容读回退与回滚镜像。阈值/衰减/纯计数决策逻辑不变
 * （recordSignals/applyDecisions 仍读写同一份 state，只是存储权威换了）。
 */
export class RuleGovernanceStore {
  private readonly usersRoot: string
  private readonly indexPath: string | undefined

  constructor(usersRoot: string, options: RuleGovernanceStoreOptions = {}) {
    if (typeof usersRoot !== 'string' || usersRoot.trim() === '') {
      throw new Error('rule-governance: usersRoot must be a non-empty path')
    }
    this.usersRoot = usersRoot
    this.indexPath = options.indexPath
  }

  /** Absolute path of one user's governance file. */
  filePath(userId: string): string {
    assertPathSegment(userId, 'userId')
    return join(this.usersRoot, userId, 'rule-governance.json')
  }

  /** Read the state; SQLite authority first, JSON fallback when never populated. */
  async read(userId: string): Promise<RuleGovernanceState | undefined> {
    if (this.indexPath !== undefined) {
      const sqlite = await readGovernanceSqlite(this.indexPath, userId)
      if (sqlite !== undefined) return sqlite
    }
    return this.readJson(userId)
  }

  /** Create or replace the state; SQLite authority + JSON compat mirror when wired. */
  async write(state: RuleGovernanceState): Promise<void> {
    if (this.indexPath !== undefined) {
      await writeGovernanceSqlite(this.indexPath, state)
    }
    await this.writeJson(state)
  }

  /** JSON compat read; a missing or malformed file is `undefined`. */
  private async readJson(userId: string): Promise<RuleGovernanceState | undefined> {
    let source: string
    try {
      source = await readFile(this.filePath(userId), 'utf8')
    } catch (error) {
      if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT') return undefined
      throw error
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(source)
    } catch {
      return undefined
    }
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const record = parsed as Record<string, unknown>
    if (!Array.isArray(record.rules)) return undefined
    return {
      version: 1,
      userId,
      rules: (record.rules as RuleGovernanceRecord[]).map(normalizeRecord),
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
    }
  }

  /** JSON compat mirror (rollback/old-code read); atomic. */
  private async writeJson(state: RuleGovernanceState): Promise<void> {
    const body = `${JSON.stringify({ version: 1, userId: state.userId, rules: state.rules, updatedAt: state.updatedAt }, null, 2)}\n`
    await writeFileAtomic(this.filePath(state.userId), body, { mode: 0o600 })
  }

  /**
   * Append governance signals, prune the window and refresh effective counts.
   * Every attributed signal counts; attribution quality is decided before
   * recording (explicit ruleId or an unambiguous deterministic match).
   */
  async recordSignals(
    userId: string,
    signals: readonly RuleSignal[],
    thresholds: RuleGovernanceThresholds,
    now?: string,
  ): Promise<RuleGovernanceState> {
    const at = now ?? new Date().toISOString()
    const nowMs = Date.parse(at)
    const state = await this.read(userId) ?? { version: 1 as const, userId, rules: [], updatedAt: at }
    for (const signal of signals) {
      let record = state.rules.find(candidate => candidate.ruleId === signal.ruleId && candidate.graphId === signal.graphId)
      if (record === undefined) {
        record = emptyRecord(signal.ruleId, signal.graphId, at)
        state.rules.push(record)
      }
      const event: RuleSignalEvent = {
        at: signal.at ?? at,
        ...(signal.sessionId === undefined ? {} : { sessionId: signal.sessionId }),
        ...(signal.note === undefined ? {} : { note: signal.note }),
      }
      if (signal.kind === 'miss') {
        record.missEvents.push(event)
      } else {
        record.violationEvents.push(event)
      }
      record.missEvents = pruneEvents(record.missEvents, nowMs, thresholds.windowDays)
      record.violationEvents = pruneEvents(record.violationEvents, nowMs, thresholds.windowDays)
      refreshCounts(record, nowMs, thresholds)
      record.updatedAt = at
    }
    state.updatedAt = at
    await this.write(state)
    return state
  }

  /**
   * Apply the end-of-pass decisions by PURE COUNTING: enforce on violations
   * above the threshold, promote on misses above the threshold (both are
   * AGENTS.md curation candidates, not prompt injection), and reset the decided
   * signal list so the next window re-verifies the decision. Below-threshold
   * counts never decide; there is no confidence gate and no review queue.
   */
  async applyDecisions(
    userId: string,
    thresholds: RuleGovernanceThresholds,
    now?: string,
  ): Promise<RuleGovernanceDecisions> {
    const at = now ?? new Date().toISOString()
    const nowMs = Date.parse(at)
    const state = await this.read(userId)
    const decisions: RuleGovernanceDecisions = { enforced: [], promoted: [] }
    if (state === undefined) return decisions

    for (const record of state.rules) {
      record.missEvents = pruneEvents(record.missEvents, nowMs, thresholds.windowDays)
      record.violationEvents = pruneEvents(record.violationEvents, nowMs, thresholds.windowDays)

      let decided = false
      if (!record.enforced && effectiveCount(record.violationEvents, nowMs, thresholds) > thresholds.violationThreshold) {
        record.enforced = true
        record.violationEvents = []
        decisions.enforced.push({ ruleId: record.ruleId, graphId: record.graphId })
        decided = true
      }
      if (!record.promoted && effectiveCount(record.missEvents, nowMs, thresholds) > thresholds.missThreshold) {
        record.promoted = true
        record.missEvents = []
        decisions.promoted.push({ ruleId: record.ruleId, graphId: record.graphId })
        decided = true
      }
      refreshCounts(record, nowMs, thresholds)
      record.updatedAt = at
      if (decided) record.lastDecisionAt = at
    }
    state.updatedAt = at
    await this.write(state)
    return decisions
  }
}

// ---------------------------------------------------------------------------
// SQLite authority (kb_rule_governance)
// ---------------------------------------------------------------------------

const GOVERNANCE_MARKER_PREFIX = 'governance:'

interface GovernanceRow {
  graph_id: string
  rule_id: string
  miss_count: number
  violation_count: number
  miss_events_json: string
  violation_events_json: string
  pending_review_json: string
  enforced: number
  promoted: number
  updated_at: string
  last_decision_at: string | null
}

function rowToRecord(row: GovernanceRow): RuleGovernanceRecord {
  return normalizeRecord({
    ruleId: row.rule_id,
    graphId: row.graph_id,
    missCount: row.miss_count,
    violationCount: row.violation_count,
    missEvents: JSON.parse(row.miss_events_json) as RuleSignalEvent[],
    violationEvents: JSON.parse(row.violation_events_json) as RuleSignalEvent[],
    enforced: row.enforced === 1,
    promoted: row.promoted === 1,
    updatedAt: row.updated_at,
    ...(row.last_decision_at === null ? {} : { lastDecisionAt: row.last_decision_at }),
  })
}

/**
 * Read the SQLite governance authority. Returns undefined when this owner has
 * never been populated (no marker), so the caller falls back to the legacy JSON.
 */
export async function readGovernanceSqlite(indexPath: string, ownerId: string): Promise<RuleGovernanceState | undefined> {
  return withIndexLock(() => withBusyRetry(() => {
    const db = openIndexDb(indexPath)
    try {
      ensureSchema(db)
      ensureChunkColumns(db)
      const marker = db.prepare('SELECT value FROM kb_index_meta WHERE key = ?').get(GOVERNANCE_MARKER_PREFIX + ownerId) as { value?: string } | undefined
      if (marker === undefined) return undefined
      const rows = db.prepare('SELECT graph_id, rule_id, miss_count, violation_count, miss_events_json, violation_events_json, pending_review_json, enforced, promoted, updated_at, last_decision_at FROM kb_rule_governance WHERE owner_id = ?').all(ownerId) as unknown as GovernanceRow[]
      return { version: 1, userId: ownerId, rules: rows.map(rowToRecord), updatedAt: marker.value ?? '' }
    } finally {
      db.close()
    }
  }))
}

/** Replace one owner's SQLite governance authority with the full state (atomic). */
export async function writeGovernanceSqlite(indexPath: string, state: RuleGovernanceState): Promise<void> {
  return withIndexLock(() => withBusyRetry(() => {
    const db = openIndexDb(indexPath)
    try {
      ensureSchema(db)
      ensureChunkColumns(db)
      db.exec('BEGIN')
      try {
        db.prepare('DELETE FROM kb_rule_governance WHERE owner_id = ?').run(state.userId)
        const insert = db.prepare(`
          INSERT INTO kb_rule_governance(owner_id, graph_id, rule_id, miss_count, violation_count,
            miss_events_json, violation_events_json, pending_review_json, enforced, promoted, updated_at, last_decision_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        for (const record of state.rules) {
          insert.run(
            state.userId, record.graphId, record.ruleId, record.missCount, record.violationCount,
            // pending_review_json stays in the schema for old-code reads; the
            // pure-counting design never populates a review queue.
            JSON.stringify(record.missEvents), JSON.stringify(record.violationEvents), '[]',
            record.enforced ? 1 : 0, record.promoted ? 1 : 0, record.updatedAt, record.lastDecisionAt ?? null,
          )
        }
        db.prepare('INSERT OR REPLACE INTO kb_index_meta(key, value) VALUES (?, ?)').run(GOVERNANCE_MARKER_PREFIX + state.userId, state.updatedAt)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    } finally {
      db.close()
    }
  }))
}

/**
 * One-shot: seed the SQLite governance authority from the legacy JSON. Idempotent —
 * skips when SQLite already holds this owner's state (never overwrites fresher counts).
 */
export async function migrateGovernanceToSqlite(options: {
  indexPath: string
  usersRoot: string
  userId: string
}): Promise<{ migrated: number; skipped: boolean }> {
  const existing = await readGovernanceSqlite(options.indexPath, options.userId)
  if (existing !== undefined) return { migrated: 0, skipped: true }
  const state = await new RuleGovernanceStore(options.usersRoot).read(options.userId)
  if (state === undefined) return { migrated: 0, skipped: false }
  await writeGovernanceSqlite(options.indexPath, state)
  return { migrated: state.rules.length, skipped: false }
}

// ---------------------------------------------------------------------------
// Attribution
// ---------------------------------------------------------------------------

/** One rule the dream scan may attribute feedback to (a kind=rule graph source). */
export interface GovernanceRuleRef {
  id: string
  graphId: string
  title?: string
  keywords?: string[]
}

/** How one feedback text was attributed to a rule. */
export interface RuleAttribution {
  ruleId: string
  graphId: string
  matchedBy: 'id' | 'keyword'
}

/**
 * Deterministic id/keyword attribution of one feedback text.
 *
 * An explicit rule id in the text wins; otherwise the rule whose title or
 * keywords match best wins. An ambiguous match (several id hits, or a keyword
 * tie) returns undefined: under pure counting a guessed attribution would
 * count against a possibly wrong rule, so the caller must re-attribute
 * explicitly (the LLM's job) or skip the observation. No match also returns
 * undefined.
 */
export function attributeRuleFeedback(
  text: string,
  rules: readonly GovernanceRuleRef[],
): RuleAttribution | undefined {
  const idMatches = rules.filter(rule => rule.id !== '' && text.includes(rule.id))
  if (idMatches.length > 1) return undefined
  if (idMatches.length > 0) {
    const match = idMatches[0]!
    return {
      ruleId: match.id,
      graphId: match.graphId,
      matchedBy: 'id',
    }
  }
  let best: { rule: GovernanceRuleRef; score: number } | undefined
  let tied = false
  for (const rule of rules) {
    const terms = [rule.title, ...(rule.keywords ?? [])].filter((term): term is string =>
      typeof term === 'string' && term.trim().length >= 2)
    const score = terms.filter(term => text.includes(term)).length
    if (score === 0) continue
    if (best === undefined || score > best.score) {
      best = { rule, score }
      tied = false
    } else if (score === best.score) {
      tied = true
    }
  }
  if (best === undefined || tied) return undefined
  return {
    ruleId: best.rule.id,
    graphId: best.rule.graphId,
    matchedBy: 'keyword',
  }
}
