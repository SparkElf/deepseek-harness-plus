/** Register the proactive master-switch row in General settings and its dictionaries. */
import type { Context } from '@deepseek-ai/cordis'
// Type-only: the ctx.locale merge and dictionary registration.
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the ctx.configForms merge and the settings slot declarations.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: the slot registry's renderer binding.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: the LocaleNamespaceMap this plugin augments.
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { SettingsRow, type ProactiveSettings, type SettingsRowInjected } from './SettingsRow.tsx'
import { de, en, es, fr, ja, pt, ru, zh, type ProactiveToggleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { proactiveToggle: ProactiveToggleKey }
}

/** Host entry whose `enabled` field the General settings row edits. */
const SETTINGS_NAMESPACE = 'proactive'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale', 'configForms']

/**
 * Register the switch row while the Host serves the proactive namespace.
 * @param ctx - Client plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register('proactiveToggle', { en, zh, ja, es, fr, de, ru, pt }), 'proactive-toggle: locale')
  const form = ctx.configForms.get<ProactiveSettings>(SETTINGS_NAMESPACE)
  ctx.effect(() => ctx.configForms.whileServed([SETTINGS_NAMESPACE], () => ctx.slots.inject('settings.general.item', () =>
    ctx.slots.register({
      name: 'settings.general.item', id: 'proactive-toggle', order: 20, locale: 'proactiveToggle',
      inject: (): SettingsRowInjected => ({ hooks: { proactiveSettings: form }, setEnabled: enabled => form.set('enabled', enabled) }),
    }, SettingsRow))), 'proactive-toggle: settings row')
}
