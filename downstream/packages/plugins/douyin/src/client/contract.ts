/** Local compile-time declarations for the public surfaces this connector consumes. */

import type { DouyinLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Douyin connect-page copy. */
    douyinConnector: DouyinLocaleKey
  }
}