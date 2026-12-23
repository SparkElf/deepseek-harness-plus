/**
 * Cleanup of the retired per-task memory automation scheme.
 *
 * Earlier releases created one DSH schedule automation per bound memory task,
 * titled `记忆任务:<taskId> · <agent name>`. Memory tasks are instruction sets
 * without triggers now, and proactive-agent's resident heartbeat with its
 * `proactive:` schedules is the trigger source. Reconciliation pauses those
 * legacy per-task automations (never deleting stored history), and deleting a
 * memory task removes its legacy automations. Guardian-style titles are not
 * treated as memory-task automations by reconciliation.
 *
 * @module @sparkelf/dsh-bot-agent/memory-task-schedule
 */
import type { BotMemoryPolicy } from './storage.ts'

/** Stable title prefix of the retired automation tasks derived from memory tasks. */
export const MEMORY_TASK_AUTOMATION_TITLE_PREFIX = '记忆任务:'

/** Timing accepted by the DSH schedule service for legacy memory task automations. */
export type MemoryTaskScheduleTiming =
  | { readonly kind: 'daily'; readonly daily: { readonly time: string; readonly time_zone: string } }
  | { readonly kind: 'weekly'; readonly weekly: { readonly time: string; readonly weekdays: number[]; readonly time_zone: string } }
  | { readonly kind: 'every'; readonly every_seconds: number }

/** Destination subset read from one schedule task. */
export interface MemoryTaskScheduleTarget {
  readonly kind: string
  readonly sessionId?: string
  readonly create?: { readonly agentId?: string }
}

/** One schedule task as the reconciliation reads it. */
export interface MemoryTaskScheduleTask {
  readonly id: string
  readonly title: string
  readonly status?: 'active' | 'paused' | 'ended'
  readonly target: MemoryTaskScheduleTarget
}

/** The schedule management surface memory task cleanup uses. */
export interface MemoryTaskScheduleFace {
  list(request?: { readonly limit?: number; readonly offset?: number }): Promise<{
    readonly items: readonly MemoryTaskScheduleTask[]
    readonly total?: number
  }>
  edit(request:
    | {
      readonly id: string
      readonly action: 'update'
      readonly patch: { readonly active?: boolean; readonly prompt?: string; readonly timing?: MemoryTaskScheduleTiming }
    }
    | { readonly id: string; readonly action: 'delete' }): Promise<{ readonly id?: string; readonly code?: string; readonly deleted?: boolean }>
}

/**
 * Read the memory task id encoded in a retired per-task automation title.
 * @param title - schedule task title.
 * @returns the task id, or undefined for titles this cleanup does not own.
 */
export function parseMemoryTaskAutomationTaskId(title: string): string | undefined {
  if (!title.startsWith(MEMORY_TASK_AUTOMATION_TITLE_PREFIX)) return undefined
  const rest = title.slice(MEMORY_TASK_AUTOMATION_TITLE_PREFIX.length)
  const separator = rest.indexOf(' · ')
  const taskId = (separator === -1 ? rest : rest.slice(0, separator)).trim()
  return taskId === '' ? undefined : taskId
}

/**
 * Read the agent display name encoded after ` · ` in a retired title, if present.
 * Used only as a fallback when the target Session no longer carries an agentId.
 */
export function parseMemoryTaskAutomationAgentName(title: string): string | undefined {
  if (!title.startsWith(MEMORY_TASK_AUTOMATION_TITLE_PREFIX)) return undefined
  const rest = title.slice(MEMORY_TASK_AUTOMATION_TITLE_PREFIX.length)
  const separator = rest.indexOf(' · ')
  if (separator === -1) return undefined
  const name = rest.slice(separator + 3).trim()
  return name === '' ? undefined : name
}

/** List every schedule task across all pages. */
async function listAllScheduleTasks(schedule: MemoryTaskScheduleFace): Promise<MemoryTaskScheduleTask[]> {
  const limit = 500
  const items: MemoryTaskScheduleTask[] = []
  for (let offset = 0; offset < 10_000; offset += limit) {
    const page = await schedule.list({ limit, offset })
    items.push(...page.items)
    if (page.items.length < limit) break
    if (page.total !== undefined && offset + page.items.length >= page.total) break
  }
  return items
}

/** Resolve the agent a schedule task is bound to: create spec first, Session header after delivery. */
async function scheduleTaskAgentId(
  task: MemoryTaskScheduleTask,
  sessionAgentId: ReconcileBotMemoryTasksOptions['sessionAgentId'],
): Promise<string | undefined> {
  if (task.target.kind === 'session') {
    const sessionId = task.target.sessionId
    if (sessionId === undefined || sessionAgentId === undefined) return undefined
    try {
      return await sessionAgentId(sessionId)
    } catch {
      // An unreadable target Session cannot prove ownership.
      return undefined
    }
  }
  return task.target.create?.agentId
}

