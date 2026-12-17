/** Browser-entry logic: slot registration, route calls, and dictionary parity. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply } from '../src/client/index.tsx'
import type { XiaohongshuFace } from '../src/client/XiaohongshuSection.tsx'
import { en, zh } from '../src/client/locales.ts'

type SlotOptions = { inject: () => XiaohongshuFace; locale?: string; name?: string; key?: string }

function mountClient(): { face: XiaohongshuFace; slot: SlotOptions; locale: { ns: string; dictionaries: { zh: Record<string, string>; en: Record<string, string> } } } {
  const registrations: Array<{ options: SlotOptions; component: unknown }> = []
  let locale = { ns: '', dictionaries: { zh: {} as Record<string, string>, en: {} as Record<string, string> } }
  const ctx = {
    effect: (fn: () => () => void) => fn(),
    locale: {
      register: (ns: string, dictionaries: { zh: Record<string, string>; en: Record<string, string> }) => {
        locale = { ns, dictionaries }
        return () => {}
      },
      bind: () => (key: string) => `t:${key}`,
    },
    slots: {
      inject: (_name: string, callback: () => () => void) => callback(),
      register: (options: SlotOptions, component: unknown) => {
        registrations.push({ options, component })
        return () => {}
      },
    },
  }
  apply(ctx as never)
  expect(registrations).toHaveLength(1)
  return { face: registrations[0]!.options.inject(), slot: registrations[0]!.options, locale }
}

const respondOk = {
  ok: true,
  status: 200,
  json: async () => ({ ok: true }),
  text: async () => '',
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('slot and dictionary registration', () => {
  it('registers the connect-page section and matching zh/en dictionaries', () => {
    const { slot, locale } = mountClient()
    expect(slot.name).toBe('plugins.bundle.config')
    expect(slot.key).toBe('@sparkelf/dsh-xiaohongshu')
    expect(slot.locale).toBe('xiaohongshuConnector')
    expect(locale.ns).toBe('xiaohongshuConnector')
    expect(Object.keys(locale.dictionaries.en).sort()).toEqual(Object.keys(locale.dictionaries.zh).sort())
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  })
})

describe('host route calls', () => {
  it('calls status, config, QR create, QR poll, and logout endpoints with their bodies', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(respondOk as never)
    const { face } = mountClient()

    await face.loadStatus()
    await face.setEnabled(false)
    await face.createQr()
    await face.pollQr('qr-1', 'code-1')
    await face.logout()

    const calls = fetchMock.mock.calls.map(([url, init]) => ({
      url: String(url),
      method: (init as RequestInit).method ?? 'GET',
      headers: (init as RequestInit).headers,
      body: (init as RequestInit).body === undefined ? undefined : JSON.parse(String((init as RequestInit).body)) as unknown,
    }))
    expect(calls).toEqual([
      { url: '/api/xiaohongshu/status', method: 'GET', headers: { 'content-type': 'application/json' }, body: undefined },
      { url: '/api/xiaohongshu/config', method: 'POST', headers: { 'content-type': 'application/json' }, body: { enabled: false } },
      { url: '/api/xiaohongshu/login/qr', method: 'POST', headers: { 'content-type': 'application/json' }, body: {} },
      { url: '/api/xiaohongshu/login/qr/poll', method: 'POST', headers: { 'content-type': 'application/json' }, body: { qrId: 'qr-1', code: 'code-1' } },
      { url: '/api/xiaohongshu/logout', method: 'POST', headers: { 'content-type': 'application/json' }, body: {} },
    ])
  })

  it('surfaces the Host error message and falls back to the HTTP status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: '小红书连接器已停用' }),
      text: async () => '',
    } as never)
    const { face } = mountClient()
    await expect(face.createQr()).rejects.toThrow('小红书连接器已停用')

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
      text: async () => '',
    } as never)
    await expect(face.loadStatus()).rejects.toThrow('HTTP 500')
  })
})