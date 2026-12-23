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
    target: { kind: 'new_once'; create: { cwd: string; agentId?: string } } | { kind: 'session'; sessionId: string }
  }): Promise<{ id: string; target: { kind: string; sessionId?: string } }>
  edit(request: {
    id: string
    action: 'update'
    patch: {
      active?: boolean
      target?: { kind: 'session'; sessionId: string }
      prompt?: string
      timing?: { kind: 'rrule'; rrule: string }
    }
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

/** One agent's consolidated proactive task inputs (from bot-agent). */
export interface ProactiveAgentProfile {
  id: string
  name: string
  /** Per-agent proactive capability switch. */
  proactive: boolean
  /** Enabled perception tasks bound to this agent; each prompt is folded into the single schedule. */
  tasks: readonly {
    id: string
    name: string
    prompt: string
  }[]
}

/** One task-specific time gate documented for the default proactive tasks. */
const PROACTIVE_AGENT_TASK_HINTS: Readonly<Record<string, string>> = {
  'proactive-heartbeat': '每轮巡检都执行，做轻量巡检与事件兜底',
  'proactive-14': '每天本地时间 08:30 后首次触发时执行晨间简报',
  'proactive-a1': '每天本地时间 21:30 后首次触发时执行重复提及发现',
  'proactive-b1': '每天本地时间 03:00 后首次触发时执行 Idle Planner',
  'proactive-a2': '每周日本地时间 20:30 后首次触发时执行共现规律发现',
}

/** Stable title of the single consolidated proactive schedule for one agent. */
export function proactiveAgentScheduleTitle(agentId: string): string {
  return `${PROACTIVE_TITLE_PREFIX}agent:${agentId}`
}

/** Build one merged prompt for one agent; every bound task prompt is included verbatim. */
export function buildProactiveAgentPrompt(agent: ProactiveAgentProfile): string {
  const sections = agent.tasks.map((task) => {
    const hint = PROACTIVE_AGENT_TASK_HINTS[task.id]
      ?? '按任务提示词中的条件、输入要求与产出契约判断是否在本轮执行'
    return `【${task.name}】\n时间/执行条件：${hint}。\n任务提示词：${task.prompt}`
  }).join('\n\n')
  return [
    `你是「${agent.name}」的主动任务执行器。本调度每 30 分钟唤醒一次；加载 proactive-agent 技能后先读取 summary 游标与近期记录防重。`,
    '本轮只执行当前到点且启用的任务：巡检任务每轮执行；出现在多个时间窗时只执行到点任务，已经执行过的任务不要重复执行；没有到点任务、没有真实输入或没有高价值产出时输出 NO_ACTION / SLEEP，不打扰用户。',
    '各任务提示词合并如下：',
    sections,
  ].join('\n\n')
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

/** Consolidated per-agent schedule cadence: same 30-minute heartbeat anchor. */
export const PROACTIVE_AGENT_RRULE = `${ZONE}\nRRULE:FREQ=MINUTELY;INTERVAL=30`

/** Outcome of one reconciliation pass. */
export interface ReconcileResult {
  /** `resident` is the legacy single heartbeat set; `per-agent` is one merged schedule per agent. */
  mode: 'resident' | 'per-agent'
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
  /**
   * When supplied (bot-agent mounted), reconcile one consolidated schedule per
   * agent instead of the legacy global proactive set. Absent keeps the old mode.
   */
  agents?: readonly ProactiveAgentProfile[]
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
  if (deps.agents !== undefined) {
    return await reconcilePerAgentSchedules(deps, existing)
  }
  const result: ReconcileResult = {
    mode: 'resident',
    heartbeatSessionId: '',
    created: [],
    retargeted: [],
    paused: [],
    resumed: [],
    failed: [],
  }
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
 * One consolidated schedule per agent: all enabled proactive task prompts are
 * folded into one prompt, one 30-minute schedule, one dedicated new_once session
 * bound to that agent. Legacy global `proactive:` schedules are paused rather
 * than deleted so existing schedule history remains auditable.
 */
async function reconcilePerAgentSchedules(
  deps: ReconcileDeps,
  existing: Awaited<ReturnType<ScheduleFace['list']>>['items'],
): Promise<ReconcileResult> {
  const result: ReconcileResult = {
    mode: 'per-agent',
    heartbeatSessionId: '',
    created: [],
    retargeted: [],
    paused: [],
    resumed: [],
    failed: [],
  }
  const warn = (message: string): void => { deps.logger?.warn?.(message) }
  const desiredTitles = new Set<string>()
  const agents = deps.agents ?? []

  for (const agent of agents) {
    const title = proactiveAgentScheduleTitle(agent.id)
    desiredTitles.add(title)
    const tasks = agent.tasks.filter(task => task.prompt.trim() !== '')
    const shouldExist = agent.proactive && tasks.length > 0
    const prompt = shouldExist ? buildProactiveAgentPrompt({ ...agent, tasks }) : ''
    try {
      let entry = existing.find(item => item.title === title)
      if (entry === undefined) {
        if (!shouldExist) continue
        const created = await deps.schedule.create({
          title,
          prompt,
          timing: { kind: 'rrule', rrule: PROACTIVE_AGENT_RRULE },
          target: { kind: 'new_once', create: { cwd: deps.cwd, agentId: agent.id } },
        })
        entry = { id: created.id, title, target: created.target }
        result.created.push(title)
      } else if (shouldExist) {
        // Update the merged prompt and cadence whenever tasks/policies change.
        const edited = await deps.schedule.edit({
          id: entry.id,
          action: 'update',
          patch: {
            prompt,
            timing: { kind: 'rrule', rrule: PROACTIVE_AGENT_RRULE },
          },
        })
        if (edited.code !== undefined) throw new Error(`update ${title} refused: ${edited.code}`)
      }
      const shouldBeActive = shouldExist && deps.enabled
      const isActive = entry.status === undefined ? true : entry.status === 'active'
      if (shouldBeActive !== isActive) {
        const edited = await deps.schedule.edit({ id: entry.id, action: 'update', patch: { active: shouldBeActive } })
        if (edited.code !== undefined) throw new Error(`active edit ${title} refused: ${edited.code}`)
        if (shouldBeActive) result.resumed.push(title)
        else result.paused.push(title)
      }
    } catch (error) {
      result.failed.push(title)
      warn(`proactive-schedules: per-agent ${title} reconcile failed: ${String(error)}`)
    }
  }

  // Pause legacy/removed proactive schedules (old resident set or deleted agents).
  for (const item of existing) {
    if (desiredTitles.has(item.title)) continue
    if (item.status === 'ended' || item.status === 'paused') continue
    try {
      const edited = await deps.schedule.edit({ id: item.id, action: 'update', patch: { active: false } })
      if (edited.code !== undefined) throw new Error(`pause refused: ${edited.code}`)
      result.paused.push(item.title)
    } catch (error) {
      result.failed.push(item.title)
      warn(`proactive-schedules: pause legacy ${item.title} failed: ${String(error)}`)
    }
  }

  deps.logger?.info?.(`proactive-schedules: reconciled per-agent (created ${result.created.length}, paused ${result.paused.length}, resumed ${result.resumed.length}, failed ${result.failed.length})`)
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
