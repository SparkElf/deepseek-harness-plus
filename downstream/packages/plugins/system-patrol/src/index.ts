/**
 * System patrol: keep the memory guardian session on a usable model.
 *
 * The guardian is a long-lived session whose model is captured once when it is
 * created. If that model becomes unavailable (removed from the catalog) or keeps
 * failing requests, the guardian stalls and personal memory stops being
 * processed. This plugin patrols the guardian sessions and fails over to an
 * available model so memory work resumes without a human reopening the session.
 *
 * Two triggers, one failover path:
 * - **event**: a guardian `assistant/attempt` event records a failed model
 *   request (a successful request settles `assistant/message` instead). After a
 *   short run of failures the patrol switches the model; a success resets the
 *   run. `model/selection` events keep the patrol's view of the current model.
 * - **periodic**: a timer re-checks each guardian's model against the live
 *   catalog, catching a model that disappeared while the guardian was idle.
 *
 * Guardian identity comes from the knowledge-base public seam
 * (`memoryGuardianSessions`), never its private state files. The model switch
 * goes through `sessionController.selectModel`, the same path the model selector
 * uses, so the selection is recorded durably and the default stays in step.
 *
 * Like other session/event listeners, the patrol only schedules from inside the
 * publication window; the probe and the switch run from a timer outside it, where
 * a nested append is legal.
 *
 * @module @sparkelf/dsh-system-patrol
 */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/** Cordis plugin name. */
export const name = 'system-patrol'

/** Deployment-tunable patrol behavior. */
export interface Config {
  /** Whether the patrol runs. */
  enabled: boolean
  /** Periodic availability re-check interval. */
  intervalMs: number
  /** Consecutive failed guardian requests before an event-driven failover. */
  failureThreshold: number
  /** Preferred failover routes, tried in order before the catalog scan. */
  fallbackModels: Array<{ provider: string; model: string }>
}

/** Patrol configuration schema. */
export const Config: z<Config> = z.object({
  enabled: z.boolean().default(true),
  intervalMs: z.number().default(60_000),
  failureThreshold: z.number().default(3),
  fallbackModels: z.array(z.object({ provider: z.string(), model: z.string() })).default([]),
})

/** One provider/model/effort triple. */
export interface Selection {
  provider: string
  model: string
  reasoningEffort?: string
}

/** The `session/event` payload fields this plugin reads. */
export interface SessionEventLike {
  type?: unknown
  data?: unknown
}

/** The session fields this plugin reads. */
export interface SessionLike {
  id?: unknown
}

/** The knowledge-base guardian identity seam. */
interface GuardianSessionsFace {
  listSessionIds(): Promise<string[]>
}

/** The model-switch face (session-controller). */
interface SessionControllerFace {
  selectModel(request: { sessionId: string; provider: string; model: string; reasoningEffort?: string }): Promise<unknown>
}

/** The LLM catalog face used for availability and failover candidates. */
interface LlmFace {
  isModelInCatalog(provider: string, model: string): Promise<boolean>
  listProviders(): Array<{ id: string }>
  listModels(provider: string): Promise<Array<{ id: string }>>
}

/** The default-model face used as the guardian's initial reference selection. */
interface DefaultModelFace {
  currentSelection(): Selection
}

/** A logger with the levels the harness context provides. */
interface LoggerFace {
  info(...args: unknown[]): void
  warn(...args: unknown[]): void
}

/** The context surface this plugin uses; services are looked up, never required. */
interface HostContext {
  get(name: string): unknown
  on(name: string, listener: (session: SessionLike, event: SessionEventLike) => void): () => void
  effect(setup: () => () => void, label: string): void
  logger?: LoggerFace
}

/** Whether two selections name the same provider/model route. */
export function sameRoute(left: Selection, right: Selection): boolean {
  return left.provider === right.provider && left.model === right.model
}

/** Read a well-formed `model/selection` event payload. */
export function selectionOf(event: SessionEventLike): Selection | undefined {
  if (event.type !== 'model/selection') return undefined
  if (event.data === null || typeof event.data !== 'object' || Array.isArray(event.data)) return undefined
  const data = event.data as Record<string, unknown>
  const { provider, model, reasoningEffort } = data
  if (typeof provider !== 'string' || provider === '') return undefined
  if (typeof model !== 'string' || model === '') return undefined
  if (reasoningEffort === undefined || reasoningEffort === null) return { provider, model }
  if (typeof reasoningEffort !== 'string' || reasoningEffort === '') return undefined
  return { provider, model, reasoningEffort }
}

/** Format one selection for the log. */
function describe(selection: Selection): string {
  return `${selection.provider}/${selection.model}`
}

/**
 * Mount the patrol.
 * @param ctx - this plugin's context.
 * @param config - validated patrol configuration.
 */
