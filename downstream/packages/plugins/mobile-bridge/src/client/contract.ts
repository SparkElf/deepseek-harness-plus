/** Local compile-time declarations for the public Slots consumed by this external plugin. */

import type { SettingsMobileBridgeKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /**
     * Additive options rendered after the official Remote connection panel.
     * Mobile Bridge contributes its tunnel and paired-device card here instead of
     * a standalone settings menu; the slot is declared by the base
     * remote-connection plugin, and this local declaration only types the owner
     * close action the card receives.
     */
    'settings.remoteConnection.extensions': {
      kind: 'list'
      scope: 'root'
      owner: { close: () => void }
    }
    /** Global overlay used for the phone revocation notice. */
    'shell.overlay': { kind: 'list'; scope: 'root' }
  }

  interface LocaleNamespaceMap {
    /** Mobile Bridge settings copy. */
    settingsMobileBridge: SettingsMobileBridgeKey
  }
}