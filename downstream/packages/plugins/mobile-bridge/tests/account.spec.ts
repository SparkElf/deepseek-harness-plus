/**
 * The Mobile Bridge connector account: the display mapping and the operation lifecycle over the relay tunnel.
 * The tunnel is the stubbed boundary through the plugin's read/subscribe/connect/disconnect callbacks; the
 * assertions drive the same publications the plugin's status projection emits.
 */
import { describe, expect, it, vi } from 'vitest'
import { COPY, MobileBridgeAccount, NOTICES, present, type MobileBridgeAccountState, type MobileBridgeAccountView } from '../src/account.ts'

interface FakeTunnel {
  account: MobileBridgeAccount
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
  /** Publish a new tunnel state to the account's subscription, as the plugin's status projection does. */
  publish: (next: Partial<MobileBridgeAccountState>) => void
  subscriptions: () => number
}

function tunnel(initial: Partial<MobileBridgeAccountState> = {}): FakeTunnel {
  let state: MobileBridgeAccountState = {
    connected: false, connecting: false, serverUrl: 'https://relay.example', deviceCount: 0, onlineCount: 0, ...initial,
  }
  const listeners = new Set<() => void>()
  const connect = vi.fn(() => { state = { ...state, connecting: true } })
  const disconnect = vi.fn(() => { state = { ...state, connected: false, connecting: false } })
  const account = new MobileBridgeAccount({
    read: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    connect,
    disconnect,
  })
  return {
    account, connect, disconnect,
    publish: (next) => {
      state = { ...state, ...next }
      for (const listener of listeners) listener()
    },
    subscriptions: () => listeners.size,
  }
}

function view(overrides: Partial<MobileBridgeAccountState> = {}, rest: Partial<MobileBridgeAccountView> = {}): MobileBridgeAccountView {
  return {
    account: { connected: false, connecting: false, serverUrl: 'https://relay.example', deviceCount: 0, onlineCount: 0, ...overrides },
    ...rest,
  }
}

describe('present', () => {
  it('shows Connect on a closed tunnel and carries the connect command for the activation prompt', () => {
    const display = present(view())
    expect(display.phase).toBe('disconnected')
    expect(display.buttons).toHaveLength(1)
    expect(display.buttons[0]?.command).toEqual({ kind: 'start', operation: 'connect' })
    expect(display.connect).toEqual({ kind: 'start', operation: 'connect' })
  })

  it('shows Disconnect with a confirmation and the relay and paired-device notes on a connected tunnel', () => {
    const display = present(view({ connected: true, deviceCount: 2, onlineCount: 1 }))
    expect(display.phase).toBe('connected')
    expect(display.buttons[0]?.command).toEqual({ kind: 'start', operation: 'disconnect' })
    expect(display.buttons[0]?.confirm?.label).toEqual({ en: 'Disconnect', zh: '断开' })
    expect(display.notes.map(note => note.text)).toEqual([
      { en: 'Relay: https://relay.example', zh: '中继：https://relay.example' },
      { en: '2 paired phones, 1 online', zh: '已配对手机 2 台，在线 1 台' },
    ])
  })

  it('names one paired phone in the singular and reports an empty pairing list', () => {
    expect(present(view({ connected: true, deviceCount: 1, onlineCount: 1 })).notes[1]?.text)
      .toEqual({ en: '1 paired phone, 1 online', zh: '已配对手机 1 台，在线 1 台' })
    expect(present(view({ connected: true })).notes[1]?.text)
      .toEqual({ en: 'No paired phones yet', zh: '还没有配对的手机' })
  })

  it('shows Stop reconnecting while an automatic retry is pending', () => {
    const display = present(view({ connecting: true }))
    expect(display.phase).toBe('connecting')
    expect(display.buttons[0]?.command).toEqual({ kind: 'start', operation: 'disconnect' })
  })

  it('shows Cancel while a connect operation runs', () => {
    const display = present(view({}, { operation: { id: 'op' as never, kind: 'connect', phase: 'dialing', cancellable: true } }))
    expect(display.phase).toBe('connecting')
    expect(display.buttons).toEqual([{ label: { en: 'Cancel', zh: '取消' }, command: { kind: 'cancel' }, variant: 'ghost' }])
  })

  it('shows the recovery guidance and Connect again after a failed attempt', () => {
    const display = present(view({}, { result: { id: 'op' as never, kind: 'connect', outcome: 'failed', failure: 'tunnel-down' } }))
    expect(display.phase).toBe('disconnected')
    expect(display.failure?.text).toEqual({
      en: 'The relay did not accept the connection. Check the server address in the bridge settings, then connect again.',
      zh: '中继未接受连接。请在桥接设置中检查服务器地址后重新连接。',
    })
    expect(display.buttons[0]?.command).toEqual({ kind: 'start', operation: 'connect' })
  })

  it('names the connector and its success notices in both shipped languages', () => {
    expect(COPY.title).toEqual({ en: 'Mobile Bridge', zh: '移动桥接' })
    expect(NOTICES.connected).toEqual({ en: 'Mobile Bridge connected', zh: '移动桥接已连接' })
    expect(NOTICES.disconnected).toEqual({ en: 'Mobile Bridge disconnected', zh: '移动桥接已断开' })
  })
})

