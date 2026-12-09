/** One accepted switch value applied through the proactive package's executor, or the schedule-only fallback. */
import type { Context } from '@deepseek-ai/cordis'
// Type-only: the schedule service's Context merge and task types.
import type {} from '@deepseek-ai/dsh-schedule'
import { writeFallbackSummary } from './summary.ts'

/** Title prefix every proactive schedule carries; guardian and ordinary tasks never match it. */
export const PROACTIVE_SCHEDULE_PREFIX = 'proactive:'

/** The proactive package's linkage executor, consumed structurally while its service is mounted. */
export interface ProactiveAgentExecutor {
  /**
   * Apply one switch value across schedules, the bundled skill, perception gating, and the toggle summary.
   * @param enabled - the accepted master switch value.
   * @returns what changed; idempotent for a repeated value.
   */
  applyEnabled(enabled: boolean): Promise<{ changed: boolean; paused: string[]; resumed: string[]; skillEnabled: boolean }>
}

/** Tasks one fallback pass paused or resumed. */
export interface FallbackOutcome {
  /** Ids of proactive tasks paused by this pass. */
  paused: string[]
  /** Ids of proactive tasks resumed by this pass. */
  resumed: string[]
}

/**
 * Apply one accepted switch value: the proactive package's executor when mounted, otherwise pause/resume
 * the prefixed schedules and record the change. Skill and perception gating always read the settings key
 * in their owning packages, so the fallback never touches them.
 * @param ctx - Plugin context.
 * @param enabled - the accepted master switch value.
 */
export async function applyLinkage(ctx: Context, enabled: boolean): Promise<void> {
  const executor: unknown = ctx.get('proactiveAgent')
  if (isExecutor(executor)) {
    await executor.applyEnabled(enabled)
    return
  }
  const outcome = await fallbackSchedules(ctx, enabled)
  if (outcome.paused.length > 0 || outcome.resumed.length > 0) {
    await writeFallbackSummary(enabled, outcome)
  }
}

/** Whether a mounted service exposes the executor call this plugin consumes. */
function isExecutor(value: unknown): value is ProactiveAgentExecutor {
  return typeof value === 'object' && value !== null
    && typeof (value as ProactiveAgentExecutor).applyEnabled === 'function'
}

/**
 * Pause or resume every proactive schedule, leaving guardian and ordinary tasks untouched.
 * @param ctx - Plugin context.
 * @param enabled - the accepted master switch value.
 * @returns the ids this pass changed; a refused edit is logged and skipped.
 */
export async function fallbackSchedules(ctx: Context, enabled: boolean): Promise<FallbackOutcome> {
  const outcome: FallbackOutcome = { paused: [], resumed: [] }
  const schedule = ctx.get('schedule')
  if (schedule === undefined) return outcome
  for (const task of await schedule.catalog()) {
    if (!task.title.startsWith(PROACTIVE_SCHEDULE_PREFIX)) continue
    const changeable = enabled ? task.status === 'paused' : task.status === 'active'
    if (!changeable) continue
    const result = await schedule.edit({ id: task.id, action: 'update', patch: { active: enabled } })
    if ('code' in result) {
      ctx.logger.warn('proactive-toggle: schedule %s refused the %s patch: %s', task.id, enabled ? 'resume' : 'pause', result.code)
      continue
    }
    ;(enabled ? outcome.resumed : outcome.paused).push(task.id)
  }
  return outcome
}
