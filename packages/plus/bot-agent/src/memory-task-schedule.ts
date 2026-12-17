/**
 * Reconciliation of a bot's bound memory tasks onto DSH schedule automation
 * tasks.
 *
 * Every schedulable memory task bound to an agent ensures one automation task
 * titled `记忆任务:<taskId> · <agent name>` in `new_once` mode, whose creation
 * spec carries `{ cwd, agentId }` so the first delivered Session binds the
 * agent and its memory tools scope to that agent's memory namespace. Existing
 * automation tasks are adopted by task id and agent binding; their prompts are
 * never overwritten by boot or policy reconciliation. Editing the memory task
 * itself passes `syncTaskId` to push the new prompt and timing to existing
 * bound automation tasks. Unbound automation tasks are paused, never deleted;
 * deleting a memory task removes its automation tasks.
 *
 * @module @sparkelf/dsh-bot-agent/memory-task-schedule
 */
import type { MemoryTaskWire, MemoryTaskTriggerWire } from './api.ts'
import type { BotMemoryPolicy } from './storage.ts'
import { MEMORY_GUARDIAN_TASK_TITLE } from './memory-guardian.ts'

/** Stable title prefix of automation tasks derived from memory tasks. */
export const MEMORY_TASK_AUTOMATION_TITLE_PREFIX = '记忆任务:'

/** Schedule's task-title cap. */
export const MEMORY_TASK_AUTOMATION_TITLE_MAX_LENGTH = 120

/** Timing accepted by the DSH schedule service for memory task automations. */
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

/** The schedule management surface memory task reconciliation uses. */
export interface MemoryTaskScheduleFace {
  list(request?: { readonly limit?: number; readonly offset?: number }): Promise<{
    readonly items: readonly MemoryTaskScheduleTask[]
    readonly total?: number
  }>
  create(request: {
    readonly title: string
    readonly prompt: string
    readonly timing: MemoryTaskScheduleTiming
    readonly target: { readonly kind: 'new_once'; readonly create: { readonly cwd: string; readonly agentId: string } }
  }): Promise<MemoryTaskScheduleTask>
  edit(request:
    | {
      readonly id: string
      readonly action: 'update'
      readonly patch: { readonly active?: boolean; readonly prompt?: string; readonly timing?: MemoryTaskScheduleTiming }
    }
    | { readonly id: string; readonly action: 'delete' }): Promise<{ readonly id?: string; readonly code?: string; readonly deleted?: boolean }>
}

/** The zone shared by memory task wall-clock triggers. */
export const MEMORY_TASK_TIME_ZONE = 'Asia/Shanghai'

/**
 * Build the stable automation title for one memory task bound to one agent.
 * @param taskId - memory task id carried verbatim after the prefix.
 * @param agentLabel - bot name appended after the separator.
 * @returns the title capped at the schedule title limit.
 */
export function memoryTaskAutomationTitle(taskId: string, agentLabel: string): string {
  const base = `${MEMORY_TASK_AUTOMATION_TITLE_PREFIX}${taskId}`
  const label = agentLabel.trim()
  const title = label === '' ? base : `${base} · ${label}`
  return title.slice(0, MEMORY_TASK_AUTOMATION_TITLE_MAX_LENGTH)
}

/**
 * Read the memory task id encoded in an automation title.
 * @param title - schedule task title.
 * @returns the task id, or undefined for tasks this package does not own.
 */
export function parseMemoryTaskAutomationTaskId(title: string): string | undefined {
  if (!title.startsWith(MEMORY_TASK_AUTOMATION_TITLE_PREFIX)) return undefined
  const rest = title.slice(MEMORY_TASK_AUTOMATION_TITLE_PREFIX.length)
  const separator = rest.indexOf(' · ')
  const taskId = (separator === -1 ? rest : rest.slice(0, separator)).trim()
  return taskId === '' ? undefined : taskId
}

/**
 * Resolve the memory task id of one automation task, including the legacy
 * guardian title adopted as the `memory-guardian` task.
 * @param title - schedule task title.
 * @returns the memory task id, or undefined when the title belongs to another owner.
 */