describe('operations', () => {
  it('settles a connect at once when the tunnel is already open', () => {
    const h = tunnel({ connected: true })
    h.account.observe(() => {})
    const id = h.account.start('connect')
    expect(h.connect).not.toHaveBeenCalled()
    const snapshot = h.account.snapshot()
    expect(snapshot.operation).toBeUndefined()
    expect(snapshot.result).toEqual({ id, kind: 'connect', outcome: 'succeeded' })
  })

  it('keeps a connect running while the tunnel dials and settles it when the relay opens', () => {
    const h = tunnel()
    h.account.observe(() => {})
    const id = h.account.start('connect')
    expect(h.connect).toHaveBeenCalledTimes(1)
    expect(h.account.snapshot().operation).toEqual({ id, kind: 'connect', phase: 'dialing', cancellable: true })
    h.publish({ connected: true, connecting: false })
    const snapshot = h.account.snapshot()
    expect(snapshot.operation).toBeUndefined()
    expect(snapshot.result).toEqual({ id, kind: 'connect', outcome: 'succeeded' })
  })

  it('fails a connect when the tunnel is down and no attempt is pending', () => {
    const h = tunnel()
    h.account.observe(() => {})
    const id = h.account.start('connect')
    h.publish({ connected: false, connecting: false })
    expect(h.account.snapshot().result).toEqual({ id, kind: 'connect', outcome: 'failed', failure: 'tunnel-down' })
  })

  it('cancels a running connect by closing the tunnel and stops reconnecting', async () => {
    const h = tunnel()
    h.account.observe(() => {})
    const id = h.account.start('connect')
    await h.account.cancel(id)
    expect(h.disconnect).toHaveBeenCalledTimes(1)
    expect(h.account.snapshot().result).toEqual({ id, kind: 'connect', outcome: 'cancelled' })
    await h.account.cancel('other' as never)
    expect(h.disconnect).toHaveBeenCalledTimes(1)
  })

  it('disconnects at once and reports the finished operation', () => {
    const h = tunnel({ connected: true })
    h.account.observe(() => {})
    const id = h.account.start('disconnect')
    expect(h.disconnect).toHaveBeenCalledTimes(1)
    expect(h.account.snapshot().result).toEqual({ id, kind: 'disconnect', outcome: 'succeeded' })
  })

  it('refuses a second operation while a connect is running', () => {
    const h = tunnel()
    h.account.observe(() => {})
    h.account.start('connect')
    expect(() => h.account.start('connect')).toThrow('an operation is already running')
    expect(() => h.account.start('disconnect')).toThrow('an operation is already running')
  })
})

describe('observation lifecycle', () => {
  it('notifies every listener on a tunnel publication and stops after disposal', () => {
    const h = tunnel()
    const first = vi.fn()
    const second = vi.fn()
    const stopFirst = h.account.observe(first)
    h.account.observe(second)
    expect(h.subscriptions()).toBe(1)
    h.publish({ connected: true })
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    stopFirst()
    h.publish({ connected: false })
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(2)
    h.account.dispose()
    expect(h.subscriptions()).toBe(0)
    h.publish({ connected: true })
    expect(second).toHaveBeenCalledTimes(2)
  })

  it('reads the live tunnel on every snapshot without starting a check', () => {
    const h = tunnel()
    expect(h.account.snapshot().account.connected).toBe(false)
    h.publish({ connected: true })
    expect(h.account.snapshot().account.connected).toBe(true)
    expect(() => { h.account.refresh() }).not.toThrow()
  })
})
