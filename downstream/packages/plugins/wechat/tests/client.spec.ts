/** Browser-entry logic: whitelist request bodies and session navigation through the shell. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply } from '../src/client/index.tsx'
import type { WechatFace } from '../src/client/WechatSection.tsx'

type SlotOptions = { inject: () => WechatFace }

function mountClient(services: Record<string, unknown> = {}): WechatFace {
  const registrations: Array<{ options: SlotOptions; component: unknown }> = []
  const ctx = {
    effect: (fn: () => () => void) => fn(),
    locale: {
      register: () => () => {},
      bind: () => (key: string) => `t:${key}`,
    },
    slots: {
      inject: (_name: string, callback: () => () => void) => callback(),
      register: (options: SlotOptions, component: unknown) => {
        registrations.push({ options, component })
        return () => {}
      },
    },
    get: (name: string) => services[name],
  }
  apply(ctx as never)
  expect(registrations).toHaveLength(1)
  return registrations[0]!.options.inject()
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

describe('whitelist request bodies', () => {
  it('posts reset, setAgent, and add actions with their optional fields', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(respondOk as never)
    const face = mountClient()
    await face.whitelist('reset', 'r1@chatroom')
    await face.whitelist('setAgent', 'r1@chatroom', { agentId: 'bot-a' })
    await face.whitelist('add', 'r1@chatroom', { name: '测试群' })
    await face.whitelist('remove', 'r1@chatroom')

    const calls = fetchMock.mock.calls.map(([url, init]) => ({
      url: String(url),
      method: (init as RequestInit).method,
      headers: (init as RequestInit).headers,
      body: JSON.parse(String((init as RequestInit).body)) as unknown,
    }))
    expect(calls).toEqual([
      { url: '/api/wechat/whitelist', method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'reset', roomId: 'r1@chatroom' } },
      { url: '/api/wechat/whitelist', method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'setAgent', roomId: 'r1@chatroom', agentId: 'bot-a' } },
      { url: '/api/wechat/whitelist', method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'add', roomId: 'r1@chatroom', name: '测试群' } },
      { url: '/api/wechat/whitelist', method: 'POST', headers: { 'content-type': 'application/json' }, body: { action: 'remove', roomId: 'r1@chatroom' } },
    ])
  })
})

describe('openSession navigation', () => {
  it('refreshes the session catalog before selecting the room session', async () => {
    const order: string[] = []
    const refresh = vi.fn(async () => { order.push('refresh') })
    const open = vi.fn((sessionId: string) => { order.push(`open:${sessionId}`) })
    const face = mountClient({ sessions: { refresh }, uiWorkspace: { openSession: open } })

    await face.openSession('sess-1')

    expect(order).toEqual(['refresh', 'open:sess-1'])
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('still opens the session when the catalog refresh fails', async () => {
    const open = vi.fn()
    const face = mountClient({
      sessions: { refresh: async () => { throw new Error('catalog unavailable') } },
      uiWorkspace: { openSession: open },
    })

    await face.openSession('sess-2')

    expect(open).toHaveBeenCalledWith('sess-2')
  })

  it('opens without a sessions service when navigation is present', async () => {
    const open = vi.fn()
    const face = mountClient({ uiWorkspace: { openSession: open } })

    await face.openSession('sess-3')

    expect(open).toHaveBeenCalledWith('sess-3')
  })

  it('refuses with the localized notice when the shell exposes no navigation', async () => {
    const face = mountClient()

    await expect(face.openSession('sess-4')).rejects.toThrow('t:openSessionUnavailable')
  })
})
