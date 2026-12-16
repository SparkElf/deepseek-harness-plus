/**
 * Per-agent memory guardian automation tasks.
 *
 * A memory guardian session is an ordinary DSH schedule task in `new_once`
 * ("create one session and reuse it") mode: the task prompt is the guardian
 * policy, and the first delivery creates a Session bound to the agent through
 * `target.create.agentId` so memory tools scope to that agent's namespace.
 * Editing the automation task's prompt in the Automations page is the supported
 * way to change that agent's memory policy.
 *
 * The seeding helper is idempotent: it reuses an existing guardian task bound
 * to the same agent instead of creating a duplicate, and never overwrites that
 * task's prompt (a user edit is authoritative).
 *
 * @module @sparkelf/dsh-bot-agent/memory-guardian
 */

/** Title prefix shared by every per-agent memory guardian task. */
export const MEMORY_GUARDIAN_TASK_TITLE = '记忆守护会话'

/** Schedule's task-title cap. */
export const MEMORY_GUARDIAN_TITLE_MAX_LENGTH = 120

/** Daily dream occurrence shared by seeded guardian tasks. */
export const MEMORY_GUARDIAN_TIMING = {
  kind: 'daily',
  daily: { time: '03:00:00', time_zone: 'Asia/Shanghai' },
} as const

/** Seed prompt for a new agent's guardian task; editable as the task content. */
export const DEFAULT_MEMORY_GUARDIAN_PROMPT = [
  '你是本智能体的记忆守护会话，本任务即每日 dream 整理。',
  '第一步：阅读 memory 技能，再按指引读取 references/guardian.md，严格按该准则工作。',
  '本轮只整理本智能体命名空间下的记忆：抽取 / 合并 / 纠偏 / 遗忘 / 晋升，写审计与 Git 恢复点。',
  '只处理投递到本会话的消息，串行处理，不为单条消息新建会话。',
].join('\n')

/** The destination subset this module reads from the schedule service. */
export type MemoryGuardianTaskTarget =
  | { readonly kind: 'session'; readonly sessionId: string }
  | { readonly kind: 'new_once'; readonly sessionId: string; readonly create?: { readonly agentId?: string } }
  | { readonly kind: 'new'; readonly create?: { readonly agentId?: string } }

/** One schedule task as this module reads it. */
export interface MemoryGuardianTask {
  readonly id: string
  readonly title: string
  readonly target: MemoryGuardianTaskTarget
}

/** The schedule management surface this module uses. */
export interface MemoryGuardianScheduleFace {
  list(request?: { readonly limit?: number; readonly offset?: number }): Promise<{
    readonly items: readonly MemoryGuardianTask[]
    readonly total?: number
  }>
  create(request: {
    readonly title: string
    readonly prompt: string
    readonly timing: typeof MEMORY_GUARDIAN_TIMING
    readonly target: { readonly kind: 'new_once'; readonly create: { readonly cwd: string; readonly agentId: string } }
  }): Promise<MemoryGuardianTask>
}

/** Inputs for {@link ensureMemoryGuardianTask}. */
export interface EnsureMemoryGuardianTaskOptions {
  /** Prompt text stored as the automation task content. */
  prompt: string
  /** Schedule service used to read and create the task. */
  schedule: MemoryGuardianScheduleFace
  /** Creation working directory carried by the task target. */
  cwd: string
  /** Displayed task title; defaults to `记忆守护会话 · <agentId>`. */
  title?: string
  /** Resolves the Session header agentId for an existing `session` target. */
  sessionAgentId?: (sessionId: string) => Promise<string | undefined> | string | undefined
}

/** Result of ensuring one agent's guardian task. */
export interface EnsureMemoryGuardianTaskResult {
  readonly taskId: string
  readonly created: boolean
  readonly task: MemoryGuardianTask
}

/**
 * Label a guardian task with the agent name while keeping the stable prefix.
 * @param agentLabel - bot name or agent id appended after the guardian prefix.
 * @returns the schedule title capped at {@link MEMORY_GUARDIAN_TITLE_MAX_LENGTH}.
 */
export function memoryGuardianTaskTitle(agentLabel: string): string {
  const suffix = agentLabel.trim()
  const title = suffix === '' ? MEMORY_GUARDIAN_TASK_TITLE : `${MEMORY_GUARDIAN_TASK_TITLE} · ${suffix}`
  return title.slice(0, MEMORY_GUARDIAN_TITLE_MAX_LENGTH)
}

/** Resolve the agent bound to one task: creation spec before first delivery, Session header afterwards. */
async function taskAgentId(
  task: MemoryGuardianTask,
  resolveSessionAgentId: EnsureMemoryGuardianTaskOptions['sessionAgentId'],
): Promise<string | undefined> {
  if (task.target.kind !== 'session') return task.target.create?.agentId
  if (resolveSessionAgentId === undefined) return undefined
  try {
    return await resolveSessionAgentId(task.target.sessionId)
  } catch {
    // An unreadable target Session cannot prove ownership; treat it as unmatched.
    return undefined
  }
}

/**
 * Find the existing guardian task bound to one agent across every task page.
 * @param agentId - agent (bot) the guardian task must be bound to.
 * @param options - schedule service and optional Session header agent lookup.
 * @returns the matching guardian task, or undefined when the agent has none.
 */
export async function findMemoryGuardianTask(
  agentId: string,
  options: Pick<EnsureMemoryGuardianTaskOptions, 'schedule' | 'sessionAgentId'>,
): Promise<MemoryGuardianTask | undefined> {
  const limit = 500
  for (let offset = 0; offset < 10_000; offset += limit) {
    const page = await options.schedule.list({ limit, offset })
    for (const task of page.items) {
      if (!task.title.startsWith(MEMORY_GUARDIAN_TASK_TITLE)) continue
      if (await taskAgentId(task, options.sessionAgentId) === agentId) return task
    }
    if (page.items.length < limit) return undefined
    if (page.total !== undefined && offset + page.items.length >= page.total) return undefined
  }
  return undefined
}

/**
 * Ensure one agent owns a memory guardian automation task.
 *
 * An existing guardian task bound to the same agentId (whether its target is a
 * still-reserved `new_once`/`new` creation spec or an already-delivered
 * `session`) is reused with its prompt untouched. Otherwise a daily `new_once`
 * task is created whose Session binds to `agentId`.
 *
 * @param agentId - agent (bot) the guardian session belongs to.
 * @param options - prompt, schedule service, cwd, optional title and Session agent lookup.
 * @returns the task id, whether this call created it, and the task row.
 */
export async function ensureMemoryGuardianTask(
  agentId: string,
  options: EnsureMemoryGuardianTaskOptions,
): Promise<EnsureMemoryGuardianTaskResult> {
  const id = agentId.trim()
  if (id === '') throw new Error('bot-agent: agentId is required for a memory guardian task')
  const prompt = options.prompt.trim()
  if (prompt === '') throw new Error('bot-agent: memory guardian prompt must be non-empty')
  const existing = await findMemoryGuardianTask(id, options)
  if (existing !== undefined) return { taskId: existing.id, created: false, task: existing }
  const title = options.title?.trim() === undefined || options.title.trim() === ''
    ? memoryGuardianTaskTitle(id)
    : options.title.trim().slice(0, MEMORY_GUARDIAN_TITLE_MAX_LENGTH)
  const task = await options.schedule.create({
    title,
    prompt,
    timing: MEMORY_GUARDIAN_TIMING,
    target: { kind: 'new_once', create: { cwd: options.cwd, agentId: id } },
  })
  return { taskId: task.id, created: true, task }
}