export function automationTaskMemoryTaskId(title: string): string | undefined {
  const parsed = parseMemoryTaskAutomationTaskId(title)
  if (parsed !== undefined) return parsed
  return title.startsWith(MEMORY_GUARDIAN_TASK_TITLE) ? 'memory-guardian' : undefined
}

/**
 * Map a memory task trigger onto schedule timing. Event triggers are driven by
 * their runtime hook and create no schedule automation.
 * @param trigger - memory task trigger.
 * @returns schedule timing, or undefined for an event trigger.
 */
export function scheduleTimingForMemoryTask(trigger: MemoryTaskTriggerWire): MemoryTaskScheduleTiming | undefined {
  switch (trigger.kind) {
    case 'daily':
      return { kind: 'daily', daily: { time: `${trigger.time}:00`, time_zone: MEMORY_TASK_TIME_ZONE } }
    case 'weekly':
      return {
        kind: 'weekly',
        weekly: { time: `${trigger.time}:00`, weekdays: [trigger.weekday], time_zone: MEMORY_TASK_TIME_ZONE },
      }
    case 'interval':
      return { kind: 'every', every_seconds: trigger.minutes * 60 }
    case 'event':
      return undefined
  }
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
  /** Agent and its memory policy. */
  bot: { readonly id: string; readonly name: string; readonly memoryPolicy: BotMemoryPolicy }
  /** Every memory task known to the deployment (built-in and user-defined). */
  tasks: readonly MemoryTaskWire[]
  /** Creation working directory carried by new automation tasks. */
  cwd: string
  /** Resolves the Session header agentId for an existing `session` target. */
  sessionAgentId?: (sessionId: string) => Promise<string | undefined> | string | undefined
  /** Sync the prompt and timing of this task id onto its existing automation tasks (a task edit). */
  syncTaskId?: string
  logger?: { warn?(message: string, error?: unknown): void }
}

/** Outcome of reconciling one bot's memory policy. */
export interface ReconcileBotMemoryTasksResult {
  /** Task ids whose automation was created. */
  created: string[]
  /** Task ids whose automation prompt/timing was synced. */
  synced: string[]
  /** Task ids whose automation was paused. */
  paused: string[]
  /** Task ids whose automation was resumed. */
  resumed: string[]
  /** Bound event-triggered task ids that create no schedule automation. */
  eventDriven: string[]
  /** Task ids whose create/edit failed this pass. */
  failed: string[]
}

/**
 * Reconcile one bot's bound memory tasks onto schedule automation tasks.
 * Idempotent: existing tasks are adopted by task id and agent binding; missing
 * tasks are created; unbound tasks are paused; task enable/proactive switches
 * drive active state. Prompts are only written on create or when `syncTaskId`
 * names the edited task.
 * @param options - schedule service, bot policy, task catalog, and cwd.
 * @returns what this pass created, synced, paused, or resumed.
 */
