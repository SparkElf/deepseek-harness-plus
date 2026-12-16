/**
 * Browser half: registers the connect-page section into the bundle page's
 * config slot and the section dictionary. All Host reads/writes go through the
 * plugin's own authenticated /api/wechat routes.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from './contract.ts'
import { WechatSection, type ConfigView, type GroupRow, type StatusView, type WechatFace } from './WechatSection.tsx'
import { en, zh } from './locales.ts'

const LOCALE_NS = 'wechatConnector' as const
const PACKAGE_NAME = '@sparkelf/dsh-wechat'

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

/** Register all browser contributions owned by the WeChat connector. */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(LOCALE_NS, { zh, en }), 'dsh-wechat: dictionaries')
  const t = ctx.locale.bind(LOCALE_NS)

  const face: WechatFace = {
    loadStatus: () => readJson<StatusView>('/api/wechat/status'),
    loadConfig: () => readJson<ConfigView>('/api/wechat/config'),
    saveConfig: patch => readJson<ConfigView>('/api/wechat/config', { method: 'POST', body: patch }),
    loadGroups: () => readJson<{ serviceAvailable: boolean; groups: GroupRow[] }>('/api/wechat/groups'),
    whitelist: async (action, roomId, patch) => {
      await readJson<{ ok: boolean }>('/api/wechat/whitelist', { method: 'POST', body: { action, roomId, ...patch } })
    },
    openSession: async (sessionId) => {
      const sessions = ctx.get('sessions') as { refresh?: () => Promise<void> } | undefined
      await sessions?.refresh?.().catch(() => { /* catalog refresh is best-effort; navigation reports an unknown id itself */ })
      const navigation = ctx.get('uiWorkspace') as { openSession?: (sessionId: string) => void } | undefined
      if (navigation?.openSession === undefined) throw new Error(t('openSessionUnavailable'))
      navigation.openSession(sessionId)
    },
    loadQr: () => readJson<{ qrBase64: string }>('/api/wechat/qr'),
    kill: async enabled => {
      await readJson<{ ok: boolean }>('/api/wechat/kill', { method: 'POST', body: { enabled } })
    },
  }

  ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
    name: 'plugins.bundle.config',
    key: PACKAGE_NAME,
    locale: LOCALE_NS,
    inject: () => face,
  }, WechatSection)), 'dsh-wechat: connect-page section')
}
