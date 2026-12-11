/**
 * Proactive schedule set: one resident heartbeat session, many schedules.
 *
 * Every proactive schedule title starts with {@link PROACTIVE_TITLE_PREFIX},
 * so the enable-switch linkage can enumerate exactly this set without touching
 * the guardian dream or ordinary user schedules.
 *
 * Sharing one session: the heartbeat schedule is created with a `new_once`
 * target, which reserves a session id at creation. The wiring claims that id
 * (resume by id; create only when truly missing) so the resident session
 * exists, then every schedule — the heartbeat included — targets that one
 * session. This is the guardian-schedule precedent: `new_once` becomes a
 * `session` target after its first delivery anyway, so the context never forks.
 *
 * @module @sparkelf/dsh-proactive-agent/schedules
 */

/** Stable title prefix identifying a proactive schedule; never matches guardian/user tasks. */
export const PROACTIVE_TITLE_PREFIX = 'proactive:'

/** The host schedule service surface this module needs (structural on purpose). */
export interface ScheduleFace {
  list(request?: { limit?: number }): Promise<{
    items: Array<{
      id: string
      title: string
      status?: 'active' | 'paused' | 'ended'
      target: { kind: string; sessionId?: string }
    }>
  }>
  create(request: {
    title: string
    prompt: string
    timing: { kind: 'rrule'; rrule: string }
    target: { kind: 'new_once'; create: { cwd: string } } | { kind: 'session'; sessionId: string }
  }): Promise<{ id: string; target: { kind: string; sessionId?: string } }>
  edit(request: {
    id: string
    action: 'update'
    patch: { active?: boolean; target?: { kind: 'session'; sessionId: string } }
  }): Promise<{ id?: string; code?: string }>
}

/** One desired proactive schedule. */
export interface ProactiveScheduleSpec {
  /** Stable key; also the title suffix after the prefix. */
  key: string
  /** Task id from the 25-item catalog ('heartbeat' for the patrol). */
  task: string
  title: string
  /** RFC 5545 timing: one DTSTART line and one RRULE line, Asia/Shanghai. */
  rrule: string
  /** Minimal one-liner; the full task text lives in the skill reference. */
  prompt: string
}

const ZONE = 'DTSTART;TZID=Asia/Shanghai:20261210T000000'

function daily(hour: number, minute: number): string {
  const hh = String(hour).padStart(2, '0')
  const mm = String(minute).padStart(2, '0')
  return `DTSTART;TZID=Asia/Shanghai:20261210T${hh}${mm}00\nRRULE:FREQ=DAILY;BYHOUR=${hour};BYMINUTE=${minute}`
}

/**
 * The personal-edition default set (final plan §2.3/§4.2): A1 friction 21:30,
 * task 14 digest 08:30, B1 idle-planner 03:00, A2 Sunday 20:30, plus the 30m
 * patrol heartbeat. Prompts stay one sentence: load the skill, read summary
 * for dedupe, judge by proposal existence.
 */
export const PROACTIVE_SCHEDULES: readonly ProactiveScheduleSpec[] = [
  {
    key: 'heartbeat',
    task: 'heartbeat',
    title: `${PROACTIVE_TITLE_PREFIX}heartbeat`,
    rrule: `${ZONE}\nRRULE:FREQ=MINUTELY;INTERVAL=30`,
    prompt: '加载 proactive-agent 技能执行 30 分钟巡检：按 summary 游标读增量做轻量巡检与事件兜底，做 90d 归档清理并写 summary；不跑定时任务，无异常不打扰。',
  },
  {
    key: 'digest',
    task: '14',
    title: `${PROACTIVE_TITLE_PREFIX}digest`,
    rrule: daily(8, 30),
    prompt: '加载 proactive-agent 技能执行任务 14 晨间简报：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。',
  },
  {
    key: 'friction',
    task: 'A1',
    title: `${PROACTIVE_TITLE_PREFIX}friction`,
    rrule: daily(21, 30),
    prompt: '加载 proactive-agent 技能执行任务 A1 重复提及发现：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。',
  },
  {
    key: 'idle-planner',
    task: 'B1',
    title: `${PROACTIVE_TITLE_PREFIX}idle-planner`,
    rrule: daily(3, 0),
    prompt: '加载 proactive-agent 技能执行 Idle Planner（B1）：先读 summary 防重，读主线与开放问题判有无高价值低危推进，有就做 1–2 件只读活产物入 proposals，没有 SLEEP。',
  },
  {
    key: 'A2',
    task: 'A2',
    title: `${PROACTIVE_TITLE_PREFIX}A2`,
    rrule: 'DTSTART;TZID=Asia/Shanghai:20261213T203000\nRRULE:FREQ=WEEKLY;BYDAY=SU;BYHOUR=20;BYMINUTE=30',
    prompt: '加载 proactive-agent 技能执行任务 A2 共现规律发现：先读 summary 游标与近期记录防重，按 proposals 存在性判该不该做，产物落盘并按技能投递节处理。',
  },
]

