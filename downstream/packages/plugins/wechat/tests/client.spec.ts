/** Browser-entry logic: whitelist request bodies and session navigation through the shell. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply } from '../src/client/index.tsx'
import type { WechatFace } from '../src/client/WechatSection.tsx'
import { buildAgentOptions, buildPresetOptions, isValidEndpoint, shortSessionId } from '../src/client/choices.ts'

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

describe('agent and preset list loading', () => {
  it('reads the bot-agent list route and keeps hidden/builtin markers', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        bots: [
          { id: 'bot-super', name: '超级助手', hidden: false, builtin: true },
          { id: 'bot-probe', name: '', hidden: true, builtin: false },
          { id: '', name: 'missing id' },
        ],
      }),
      text: async () => '',
    } as never)
    const face = mountClient()

    const agents = await face.loadAgents()

    expect(agents).toEqual([
      { id: 'bot-super', name: '超级助手', builtin: true },
      { id: 'bot-probe', name: 'bot-probe', hidden: true },
    ])
    expect(fetchMock).toHaveBeenCalledWith('/bot-agent/api/list', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
  })

  it('rejects when the bot-agent route is unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
      text: async () => '',
    } as never)
    const face = mountClient()

    await expect(face.loadAgents()).rejects.toThrow('HTTP 404')
  })

  it('loads the agent preset roster from the client remote namespace', async () => {
    const list = vi.fn(async () => ({
      ok: true,
      value: {
        presets: [
          { id: 'standard', name: '标准', isDefault: true },
          { id: 'bot-super', name: '超级助手' },
          { id: 'broken', name: '坏的', broken: 'missing module' },
        ],
      },
    }))
    const face = mountClient({ 'remote.agentPresets': { list } })

    const presets = await face.loadPresets()

    expect(presets).toEqual([
      { id: 'standard', name: '标准', isDefault: true },
      { id: 'bot-super', name: '超级助手' },
      { id: 'broken', name: '坏的', broken: 'missing module' },
    ])
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('rejects preset loading when the remote namespace or call fails', async () => {
    const missing = mountClient()
    await expect(missing.loadPresets()).rejects.toThrow('agent preset list is unavailable')

    const failed = mountClient({
      'remote.agentPresets': { list: async () => ({ ok: false, error: { message: 'preset service down' } }) },
    })
    await expect(failed.loadPresets()).rejects.toThrow('preset service down')
  })
})

describe('agent and preset select options', () => {
  const agents = [
    { id: 'bot-super', name: '超级助手', builtin: true },
    { id: 'bot-probe', name: '', hidden: true },
    { id: 'bot-team', name: ' 群助手 ' },
  ]

  it('lists visible agents by name and keeps an unknown stored id selectable', () => {
    expect(buildAgentOptions(agents, 'bot-super', id => `missing:${id}`)).toEqual([
      { value: 'bot-super', label: '超级助手' },
      { value: 'bot-team', label: '群助手' },
    ])
    expect(buildAgentOptions(agents, 'bot-old', id => `missing:${id}`)).toEqual([
      { value: 'bot-super', label: '超级助手' },
      { value: 'bot-team', label: '群助手' },
      { value: 'bot-old', label: 'missing:bot-old' },
    ])
  })

  it('drops broken and bot presets but preserves a stored legacy value', () => {
    const presets = [
      { id: 'standard', name: '标准预设' },
      { id: 'bot-super', name: '超级助手' },
      { id: 'broken', name: '坏的', broken: 'missing module' },
    ]
    expect(buildPresetOptions(presets, agents, '', id => `missing:${id}`)).toEqual([
      { value: 'standard', label: '标准预设' },
    ])
    expect(buildPresetOptions(presets, agents, 'bot-super', id => `missing:${id}`)).toEqual([
      { value: 'standard', label: '标准预设' },
      { value: 'bot-super', label: 'missing:bot-super' },
    ])
    expect(buildPresetOptions(presets, agents, 'legacy-x', id => `missing:${id}`)).toEqual([
      { value: 'standard', label: '标准预设' },
      { value: 'legacy-x', label: 'missing:legacy-x' },
    ])
  })
})

describe('connect-page validation and display helpers', () => {
  it('accepts an empty endpoint or an absolute http(s) URL', () => {
    expect(isValidEndpoint('')).toBe(true)
    expect(isValidEndpoint('  ')).toBe(true)
    expect(isValidEndpoint(' http://127.0.0.1:8765 ')).toBe(true)
    expect(isValidEndpoint('https://bridge.example/base')).toBe(true)
    expect(isValidEndpoint('127.0.0.1:8765')).toBe(false)
    expect(isValidEndpoint('ftp://bridge.example')).toBe(false)
    expect(isValidEndpoint('not a url')).toBe(false)
  })

  it('shortens long session ids while keeping short ids intact', () => {
    expect(shortSessionId('session-1')).toBe('session-1')
    expect(shortSessionId('123456789012')).toBe('123456789012')
    expect(shortSessionId('1234567890123')).toBe('12345678…')
  })
})
