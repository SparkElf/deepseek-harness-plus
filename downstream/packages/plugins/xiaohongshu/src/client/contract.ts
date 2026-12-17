/** Local compile-time declarations for the public surfaces this connector consumes. */

import type { XhsLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Xiaohongshu connect-page copy. */
    xiaohongshuConnector: XhsLocaleKey
  }
}