/** Personal-edition default enabled tasks (final plan §4.2). */
export const DEFAULT_ENABLED_TASKS: readonly string[] = ['A1', 'A2', 'B1', '14']

/** Outcome of one reconciliation pass. */
export interface ReconcileResult {
  heartbeatSessionId: string
  created: string[]
  retargeted: string[]
  paused: string[]
  resumed: string[]
  /** Titles whose create/edit failed this pass; non-empty means the pass is incomplete. */
  failed: string[]
}

/** Inputs for {@link reconcileProactiveSchedules}. */
export interface ReconcileDeps {
  schedule: ScheduleFace
  /**
   * Resolve the resident session under the reserved id; idempotent. Reuses a
   * live or persisted session by id and creates only when truly missing (or
   * archived by cleanup, which answers a fresh id). Resolves to the effective
   * session id, or undefined when the claim failed and the session-targeted
   * work must wait for a later pass.
   */
  ensureSession(sessionId: string): Promise<string | undefined>
  cwd: string
  enabledTasks: readonly string[]
  /** Master switch: false pauses every proactive schedule. */
  enabled: boolean
  logger?: { info?(message: string): void; warn?(message: string): void }
}

/** Whether one catalog entry belongs to the proactive set. */
export function isProactiveTitle(title: string): boolean {
  return title.startsWith(PROACTIVE_TITLE_PREFIX)
}

/**
 * Reconcile the proactive schedule set with the desired state. Idempotent:
 * existing schedules are adopted, never duplicated; the heartbeat's reserved
 * session is claimed once and every schedule targets it.
 */
