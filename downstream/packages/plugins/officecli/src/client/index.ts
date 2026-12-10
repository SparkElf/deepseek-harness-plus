/**
 * Client half of the OfficeCLI plugin.
 *
 * Contributes one surface: a Settings section holding the HTML data-report
 * preference. There is no sidebar entry — the feature is a skill plus one
 * toggle, and a navigation entry would promise a page with nothing else on it.
 *
 * The namespace is its own (`settingsOfficecli`), so this section cannot collide
 * with the knowledge base's or document recognition's entries beside it. Unlike
 * those operator surfaces, this one is a personal preference: every reader sees
 * it, with no role gate.
 *
 * @module @sparkelf/dsh-officecli/client
 */

import type {} from './contract.ts'
import { OfficeReportSettingsSection } from './SettingsSection.tsx'
import type { OfficeReportSettingsInjected } from './SettingsSection.tsx'
import type { OfficeClientContext } from './context.ts'
import { en, zh } from './locales.ts'

/** Locale namespace this plugin owns. */
const NS = 'settingsOfficecli'

/** Settings entry id; also the `id` the section registers under. */
const SECTION_ID = 'officecli'

/**
 * Rank places this section after the other capability sections.
 *
 * The knowledge base uses 35 and document recognition 36, so this one follows
 * them. The value orders the Settings navigation, not a priority.
 */
const SECTION_ORDER = 37

/** Services the browser half needs to contribute a Settings section. */
export const inject = ['slots', 'locale']

/**
 * Register the Office data-report Settings section.
 * @param ctx - the DSH client context carrying the slot and locale registries.
 */
export function apply(ctx: OfficeClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-officecli: dictionaries')

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: SECTION_ID,
    order: SECTION_ORDER,
    label: () => ctx.locale.bind(NS)('nav'),
    locale: NS,
    inject: (): OfficeReportSettingsInjected => ({ t: ctx.locale.bind(NS) }),
  }, OfficeReportSettingsSection))
}
