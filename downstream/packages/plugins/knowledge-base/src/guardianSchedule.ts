/**
 * Per-agent memory guardian schedule task resolution.
 *
 * The legacy user-level guardian schedule is retired: bot-agent creates one
 * daily `new_once` automation task per visible agent, whose `target.create`
 * carries the agent id (before first delivery) and whose Session header carries
 * the agent id afterwards. This module reads those tasks, binds them to the
 * explicit agent id (never by title alone), and records the resolved session id
 * in the per-agent guardian binding file so recognition and routing stay cheap.
 *
 * @module @sparkelf/dsh-knowledge-base/guardian-schedule
 */
import { GUARDIAN_SESSION_TITLE, type AgentGuardianTaskRef, type GuardianSessionState, type GuardianSessionStore } from './guardianSession.ts'

/** One schedule task row as this module reads it. */
export interface GuardianScheduleTask {
  readonly id: string
  readonly title: string
  readonly target: {
    readonly kind: string
    readonly sessionId?: string
    readonly create?: {
      readonly agentId?: string
      readonly cwd?: string
      readonly agentPreset?: string
    }
  }
}

/** Schedule management surface the guardian binding sync needs. */
export interface GuardianScheduleFace {
  list(request?: { readonly limit?: number; readonly offset?: number }): Promise<{
    readonly items: readonly GuardianScheduleTask[]
    readonly total?: number
  }>
}

/** Resolve a Session header's agent id (live Agent or persistence stat). */
export type GuardianSessionAgentIdResolver = (sessionId: string) => Promise<string | undefined> | string | undefined

/** Logger seam for binding sync diagnostics. */
export interface GuardianBindingLogger {
  info?(message: string): void
  warn?(message: string): void
}

const TASK_PAGE_LIMIT = 500
const TASK_PAGE_MAX_ROWS = 10_000

/**
 * Whether a schedule title has the guardian task title format.
 *
 * @param title - schedule task title.
 * @returns true for the bare guardian title or its `· <suffix>` form.
 */
export function isGuardianTaskTitle(title: string): boolean {
  return title === GUARDIAN_SESSION_TITLE || title.startsWith(`${GUARDIAN_SESSION_TITLE} · `)
}

/** Read every schedule task across pages so an agent's guardian is never missed. */
async function listAllTasks(schedule: GuardianScheduleFace): Promise<GuardianScheduleTask[]> {
  const tasks: GuardianScheduleTask[] = []
  for (let offset = 0; offset < TASK_PAGE_MAX_ROWS; offset += TASK_PAGE_LIMIT) {
    const page = await schedule.list({ limit: TASK_PAGE_LIMIT, offset })
    tasks.push(...page.items)
    if (page.items.length < TASK_PAGE_LIMIT) break
    if (page.total !== undefined && offset + page.items.length >= page.total) break
  }
  return tasks
}

/**
 * Agent id explicitly bound to one guardian task.
 *
 * A `new_once`/`new` target names its agent in `target.create.agentId`; a
 * delivered `session` target is resolved from the Session header's agent id.
 */
async function boundAgentId(
  task: GuardianScheduleTask,
  sessionAgentId?: GuardianSessionAgentIdResolver,
): Promise<string | undefined> {
  if (task.target.kind === 'session') {
    if (task.target.sessionId === undefined || sessionAgentId === undefined) return undefined
    const value = await Promise.resolve(sessionAgentId(task.target.sessionId)).catch(() => undefined)
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
  }
  const raw = task.target.create?.agentId
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined
}

function resolvedGuardianTask(
  task: GuardianScheduleTask,
  agentId: string,
): AgentGuardianTaskRef | undefined {
  const sessionId = task.target.sessionId
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  return {
    taskId: task.id,
    sessionId,
    agentId,
    title: task.title,
    ...(task.target.create?.cwd === undefined ? {} : { cwd: task.target.create.cwd }),
    ...(task.target.create?.agentPreset === undefined ? {} : { agentPreset: task.target.create.agentPreset }),
    sessionExists: task.target.kind === 'session',
  }
}

/**
 * Find the guardian task explicitly bound to one agent.
 *
 * @param schedule - schedule service listing tasks.
 * @param agentId - source agent id to match.
 * @param sessionAgentId - resolver for delivered `session` target headers.
 * @returns the resolved task destination, or undefined when the agent has none.
 */
export async function resolveAgentGuardianTask(
  schedule: GuardianScheduleFace,
  agentId: string,
  sessionAgentId?: GuardianSessionAgentIdResolver,
): Promise<AgentGuardianTaskRef | undefined> {
  const wanted = agentId.trim()
  if (wanted === '') return undefined
  for (const task of await listAllTasks(schedule)) {
    if (!isGuardianTaskTitle(task.title)) continue
    if (await boundAgentId(task, sessionAgentId) !== wanted) continue
    const resolved = resolvedGuardianTask(task, wanted)
    if (resolved !== undefined) return resolved
  }
  return undefined
}

/**
 * List every guardian task explicitly bound to an agent.
 *
 * @param schedule - schedule service listing tasks.
 * @param sessionAgentId - resolver for delivered `session` target headers.
 * @returns bound guardian task destinations in schedule order.
 */
export async function listAgentGuardianTasks(
  schedule: GuardianScheduleFace,
  sessionAgentId?: GuardianSessionAgentIdResolver,
): Promise<AgentGuardianTaskRef[]> {
  const resolved: AgentGuardianTaskRef[] = []
  for (const task of await listAllTasks(schedule)) {
    if (!isGuardianTaskTitle(task.title)) continue
    const agentId = await boundAgentId(task, sessionAgentId)
    if (agentId === undefined) continue
    const ref = resolvedGuardianTask(task, agentId)
    if (ref !== undefined) resolved.push(ref)
  }
  return resolved
}

/**
 * Reconcile per-agent guardian binding files with the guardian schedule tasks.
 * The schedule task's target is authoritative for the bound session id; existing
 * bindings for agents without a task remain (they may be lazily created).
 *
 * @param options - binding store, owner user id, schedule service and session-agent resolver.
 * @returns the resolved guardian tasks and the number of binding files written.
 */
export async function syncAgentGuardianBindings(options: {
  store: GuardianSessionStore
  userId: string
  schedule: GuardianScheduleFace
  sessionAgentId?: GuardianSessionAgentIdResolver
  logger?: GuardianBindingLogger
}): Promise<{ tasks: AgentGuardianTaskRef[]; written: number }> {
  const tasks = await listAgentGuardianTasks(options.schedule, options.sessionAgentId)
  let written = 0
  const seenAgents = new Set<string>()
  for (const task of tasks) {
    if (seenAgents.has(task.agentId)) {
      options.logger?.warn?.(`knowledge-base: multiple memory guardian tasks bound to agent ${task.agentId}; keeping ${task.taskId}`)
      continue
    }
    seenAgents.add(task.agentId)
    const existing = await options.store.readAgent(options.userId, task.agentId).catch(() => undefined)
    if (existing !== undefined && existing.sessionId === task.sessionId && existing.title === task.title) continue
    const now = new Date().toISOString()
    const state: GuardianSessionState = {
      version: 1,
      userId: options.userId,
      agentId: task.agentId,
      sessionId: task.sessionId,
      title: task.title,
      createdAt: existing?.createdAt === undefined || existing.createdAt === '' ? now : existing.createdAt,
      updatedAt: now,
    }
    await options.store.write(state)
    written += 1
    options.logger?.info?.(`knowledge-base: guardian binding for agent ${task.agentId} -> session ${task.sessionId} (task ${task.taskId})`)
  }
  return { tasks, written }
}