export async function reconcileProactiveSchedules(deps: ReconcileDeps): Promise<ReconcileResult> {
  const existing = (await deps.schedule.list({ limit: 500 })).items.filter(item => isProactiveTitle(item.title))
  const result: ReconcileResult = { heartbeatSessionId: '', created: [], retargeted: [], paused: [], resumed: [], failed: [] }
  const warn = (message: string): void => { deps.logger?.warn?.(message) }

  // 1. Heartbeat first: its new_once reservation is the resident session identity.
  const heartbeatSpec = PROACTIVE_SCHEDULES[0]
  let heartbeat = existing.find(item => item.title === heartbeatSpec.title)
  if (heartbeat === undefined) {
    const entry = await deps.schedule.create({
      title: heartbeatSpec.title,
      prompt: heartbeatSpec.prompt,
      timing: { kind: 'rrule', rrule: heartbeatSpec.rrule },
      target: { kind: 'new_once', create: { cwd: deps.cwd } },
    })
    if (entry.target.sessionId === undefined) throw new Error('proactive-schedules: new_once did not reserve a session id')
    heartbeat = { id: entry.id, title: heartbeatSpec.title, target: entry.target }
    result.created.push(heartbeatSpec.title)
  }
  const reservedId = heartbeat.target.sessionId
  if (reservedId === undefined) throw new Error(`proactive-schedules: heartbeat ${heartbeat.id} has no session id`)
  const claimed = await deps.ensureSession(reservedId)
  if (claimed === undefined) {
    // The claim failed (controller absent or create refused). Leave the heartbeat
    // on its reservation — its first delivery creates the session — and defer the
    // session-targeted work to the next pass instead of arming schedules against
    // a session that does not exist.
    result.failed.push(heartbeatSpec.title)
    warn(`proactive-schedules: resident session ${reservedId} not claimed; heartbeat stays ${heartbeat.target.kind}, task schedules deferred`)
    return result
  }
  const sessionId = claimed
  result.heartbeatSessionId = sessionId
  if (heartbeat.target.kind !== 'session' || heartbeat.target.sessionId !== sessionId) {
    try {
      const edited = await deps.schedule.edit({ id: heartbeat.id, action: 'update', patch: { target: { kind: 'session', sessionId } } })
      if (edited.code !== undefined) throw new Error(`retarget refused: ${edited.code}`)
      result.retargeted.push(heartbeatSpec.title)
    } catch (error) {
      result.failed.push(heartbeatSpec.title)
      warn(`proactive-schedules: heartbeat retarget failed: ${String(error)}`)
    }
  }

  // 2. Task schedules: enabled tasks get a schedule targeting the resident session;
  //    disabled tasks keep an existing schedule paused and never create one.
  //    One entry's failure is logged and skipped; the rest of the set still reconciles.
  for (const spec of PROACTIVE_SCHEDULES.slice(1)) {
    try {
      const wanted = deps.enabledTasks.includes(spec.task)
      let entry = existing.find(item => item.title === spec.title)
      if (entry === undefined) {
        if (!wanted) continue
        const created = await deps.schedule.create({
          title: spec.title,
          prompt: spec.prompt,
          timing: { kind: 'rrule', rrule: spec.rrule },
          target: { kind: 'session', sessionId },
        })
        entry = { id: created.id, title: spec.title, target: created.target }
        result.created.push(spec.title)
      } else if (entry.target.sessionId !== sessionId || entry.target.kind !== 'session') {
        const edited = await deps.schedule.edit({ id: entry.id, action: 'update', patch: { target: { kind: 'session', sessionId } } })
        if (edited.code !== undefined) throw new Error(`retarget ${spec.title} refused: ${edited.code}`)
        result.retargeted.push(spec.title)
      }
      const shouldBeActive = wanted && deps.enabled
      const isActive = entry.status === undefined ? true : entry.status === 'active'
      if (shouldBeActive !== isActive) {
        const edited = await deps.schedule.edit({ id: entry.id, action: 'update', patch: { active: shouldBeActive } })
        if (edited.code !== undefined) throw new Error(`active edit ${spec.title} refused: ${edited.code}`)
        if (shouldBeActive) result.resumed.push(spec.title)
        else result.paused.push(spec.title)
      }
    } catch (error) {
      result.failed.push(spec.title)
      warn(`proactive-schedules: ${spec.title} reconcile failed: ${String(error)}`)
    }
  }

  // 3. Heartbeat active state follows the master switch.
  try {
    const heartbeatActive = heartbeat.status === undefined ? true : heartbeat.status === 'active'
    if (deps.enabled !== heartbeatActive) {
      const edited = await deps.schedule.edit({ id: heartbeat.id, action: 'update', patch: { active: deps.enabled } })
      if (edited.code !== undefined) throw new Error(`heartbeat active edit refused: ${edited.code}`)
      if (deps.enabled) result.resumed.push(heartbeatSpec.title)
      else result.paused.push(heartbeatSpec.title)
    }
  } catch (error) {
    result.failed.push(heartbeatSpec.title)
    warn(`proactive-schedules: heartbeat active edit failed: ${String(error)}`)
  }

  deps.logger?.info?.(`proactive-schedules: reconciled (session ${sessionId}; created ${result.created.length}, retargeted ${result.retargeted.length}, paused ${result.paused.length}, resumed ${result.resumed.length}, failed ${result.failed.length})`)
  return result
}

/**
 * Pause or resume every proactive schedule — the enable-switch linkage.
 * Only `proactive:` titles are touched; guardian dream and user schedules are
 * never enumerated into the edit set.
 */
export async function setProactiveSchedulesActive(schedule: ScheduleFace, active: boolean): Promise<string[]> {
  const items = (await schedule.list({ limit: 500 })).items.filter(item => isProactiveTitle(item.title))
  const changed: string[] = []
  for (const item of items) {
    const isActive = item.status === undefined ? true : item.status === 'active'
    if (isActive === active) continue
    const edited = await schedule.edit({ id: item.id, action: 'update', patch: { active } })
    if (edited.code !== undefined) throw new Error(`proactive-schedules: active edit ${item.title} refused: ${edited.code}`)
    changed.push(item.id)
  }
  return changed
}