export function apply(ctx: Context, config: Config): void {
  if (!config.enabled) return
  const host = ctx as unknown as Context & HostContext
  const guardians = host.get('memoryGuardianSessions') as GuardianSessionsFace | undefined
  const controller = host.get('sessionController') as SessionControllerFace | undefined
  const llm = host.get('llm') as LlmFace | undefined
  const defaultModel = host.get('agentDefaultModel') as DefaultModelFace | undefined
  if (guardians === undefined || controller === undefined || llm === undefined) {
    host.logger?.warn('system-patrol: missing memoryGuardianSessions/sessionController/llm; patrol inactive')
    return
  }

  let guardianIds = new Set<string>()
  const currentModel = new Map<string, Selection>()
  const failures = new Map<string, number>()
  const lastSwitch = new Map<string, string>()
  let probeTimer: ReturnType<typeof setTimeout> | undefined
  let probing = false

  const referenceSelection = (sessionId: string): Selection | undefined =>
    currentModel.get(sessionId) ?? defaultModel?.currentSelection()

  /** Pick an available failover route different from the current one. */
  const pickAlternative = async (current: Selection): Promise<Selection | undefined> => {
    for (const candidate of config.fallbackModels) {
      if (sameRoute(candidate, current)) continue
      try {
        if (await llm.isModelInCatalog(candidate.provider, candidate.model)) return candidate
      } catch {
        // A candidate that cannot be checked is simply not chosen.
      }
    }
    try {
      for (const provider of llm.listProviders()) {
        const models = await llm.listModels(provider.id)
        for (const model of models) {
          if (provider.id === current.provider && model.id === current.model) continue
          if (await llm.isModelInCatalog(provider.id, model.id)) return { provider: provider.id, model: model.id }
        }
      }
    } catch (error) {
      host.logger?.warn('system-patrol: catalog scan for a failover model failed', error)
    }
    return undefined
  }

  /** Switch one guardian to an available model; runs outside the publication window. */
  const failover = async (sessionId: string, current: Selection): Promise<void> => {
    const alternative = await pickAlternative(current)
    if (alternative === undefined) {
      host.logger?.warn(`system-patrol: no available failover model for guardian ${sessionId} (on ${describe(current)})`)
      return
    }
    const key = describe(alternative)
    if (lastSwitch.get(sessionId) === key) return
    try {
      await controller.selectModel({ sessionId, provider: alternative.provider, model: alternative.model })
      currentModel.set(sessionId, alternative)
      failures.set(sessionId, 0)
      lastSwitch.set(sessionId, key)
      host.logger?.info(`system-patrol: guardian ${sessionId} model ${describe(current)} -> ${key}`)
    } catch (error) {
      host.logger?.warn(`system-patrol: model switch failed for guardian ${sessionId}`, error)
    }
  }

  /** Probe every guardian: fail over a model that is unavailable or repeatedly failing. */
  const probe = async (): Promise<void> => {
    if (probing) return
    probing = true
    try {
      guardianIds = new Set(await guardians.listSessionIds())
      for (const sessionId of guardianIds) {
        const current = referenceSelection(sessionId)
        if (current === undefined) continue
        let available = false
        try {
          available = await llm.isModelInCatalog(current.provider, current.model)
        } catch {
          available = false
        }
        const failing = (failures.get(sessionId) ?? 0) >= config.failureThreshold
        if (!available || failing) await failover(sessionId, current)
      }
    } catch (error) {
      host.logger?.warn('system-patrol: guardian probe failed', error)
    } finally {
      probing = false
    }
  }

  /** Debounce a probe so it runs outside the session/event publication window. */
  const scheduleProbe = (): void => {
    if (probeTimer !== undefined) return
    probeTimer = setTimeout(() => {
      probeTimer = undefined
      void probe()
    }, 250)
  }

  const onSessionEvent = (session: SessionLike, event: SessionEventLike): void => {
    const sessionId = typeof session.id === 'string' ? session.id : undefined
    if (sessionId === undefined || !guardianIds.has(sessionId)) return
    const selection = selectionOf(event)
    if (selection !== undefined) {
      currentModel.set(sessionId, selection)
      lastSwitch.delete(sessionId)
      return
    }
    if (event.type === 'assistant/message') {
      failures.set(sessionId, 0)
      return
    }
    if (event.type === 'assistant/attempt') {
      failures.set(sessionId, (failures.get(sessionId) ?? 0) + 1)
      scheduleProbe()
    }
  }

  ctx.effect(() => {
    const off = host.on('session/event', onSessionEvent)
    const interval = setInterval(() => { void probe() }, config.intervalMs)
    void probe()
    return () => {
      off()
      clearInterval(interval)
      if (probeTimer !== undefined) {
        clearTimeout(probeTimer)
        probeTimer = undefined
      }
    }
  }, 'system-patrol: keep guardian sessions on a usable model')
}
