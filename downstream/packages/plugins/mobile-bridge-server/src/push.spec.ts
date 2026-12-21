/**
 * Push extension behavior at the relay's real wire boundaries: registration
 * closed set and device-session auth, outer hint delivery + strip, revocation
 * clearing the token through the same owner, heartbeat ack, and idle deadline.
 * Platform gateways are the approved external boundary: a recording provider
 * stands in for FCM/APNs/Push Kit; everything else is the real server.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import WebSocket from 'ws'
import type { PushDeliveryOutcome, PushDeliveryRequest } from '@sparkelf/dsh-mobile-shell-contract'
import { createBridgeServer } from './server.ts'
import { UserStore } from './store.ts'

const open: Array<{ close: () => void }> = []
afterEach(() => { for (const entry of open.splice(0)) entry.close() })

/** One recording delivery provider; outcomes are scripted per test. */
function recordingProvider(outcome: PushDeliveryOutcome = 'accepted') {
  const deliveries: PushDeliveryRequest[] = []
  return {
    deliveries,
    provider: {
      deliver: async (request: PushDeliveryRequest) => {
        deliveries.push(request)
        return outcome
      },
    },
  }
}

interface Harness {
  base: string
  store: UserStore
  deliveries: PushDeliveryRequest[]
  pairDevice: () => Promise<{ token: string; deviceId: string; bridgeId: string; bridgeToken: string }>
}

/** Start the real server with a recording push provider and pair one device. */
async function startHarness(options: { outcome?: PushDeliveryOutcome; idleTimeoutMs?: number; platform?: 'fcm' | 'apns' | 'push-kit' } = {}): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-push-'))
  const store = new UserStore(join(dir, 'users.json'), 'test-secret-at-least-16-chars')
  const { deliveries, provider } = recordingProvider(options.outcome)
  const platform = options.platform ?? 'fcm'
  const server = createBridgeServer(store, {
    pushProviders: { [platform]: provider },
    ...options.idleTimeoutMs === undefined ? {} : { idleTimeoutMs: options.idleTimeoutMs },
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  const base = 'http://127.0.0.1:' + String(port)
  open.push({ close: () => { server.close(); rmSync(dir, { recursive: true, force: true }) } })

  const bridgeId = 'a'.repeat(32)
  const bridgeToken = 'b'.repeat(64)
  const pairDevice = async () => {
    const start = await fetch(base + '/bridge/api/bridge/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bridgeId, bridgeToken }),
    })
    const ticket = await start.json() as { code: string; refreshToken: string }
    // liveTicket 要求桌面 WS 在线：先连桌面再消费配对票据。
    const desktop = new WebSocket(base.replace(/^http/u, 'ws') + '/ws/bridge?bridgeId=' + bridgeId, {
      headers: { authorization: 'Bearer ' + ticket.refreshToken },
    })
    open.push({ close: () => desktop.close() })
    await new Promise<void>((resolve, reject) => { desktop.on('open', resolve); desktop.on('error', reject) })
    const login = await fetch(base + '/bridge/api/login/bridge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: ticket.code }),
    })
    const session = await login.json() as { token: string }
    const me = await fetch(base + '/bridge/api/me', { headers: { authorization: 'Bearer ' + session.token } })
    const identity = await me.json() as { device: { id: string } }
    return { token: session.token, deviceId: identity.device.id, bridgeId, bridgeToken }
  }
  return { base, store, deliveries, pairDevice }
}

/** Open the desktop relay socket with the pairing refresh credential. */
async function desktopSocket(harness: Harness, bridgeId: string, bridgeToken: string): Promise<WebSocket> {
  const start = await fetch(harness.base + '/bridge/api/bridge/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bridgeId, bridgeToken }),
  })
  const ticket = await start.json() as { refreshToken: string }
  const ws = new WebSocket(harness.base.replace(/^http/u, 'ws') + '/ws/bridge?bridgeId=' + bridgeId, {
    headers: { authorization: 'Bearer ' + ticket.refreshToken },
  })
  open.push({ close: () => ws.close() })
  await new Promise<void>((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject) })
  return ws
}

/** Open the phone relay socket with the device session token. */
async function phoneSocket(harness: Harness, token: string): Promise<WebSocket> {
  const ws = new WebSocket(harness.base.replace(/^http/u, 'ws') + '/ws/client?token=' + token)
  open.push({ close: () => ws.close() })
  await new Promise<void>((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject) })
  return ws
}

const nextMessage = (ws: WebSocket): Promise<Record<string, unknown>> =>
  new Promise(resolve => ws.once('message', raw => resolve(JSON.parse(String(raw)) as Record<string, unknown>)))

