/** Local compile-time declarations for the public surfaces this connector consumes. */

import type { BiliLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Bilibili connect-page copy. */
    bilibiliConnector: BiliLocaleKey
  }
}