export async function reconcileBotMemoryTasks(options: ReconcileBotMemoryTasksOptions): Promise<ReconcileBotMemoryTasksResult> {
  const { schedule, bot, tasks } = options
  const result: ReconcileBotMemoryTasksResult = {
    created: [], synced: [], paused: [], resumed: [], eventDriven: [], failed: [],
  }
  const warn = (message: string, error?: unknown): void => { options.logger?.warn?.(message, error) }
  const all = await listAllScheduleTasks(schedule)
  const agentTasks: MemoryTaskScheduleTask[] = []
  for (const entry of all) {
    if (automationTaskMemoryTaskId(entry.title) === undefined) continue
    if (await scheduleTaskAgentId(entry, options.sessionAgentId) === bot.id) agentTasks.push(entry)
  }
  const taskById = new Map(tasks.map(task => [task.id, task]))
  const bound = bot.memoryPolicy.taskIds
    .map(id => taskById.get(id))
    .filter((task): task is MemoryTaskWire => task !== undefined)
  const schedulable = new Set<string>()

  for (const task of bound) {
    const timing = scheduleTimingForMemoryTask(task.trigger)
    if (timing === undefined) {
      result.eventDriven.push(task.id)
      continue
    }
    schedulable.add(task.id)
    const shouldActive = task.enabled && (task.kind !== 'perception' || bot.memoryPolicy.proactive)
    const entry = agentTasks.find(candidate => automationTaskMemoryTaskId(candidate.title) === task.id)
    if (entry === undefined) {
      try {
        const created = await schedule.create({
          title: memoryTaskAutomationTitle(task.id, bot.name),
          prompt: task.prompt,
          timing,
          target: { kind: 'new_once', create: { cwd: options.cwd, agentId: bot.id } },
        })
        result.created.push(task.id)
        if (!shouldActive) {
          const edited = await schedule.edit({ id: created.id, action: 'update', patch: { active: false } })
          if (edited.code !== undefined) throw new Error(`pause refused: ${edited.code}`)
          result.paused.push(task.id)
        }
      } catch (error) {
        result.failed.push(task.id)
        warn(`bot-agent: memory task '${task.id}' automation not created for '${bot.id}'`, error)
      }
      continue
    }
    const patch: { active?: boolean; prompt?: string; timing?: MemoryTaskScheduleTiming } = {}
    if (options.syncTaskId === task.id) {
      patch.prompt = task.prompt
      patch.timing = timing
      result.synced.push(task.id)
    }
    const isActive = entry.status === undefined || entry.status === 'active'
    if (isActive !== shouldActive) {
      patch.active = shouldActive
      if (shouldActive) result.resumed.push(task.id)
      else result.paused.push(task.id)
    }
    if (Object.keys(patch).length > 0) {
      try {
        const edited = await schedule.edit({ id: entry.id, action: 'update', patch })
        if (edited.code !== undefined) throw new Error(`update refused: ${edited.code}`)
      } catch (error) {
        result.failed.push(task.id)
        warn(`bot-agent: memory task '${task.id}' automation not updated for '${bot.id}'`, error)
      }
    }
  }

  for (const entry of agentTasks) {
    const taskId = automationTaskMemoryTaskId(entry.title)
    if (taskId === undefined || schedulable.has(taskId)) continue
    const isActive = entry.status === undefined || entry.status === 'active'
    if (!isActive) continue
    try {
      const edited = await schedule.edit({ id: entry.id, action: 'update', patch: { active: false } })
      if (edited.code !== undefined) throw new Error(`pause refused: ${edited.code}`)
      result.paused.push(taskId)
    } catch (error) {
      result.failed.push(taskId)
      warn(`bot-agent: unbound memory task '${taskId}' automation not paused for '${bot.id}'`, error)
    }
  }
  return result
}

/**
 * Delete every automation task derived from one deleted memory task.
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
    if (automationTaskMemoryTaskId(entry.title) !== taskId) continue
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
 * Pause every memory-task automation bound to one agent (used when the agent is
 * deleted). Tasks are paused rather than deleted so no stored data is lost.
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
    if (automationTaskMemoryTaskId(entry.title) === undefined) continue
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

/**
 * Pause legacy global `proactive:` schedules created before memory tasks became
 * per-agent. They are left in storage so user history is preserved, but no
 * longer fire alongside the per-agent automations.
 * @param schedule - schedule service.
 * @param logger - optional warning sink.
 * @returns ids of the legacy schedules paused.
 */
export async function pauseLegacyProactiveSchedules(
  schedule: MemoryTaskScheduleFace,
  logger?: { warn?(message: string, error?: unknown): void },
): Promise<string[]> {
  const paused: string[] = []
  for (const entry of await listAllScheduleTasks(schedule)) {
    if (!entry.title.startsWith('proactive:')) continue
    const isActive = entry.status === undefined || entry.status === 'active'
    if (!isActive) continue
    try {
      const edited = await schedule.edit({ id: entry.id, action: 'update', patch: { active: false } })
      if (edited.code !== undefined) throw new Error(`pause refused: ${edited.code}`)
      paused.push(entry.id)
    } catch (error) {
      logger?.warn?.(`bot-agent: legacy proactive schedule '${entry.id}' not paused`, error)
    }
  }
  return paused
}
