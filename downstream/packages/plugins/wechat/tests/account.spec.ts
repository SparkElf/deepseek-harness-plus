/** T7: the account display mapping and the connect/disconnect operation lifecycle. */
import { describe, expect, it } from 'vitest'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import { WechatAccount, present, type WechatAccountState } from '../src/account.ts'

/** The Chinese side of a localized text; every present() string ships zh. */
const zh = (text: LocalizedText): string => typeof text === 'string' ? text : text.zh

const state = (overrides: Partial<WechatAccountState> = {}): WechatAccountState => ({
  phase: 'stopped', endpoint: 'http://127.0.0.1:8765', enabled: false, nickname: '', wxid: '',
  wechatVersion: '', wcfVersion: '', mode: 'wcf', groupCount: 0, reason: '', ...overrides,
})

describe('display mapping', () => {
  it('shows stopped with a connect button once an endpoint exists', () => {
    const display = present({ account: state() })
    expect(display.phase).toBe('disconnected')
    expect(display.buttons.some(button => button.command.kind === 'start' && button.command.operation === 'connect')).toBe(true)
    expect(display.connect).toEqual({ kind: 'start', operation: 'connect' })
  })
  it('shows no connect button before an endpoint is configured', () => {
    const display = present({ account: state({ endpoint: '' }) })
    expect(display.buttons).toEqual([])
    expect(display.detail).toBeDefined()
  })
  it('shows running with the account and group count', () => {
    const display = present({ account: state({ phase: 'running', nickname: '牺牲号', groupCount: 2, enabled: true }) })
    expect(display.phase).toBe('connected')
    expect(display.badge).toBeDefined()
    expect(zh(display.status)).toContain('牺牲号')
    expect(zh(display.status)).toContain('2')
  })
  it('shows version mismatch as unavailable with recovery guidance', () => {
    const display = present({ account: state({ phase: 'version-mismatch', reason: 'WeChat client 4.0.0 does not match' }) })
    expect(display.phase).toBe('unavailable')
    expect(zh(display.failure!.text)).toContain('pin')
    expect(display.failure?.details).toEqual(['WeChat client 4.0.0 does not match'])
  })
  it('shows logged-out with the QR guidance', () => {
    const display = present({ account: state({ phase: 'logged-out' }) })
    expect(display.phase).toBe('disconnected')
    expect(zh(display.failure!.text)).toContain('二维码')
  })
  it('shows connecting with a cancel button', () => {
    const display = present({ account: state({ phase: 'connecting' }) })
    expect(display.phase).toBe('connecting')
    expect(display.buttons[0].command).toEqual({ kind: 'cancel' })
  })
  it('classifies an unreachable failure', () => {
    const display = present({ account: state({ phase: 'failed', reason: 'bridge service unreachable: ECONNREFUSED' }) })
    expect(zh(display.failure!.text)).toContain('防火墙')
  })
})

describe('operation lifecycle', () => {
  function harness(initial: WechatAccountState) {
    let current = initial
    const listeners = new Set<() => void>()
    const calls: string[] = []
    const account = new WechatAccount({
      read: () => current,
      subscribe: listener => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      connect: () => { calls.push('connect') },
      disconnect: () => { calls.push('disconnect') },
    })
    const publish = (next: WechatAccountState): void => {
      current = next
      for (const listener of listeners) listener()
    }
    return { account, publish, calls }
  }

  it('settles connect as succeeded when the bridge reaches running', () => {
    const { account, publish, calls } = harness(state())
    account.observe(() => {})
    const id = account.start('connect')
    expect(calls).toEqual(['connect'])
    expect(account.snapshot().operation?.id).toBe(id)
    publish(state({ phase: 'running', enabled: true }))
    const view = account.snapshot()
    expect(view.operation).toBeUndefined()
    expect(view.result?.outcome).toBe('succeeded')
  })
  it('settles connect as failed on a version mismatch', () => {
    const { account, publish } = harness(state())
    account.observe(() => {})
    account.start('connect')
    publish(state({ phase: 'version-mismatch', reason: 'mismatch' }))
    expect(account.snapshot().result).toMatchObject({ outcome: 'failed', failure: 'version-mismatch' })
  })
  it('cancel stops the bridge and reports cancelled', async () => {
    const { account, calls } = harness(state({ phase: 'connecting' }))
    account.observe(() => {})
    const id = account.start('connect')
    await account.cancel(id)
    expect(calls).toContain('disconnect')
    expect(account.snapshot().result?.outcome).toBe('cancelled')
  })
  it('disconnect settles when the bridge stops', () => {
    const { account, publish } = harness(state({ phase: 'running', enabled: true }))
    account.observe(() => {})
    account.start('disconnect')
    publish(state({ phase: 'stopped' }))
    expect(account.snapshot().result?.outcome).toBe('succeeded')
  })
  it('a second start while one runs returns the same operation', () => {
    const { account } = harness(state())
    account.observe(() => {})
    const first = account.start('connect')
    expect(account.start('connect')).toBe(first)
  })
})