describe('push registration', () => {
  it('stores a closed-set registration for the authenticated device only', async () => {
    const harness = await startHarness()
    const { token, deviceId } = await harness.pairDevice()
    const anonymous = await fetch(harness.base + '/bridge/api/push/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ platform: 'fcm', token: 'device-token' }),
    })
    expect(anonymous.status).toBe(401)

    const registered = await fetch(harness.base + '/bridge/api/push/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ platform: 'fcm', token: 'device-token' }),
    })
    expect(registered.status).toBe(200)
    expect(harness.store.device(deviceId)).toMatchObject({ pushPlatform: 'fcm', pushToken: 'device-token' })
  })

  it('rejects unknown platforms, extra fields, and empty tokens at the wire boundary', async () => {
    const harness = await startHarness()
    const { token } = await harness.pairDevice()
    for (const body of [
      { platform: 'web-push', token: 't' },
      { platform: 'fcm', token: 't', sessionId: 's' },
      { platform: 'fcm', token: '' },
    ]) {
      const response = await fetch(harness.base + '/bridge/api/push/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify(body),
      })
      expect(response.status).toBe(400)
    }
  })
})

describe('outer push hint delivery', () => {
  it('delivers the kind to the registered platform and strips the hint before blind forwarding', async () => {
    const harness = await startHarness()
    const { token, deviceId, bridgeId, bridgeToken } = await harness.pairDevice()
    await fetch(harness.base + '/bridge/api/push/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ platform: 'fcm', token: 'device-token' }),
    })
    const desktop = await desktopSocket(harness, bridgeId, bridgeToken)
    const phone = await phoneSocket(harness, token)
    const received = nextMessage(phone)
    desktop.send(JSON.stringify({ id: deviceId + ':n1', push: { kind: 'approval-needed' }, blob: 'opaque-ciphertext' }))
    const frame = await received
    expect(frame).toEqual({ id: 'n1', blob: 'opaque-ciphertext' })
    expect(harness.deliveries).toEqual([{ platform: 'fcm', token: 'device-token', kind: 'approval-needed' }])
  })

  it('forwards frames without a hint byte-identically and never delivers for them', async () => {
    const harness = await startHarness()
    const { token, deviceId, bridgeId, bridgeToken } = await harness.pairDevice()
    const desktop = await desktopSocket(harness, bridgeId, bridgeToken)
    const phone = await phoneSocket(harness, token)
    const received = nextMessage(phone)
    desktop.send(JSON.stringify({ id: deviceId + ':r1', blob: 'ciphertext', status: 200 }))
    expect(await received).toEqual({ id: 'r1', blob: 'ciphertext', status: 200 })
    expect(harness.deliveries).toEqual([])
  })

  it('rejects a hint carrying session content and does not forward the frame', async () => {
    const harness = await startHarness()
    const { token, deviceId, bridgeId, bridgeToken } = await harness.pairDevice()
    const desktop = await desktopSocket(harness, bridgeId, bridgeToken)
    const phone = await phoneSocket(harness, token)
    let forwarded = false
    phone.on('message', () => { forwarded = true })
    desktop.send(JSON.stringify({ id: deviceId + ':n2', push: { kind: 'turn-failed', title: 'secret' }, blob: 'x' }))
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(forwarded).toBe(false)
    expect(harness.deliveries).toEqual([])
  })

  it('ignores a turn-done hint: strips and forwards the frame without native delivery', async () => {
    const harness = await startHarness()
    const { token, deviceId, bridgeId, bridgeToken } = await harness.pairDevice()
    await fetch(harness.base + '/bridge/api/push/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ platform: 'fcm', token: 'device-token' }),
    })
    const desktop = await desktopSocket(harness, bridgeId, bridgeToken)
    const phone = await phoneSocket(harness, token)
    const received = nextMessage(phone)
    desktop.send(JSON.stringify({ id: deviceId + ':n5', push: { kind: 'turn-done' }, blob: 'opaque-ciphertext' }))
    expect(await received).toEqual({ id: 'n5', blob: 'opaque-ciphertext' })
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(harness.deliveries).toEqual([])
    expect(harness.store.device(deviceId)?.pushToken).toBe('device-token')
  })

  it('drops the stored token when the gateway reports invalid-token, keeping the device paired', async () => {
    const harness = await startHarness({ outcome: 'invalid-token' })
    const { token, deviceId, bridgeId, bridgeToken } = await harness.pairDevice()
    await fetch(harness.base + '/bridge/api/push/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ platform: 'fcm', token: 'stale-token' }),
    })
    const desktop = await desktopSocket(harness, bridgeId, bridgeToken)
    const phone = await phoneSocket(harness, token)
    const received = nextMessage(phone)
    desktop.send(JSON.stringify({ id: deviceId + ':n3', push: { kind: 'turn-failed' }, blob: 'x' }))
    await received
    await new Promise(resolve => setTimeout(resolve, 50))
    const device = harness.store.device(deviceId)
    expect(device?.pushToken).toBeUndefined()
    expect(device?.pushPlatform).toBeUndefined()
    expect(device?.bridgeId).toBe(bridgeId)
  })

  it('device revocation removes the token with the record; later hints deliver nothing', async () => {
    const harness = await startHarness()
    const { token, deviceId, bridgeId, bridgeToken } = await harness.pairDevice()
    await fetch(harness.base + '/bridge/api/push/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ platform: 'fcm', token: 'device-token' }),
    })
    const desktop = await desktopSocket(harness, bridgeId, bridgeToken)
    const revoke = await fetch(harness.base + '/bridge/api/bridge/devices/' + deviceId + '?bridgeId=' + bridgeId, {
      method: 'DELETE',
      headers: { authorization: 'Bearer ' + bridgeToken },
    })
    expect(revoke.status).toBe(200)
    expect(harness.store.device(deviceId)).toBeUndefined()
    desktop.send(JSON.stringify({ id: deviceId + ':n4', push: { kind: 'turn-failed' }, blob: 'x' }))
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(harness.deliveries).toEqual([])
  })
})

