/** Local compile-time declarations for the public surfaces this connector consumes. */

import type { WechatKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** WeChat connect-page copy. */
    wechatConnector: WechatKey
  }
}
