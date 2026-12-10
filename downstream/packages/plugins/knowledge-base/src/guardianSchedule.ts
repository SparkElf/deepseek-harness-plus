import { GUARDIAN_SESSION_TITLE, GuardianSessionStore } from './guardianSession.ts'

/** Schedule surface the guardian binding reconciliation needs (host `schedule` service). */
export interface GuardianScheduleFace {
  list(request?: { limit?: number }): Promise<{ items: Array<{ id: string; title: string; target: { kind: string; sessionId?: string } }> }>
  create(request: {
    title: string
    prompt: string
    timing: { kind: 'daily'; daily: { time: string; time_zone: string } }
    target: { kind: 'new_once'; create: { cwd: string } } | { kind: 'session'; sessionId: string }
  }): Promise<{ id: string; target: { kind: string; sessionId?: string } }>
  edit(request: {
    id: string
    action: 'update'
    patch: { target: { kind: 'session'; sessionId: string } }
  }): Promise<{ id?: string; code?: string; target?: { kind: string; sessionId?: string } }>
  run(request: { id: string }): Promise<unknown>
}

export interface GuardianBindingDeps {
  store: GuardianSessionStore
  userId: string
  schedule: GuardianScheduleFace
  cwd: string
  prompt: string
  logger?: { info?: (message: string) => void; warn?: (message: string) => void }
}

export interface GuardianBindingResult {
  taskId: string
  sessionId: string
  /** `session` target: the session already exists; `new_once`: reserved, first delivery creates it. */
  sessionExists: boolean
  action: 'consistent' | 'retargeted' | 'adopted' | 'created'
}

const GUARDIAN_TIMING = { kind: 'daily', daily: { time: '03:00:00', time_zone: 'Asia/Shanghai' } } as const

/**
 * Reconcile the dream schedule target with the durable guardian binding.
 * guardian.json is the authority: the schedule target follows it through the
 * scheduler's own edit API, and an orphaned schedule target never overwrites
 * the binding. Only a missing/corrupt guardian.json falls back to the schedule
 * target, and that adoption is audited. Every outcome leaves a startup log.
 */
export async function reconcileGuardianScheduleBinding(deps: GuardianBindingDeps): Promise<GuardianBindingResult> {
  const prior = await deps.store.read(deps.userId).catch(() => undefined)
  const existing = (await deps.schedule.list({ limit: 200 })).items
    .find(item => item.title === GUARDIAN_SESSION_TITLE && item.target.sessionId !== undefined)
  if (prior !== undefined) {
    const sessionId = prior.sessionId
    if (existing === undefined) {
      const entry = await deps.schedule.create({
        title: GUARDIAN_SESSION_TITLE,
        prompt: deps.prompt,
        timing: GUARDIAN_TIMING,
        target: { kind: 'session', sessionId },
      })
      deps.logger?.info?.(`knowledge-base: guardian schedule ${entry.id} created following guardian.json binding ${sessionId}`)
      return { taskId: entry.id, sessionId, sessionExists: true, action: 'created' }
    }
    if (existing.target.sessionId !== sessionId) {
      const edited = await deps.schedule.edit({
        id: existing.id,
        action: 'update',
        patch: { target: { kind: 'session', sessionId } },
      })
      if (edited.code !== undefined) throw new Error(`guardian schedule retarget refused: ${edited.code}`)
      deps.logger?.info?.(`knowledge-base: guardian schedule ${existing.id} target ${existing.target.sessionId} -> ${sessionId}; guardian.json authoritative and unchanged`)
      return { taskId: existing.id, sessionId, sessionExists: true, action: 'retargeted' }
    }
    deps.logger?.info?.(`knowledge-base: guardian binding consistent (session ${sessionId}, schedule ${existing.id}); no writes`)
    // A matching `new_once` reservation still needs its first delivery.
    return { taskId: existing.id, sessionId, sessionExists: existing.target.kind === 'session', action: 'consistent' }
  }
  // guardian.json missing or corrupt: adopt the schedule target and audit it.
  let taskId: string
  let sessionId: string
  let sessionExists: boolean
  if (existing !== undefined && existing.target.sessionId !== undefined) {
    taskId = existing.id
    sessionId = existing.target.sessionId
    // A `session` target means the new_once session was already delivered and
    // exists; `new_once` means it is reserved but not yet created.
    sessionExists = existing.target.kind === 'session'
  } else {
    const entry = await deps.schedule.create({
      title: GUARDIAN_SESSION_TITLE,
      prompt: deps.prompt,
      timing: GUARDIAN_TIMING,
      target: { kind: 'new_once', create: { cwd: deps.cwd } },
    })
    taskId = entry.id
    if (entry.target.sessionId === undefined) throw new Error('schedule new_once did not reserve a session id')
    sessionId = entry.target.sessionId
    sessionExists = false
  }
  const now = new Date().toISOString()
  await deps.store.write({ version: 1, userId: deps.userId, sessionId, title: GUARDIAN_SESSION_TITLE, createdAt: now, updatedAt: now })
  deps.logger?.warn?.(`knowledge-base: guardian.json missing or corrupt; adopted schedule ${taskId} target ${sessionId} as the guardian binding (fallback audit)`)
  return { taskId, sessionId, sessionExists, action: 'adopted' }
}
