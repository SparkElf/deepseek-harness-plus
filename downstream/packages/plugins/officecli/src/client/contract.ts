/**
 * Compile-time declarations for the public slots this plugin consumes.
 *
 * `SlotMap` and `LocaleNamespaceMap` are declaration-merged by every plugin that
 * occupies a slot, so the entry a plugin contributes is also the type its
 * registration is checked against.
 *
 * @module @sparkelf/dsh-officecli/client/contract
 */

import type { SettingsOfficecliKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /**
     * One section of the Settings page.
     *
     * `list` = any number of sections share the page; `root` = the page belongs to
     * no Session, which is why it may not read session state.
     */
    'settings.section': {
      kind: 'list'
      scope: 'root'
      owner: { close: () => void }
    }
  }

  interface LocaleNamespaceMap {
    /** Office HTML data-report settings copy. */
    settingsOfficecli: SettingsOfficecliKey
  }
}
