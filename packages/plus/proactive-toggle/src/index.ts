/** General settings master switch for the proactive agent: the live `proactive.enabled` field and its linkage. */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
// Type-only: the Loader's `loader/volatile-update` event.
import type {} from '@deepseek-ai/cordis-plugin-loader'
// Type-only: the settings service's `configure` presentation policy.
import type {} from '@deepseek-ai/dsh-settings'
import { applyLinkage } from './linkage.ts'

/** Stable cordis plugin name. */
export const name = 'proactive-toggle'

/** Live master switch edited by the General settings row. */
export interface Config {
  /**
   * Whether proactive automation runs; Settings → General edits it. Off pauses the proactive schedules,
   * disables the proactive-agent skill, and stops proactive-perception writes and recall; ordinary memory,
   * the memory guardian, and everyday recall are unaffected. Defaults to `true`.
   */
  enabled: Volatile<boolean>
}

/** Live master switch schema; the profile entry id `proactive` names the settings namespace. */
export const Config = Schema.object({
  enabled: Schema.boolean().default(true).volatile(),
})

/**
 * Follow the live switch and apply its linkage once per accepted change.
 * @param ctx - Plugin context.
 * @param config - Validated live switch values.
 */
export function apply(ctx: Context, config: Config): void {
  // The General settings row is the editing surface; keep this entry off the generated plugin pages.
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
  let applied = config.enabled.get()
  ctx.on('loader/volatile-update', () => {
    const enabled = config.enabled.get()
    if (enabled === applied) return
    applied = enabled
    void applyLinkage(ctx, enabled).catch((error: unknown) => {
      ctx.logger.error('proactive-toggle: linkage for enabled=%s failed: %s', String(enabled), String(error))
    })
  })
}
