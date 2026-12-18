/**
 * Browser half: registers the Douyin connect-page section into the bundle
 * page's config slot and the section dictionary. All Host reads/writes go
 * through the plugin's own authenticated /api/douyin routes.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from './contract.ts'
import { DouyinSection, type DouyinFace, type DouyinLiveStatusView, type DouyinStatusView } from './DouyinSection.tsx'
import { en, zh } from './locales.ts'

const LOCALE_NS = 'douyinConnector' as const
const PACKAGE_NAME = '@sparkelf/dsh-douyin'

/** Read one JSON route, throwing with the Host error message on failure. */
async function readJson<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(path, {
    method: init?.method ?? 'GET',
    headers: { 'content-type': 'application/json' },
    ...init?.body === undefined ? {} : { body: JSON.stringify(init.body) },
  })
  const value: unknown = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = typeof value === 'object' && value !== null && 'error' in value ? String((value as { error: unknown }).error) : `HTTP ${String(response.status)}`
    throw new Error(message)
  }
  return value as T
}

/** Services required by the browser plugin fiber. */
export const inject = ['slots', 'locale']

/** Register all browser contributions owned by the Douyin connector. */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(LOCALE_NS, { zh, en }), 'dsh-douyin: dictionaries')
  const face: DouyinFace = {
    loadStatus: () => readJson<DouyinStatusView>('/api/douyin/status'),
    setEnabled: enabled => readJson<DouyinStatusView>('/api/douyin/config', { method: 'POST', body: { enabled } }),
    importCookies: cookies => readJson<DouyinLiveStatusView>('/api/douyin/login/import', { method: 'POST', body: { cookies } }),
    logout: () => readJson<DouyinStatusView>('/api/douyin/logout', { method: 'POST', body: {} }),
  }
  ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
    name: 'plugins.bundle.config',
    key: PACKAGE_NAME,
    locale: LOCALE_NS,
    inject: () => face,
  }, DouyinSection)), 'dsh-douyin: connect-page section')
}