describe('relay heartbeat and idle deadline', () => {
  it('acks the phone application heartbeat without routing it to the desktop', async () => {
    const harness = await startHarness()
    const { token, bridgeId, bridgeToken } = await harness.pairDevice()
    const desktop = await desktopSocket(harness, bridgeId, bridgeToken)
    let desktopSawFrame = false
    // 只计路由帧；devices 控制帧是配对投影，与心跳无关。
    desktop.on('message', raw => {
      const frame = JSON.parse(String(raw)) as { id?: unknown }
      if (typeof frame.id === 'string') desktopSawFrame = true
    })
    const phone = await phoneSocket(harness, token)
    const ack = nextMessage(phone)
    phone.send(JSON.stringify({ heartbeat: true }))
    expect(await ack).toEqual({ heartbeat: true })
    expect(desktopSawFrame).toBe(false)
  })

  it('closes an idle phone socket with 4002, and heartbeats keep it alive past the deadline', async () => {
    const harness = await startHarness({ idleTimeoutMs: 300 })
    const { token, bridgeId, bridgeToken } = await harness.pairDevice()
    const desktop = await desktopSocket(harness, bridgeId, bridgeToken)
    const desktopPing = setInterval(() => {
      if (desktop.readyState === WebSocket.OPEN) desktop.ping()
    }, 100)
    const idlePhone = await phoneSocket(harness, token)
    const closed = new Promise<number>(resolve => idlePhone.on('close', code => resolve(code)))
    expect(await closed).toBe(4002)

    const livePhone = await phoneSocket(harness, token)
    const timer = setInterval(() => {
      if (livePhone.readyState === WebSocket.OPEN) livePhone.send(JSON.stringify({ heartbeat: true }))
    }, 100)
    await new Promise(resolve => setTimeout(resolve, 700))
    clearInterval(timer)
    clearInterval(desktopPing)
    expect(livePhone.readyState).toBe(WebSocket.OPEN)
    livePhone.close()
  })
})

describe('desktop bridge disconnect fan-out', () => {
  const closeEvent = (ws: WebSocket): Promise<{ code: number; reason: string }> =>
    new Promise(resolve => ws.once('close', (code, reason) => resolve({ code, reason: String(reason) })))

  it('closes phone relay sockets with 1012 when the desktop relay socket closes', async () => {
    const harness = await startHarness()
    const { token, bridgeId, bridgeToken } = await harness.pairDevice()
    const desktop = await desktopSocket(harness, bridgeId, bridgeToken)
    const phone = await phoneSocket(harness, token)
    const closed = closeEvent(phone)
    desktop.terminate()
    expect(await closed).toEqual({ code: 1012, reason: 'desktop offline' })
  })

  it('closes phone relay sockets when a new desktop socket replaces the old one', async () => {
    const harness = await startHarness()
    const { token, deviceId, bridgeId, bridgeToken } = await harness.pairDevice()
    await desktopSocket(harness, bridgeId, bridgeToken)
    const phone = await phoneSocket(harness, token)
    const closed = closeEvent(phone)
    const replacement = await desktopSocket(harness, bridgeId, bridgeToken)
    expect(await closed).toEqual({ code: 1012, reason: 'desktop reconnected' })

    // The phone reconnects to the replacement desktop and its frames route again.
    const reconnected = await phoneSocket(harness, token)
    const received = nextMessage(reconnected)
    replacement.send(JSON.stringify({ id: deviceId + ':n6', blob: 'ciphertext' }))
    expect(await received).toEqual({ id: 'n6', blob: 'ciphertext' })
  })
})