/** Inputs for {@link reconcileBotMemoryTasks}. */
export interface ReconcileBotMemoryTasksOptions {
  /** Schedule service that stores the automation tasks. */
  schedule: MemoryTaskScheduleFace
  /** Agent whose legacy per-task automations are paused. */
  bot: { readonly id: string; readonly name: string; readonly memoryPolicy: BotMemoryPolicy }
  /** Resolves the Session header agentId for an existing `session` target. */
  sessionAgentId?: (sessionId: string) => Promise<string | undefined> | string | undefined
  logger?: { warn?(message: string, error?: unknown): void }
}

/** Outcome of reconciling one bot's retired memory-task automations. */
export interface ReconcileBotMemoryTasksResult {
  /** Legacy per-task automation ids paused this pass. */
  paused: string[]
  /** Schedule task ids that failed to pause this pass. */
  failed: string[]
}

/**
 * Pause the retired per-task automation tasks bound to one bot.
 * Idempotent: only active `记忆任务:` automations are edited; guardian and
 * proactive-agent schedules are left untouched.
 * @param options - schedule service, bot, session agent lookup, and logger.
 * @returns what this pass paused or failed to pause.
 */
export async function reconcileBotMemoryTasks(options: ReconcileBotMemoryTasksOptions): Promise<ReconcileBotMemoryTasksResult> {
  const { schedule, bot } = options
  const result: ReconcileBotMemoryTasksResult = { paused: [], failed: [] }
  const warn = (message: string, error?: unknown): void => { options.logger?.warn?.(message, error) }
  const all = await listAllScheduleTasks(schedule)
  for (const entry of all) {
    if (parseMemoryTaskAutomationTaskId(entry.title) === undefined) continue
    const ownerAgentId = await scheduleTaskAgentId(entry, options.sessionAgentId)
    const nameFallback = ownerAgentId === undefined
      && parseMemoryTaskAutomationAgentName(entry.title) === bot.name
    if (ownerAgentId !== bot.id && !nameFallback) continue
    const isActive = entry.status === undefined || entry.status === 'active'
    if (!isActive) continue
    try {
      const edited = await schedule.edit({ id: entry.id, action: 'update', patch: { active: false } })
      if (edited.code !== undefined) throw new Error(`pause refused: ${edited.code}`)
      result.paused.push(entry.id)
    } catch (error) {
      result.failed.push(entry.id)
      warn(`bot-agent: legacy memory task automation '${entry.id}' not paused for '${bot.id}'`, error)
    }
  }
  return result
}

/**
 * Delete every legacy per-task automation derived from one deleted memory task.
 * @param schedule - schedule service.
 * @param taskId - deleted memory task id.
 * @param logger - optional warning sink.
 * @returns ids of the automation tasks removed.
 */
export async function deleteMemoryTaskAutomations(
  schedule: MemoryTaskScheduleFace,
  taskId: string,
  logger?: { warn?(message: string, error?: unknown): void },
): Promise<string[]> {
  const removed: string[] = []
  for (const entry of await listAllScheduleTasks(schedule)) {
    if (parseMemoryTaskAutomationTaskId(entry.title) !== taskId) continue
    try {
      const edited = await schedule.edit({ id: entry.id, action: 'delete' })
      if (edited.code !== undefined) throw new Error(`delete refused: ${edited.code}`)
      removed.push(entry.id)
    } catch (error) {
      logger?.warn?.(`bot-agent: memory task '${taskId}' automation '${entry.id}' not deleted`, error)
    }
  }
  return removed
}

/**
 * Pause every legacy memory-task automation bound to one agent (used when the
 * agent is deleted). Tasks are paused rather than deleted so no stored data is
 * lost; guardian and proactive schedules are left untouched.
 * @param schedule - schedule service.
 * @param agentId - agent whose automations are paused.
 * @param sessionAgentId - Session header agent lookup for delivered tasks.
 * @param logger - optional warning sink.
 * @returns ids of the automation tasks paused.
 */
export async function pauseBotMemoryTaskAutomations(
  schedule: MemoryTaskScheduleFace,
  agentId: string,
  sessionAgentId?: ReconcileBotMemoryTasksOptions['sessionAgentId'],
  logger?: { warn?(message: string, error?: unknown): void },
): Promise<string[]> {
  const paused: string[] = []
  for (const entry of await listAllScheduleTasks(schedule)) {
    if (parseMemoryTaskAutomationTaskId(entry.title) === undefined) continue
    if (await scheduleTaskAgentId(entry, sessionAgentId) !== agentId) continue
    const isActive = entry.status === undefined || entry.status === 'active'
    if (!isActive) continue
    try {
      const edited = await schedule.edit({ id: entry.id, action: 'update', patch: { active: false } })
      if (edited.code !== undefined) throw new Error(`pause refused: ${edited.code}`)
      paused.push(entry.id)
    } catch (error) {
      logger?.warn?.(`bot-agent: automation '${entry.id}' for deleted agent '${agentId}' not paused`, error)
    }
  }
  return paused
}
