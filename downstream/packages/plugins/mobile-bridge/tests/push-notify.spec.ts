/**
 * Push notify full chain through a real composition: the plugin boots in a
 * cordis Context against a real bridge server, a phone pairs and registers a
 * push token, and Host events drive notify frames end to end. Asserts the
 * event→kind mapping, the subagent filter, the stripped outer hint, the
 * kind-only gateway delivery, and the E2EE blob the phone can decrypt.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import WebSocket from 'ws'
import { Context, Service } from '@deepseek-ai/cordis'
import { webcrypto } from 'node:crypto'
import type { PushDeliveryRequest } from '@sparkelf/dsh-mobile-shell-contract'
import { createBridgeServer } from '../../mobile-bridge-server/src/server.ts'
import { UserStore } from '../../mobile-bridge-server/src/store.ts'
import * as MobileBridge from '../src/index.ts'

/** WebServer stub: captures the plugin's route registration; the relay is real. */
class WebServerStub extends Service {
  routes: Array<{ path: string; handler: (req: unknown, res: unknown) => void }> = []
  constructor(ctx: Context) {
    super(ctx, 'webServer')
  }
  register(route: { path: string; handler: (req: unknown, res: unknown) => void }) {
    this.routes.push(route)
    return () => {}
  }
}

const cleanup: Array<() => void | Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})

async function tunnelKey(secret: string): Promise<CryptoKey> {
  // The empty userKey segment mirrors deriveKey's `v1:${userKey}:${secret}` material; this chain sets no passphrase.
  const material = await webcrypto.subtle.importKey('raw', new TextEncoder().encode('dsh-mobile-bridge/v1::' + secret), 'HKDF', false, ['deriveKey'])
  return webcrypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('dsh-mobile-bridge'), info: new Uint8Array(0) }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function decryptJSON(key: CryptoKey, blob: string): Promise<unknown> {
  const raw = Buffer.from(blob, 'base64')
  const pt = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, key, raw.subarray(12))
  return JSON.parse(new TextDecoder().decode(pt))
}

interface Chain {
  ctx: Context
  base: string
  deliveries: PushDeliveryRequest[]
  phone: WebSocket
  phoneToken: string
  secret: string
  emitSession: (session: { id: string; header: { origin?: string } }, event: { type: string; data: unknown }) => void
}

/** Boot the plugin against a real relay, pair one phone, register its push token. */
async function bootChain(): Promise<Chain> {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-notify-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  const store = new UserStore(join(dir, 'relay-users.json'), 'test-secret-at-least-16-chars')
  const deliveries: PushDeliveryRequest[] = []
  const server = createBridgeServer(store, {
    pushProviders: { fcm: { deliver: async request => { deliveries.push(request); return 'accepted' } } },
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + String((server.address() as AddressInfo).port)

  const ctx = new Context()
  await ctx.plugin(WebServerStub)
  const web = ctx.get('webServer') as WebServerStub
  await ctx.plugin(MobileBridge, { serverUrl: base, autoConnect: true, autoReconnect: false, localPort: 3080 })

  const statusOf = (): { connected: boolean; qrUrl: string; devices: Array<{ id: string }> } => {
    const route = web.routes.find(entry => entry.path === '/mobile')!
    let body = ''
    route.handler(
      { method: 'GET', url: '/mobile/bridge/status', headers: {}, on: () => {} },
      { writeHead: () => {}, end: (chunk?: string) => { body = chunk ?? '' } },
    )
    return JSON.parse(body) as { connected: boolean; qrUrl: string; devices: Array<{ id: string }> }
  }
  const waitFor = async (predicate: () => boolean): Promise<void> => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    throw new Error('chain did not reach the expected state')
  }
  await waitFor(() => statusOf().connected && statusOf().qrUrl !== '')

  // 手机扫码配对：QR fragment 携带一次性票据与 E2EE 密钥。
  const qr = statusOf().qrUrl
  const pair = JSON.parse(decodeURIComponent(qr.slice(qr.indexOf('#') + 1))) as { c: string; s: string }
  const login = await fetch(base + '/bridge/api/login/bridge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: pair.c }),
  })
  const session = await login.json() as { token: string }
  const registered = await fetch(base + '/bridge/api/push/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.token },
    body: JSON.stringify({ platform: 'fcm', token: 'phone-token' }),
  })
  expect(registered.status).toBe(200)
  await waitFor(() => statusOf().devices.length === 1)

  const phone = new WebSocket(base.replace(/^http/u, 'ws') + '/ws/client?token=' + session.token)
  await new Promise<void>((resolve, reject) => { phone.on('open', resolve); phone.on('error', reject) })

  cleanup.push(async () => {
    phone.close()
    await ctx.fiber.dispose()
    server.close()
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(dir, { recursive: true, force: true })
  })

  return {
    ctx,
    base,
    deliveries,
    phone,
    phoneToken: session.token,
    secret: pair.s,
    emitSession: (sessionLike, event) => {
      ctx.emit('session/event', sessionLike as never, { seq: 1, time: Date.now(), ...event } as never)
    },
  }
}

const nextFrame = (ws: WebSocket): Promise<{ id: string; blob: string }> =>
  new Promise(resolve => ws.once('message', raw => resolve(JSON.parse(String(raw)) as { id: string; blob: string })))

describe('push notify full chain', () => {
  it('turn completed delivers turn-done kind-only and the phone decrypts the full event', async () => {
    const chain = await bootChain()
    const received = nextFrame(chain.phone)
    chain.emitSession({ id: 's1', header: {} }, { type: 'turn/end', data: { turn: 3, reason: { kind: 'completed' } } })
    const frame = await received
    expect(frame.id).toMatch(/^n\d+$/u)
    const key = await tunnelKey(chain.secret)
    expect(await decryptJSON(key, frame.blob)).toEqual({ notify: { kind: 'turn-done', sessionId: 's1', turn: 3, reason: 'completed' } })
    expect(chain.deliveries).toEqual([{ platform: 'fcm', token: 'phone-token', kind: 'turn-done' }])
  })

  it('turn error maps to turn-failed; other end reasons and subagent sessions stay silent', async () => {
    const chain = await bootChain()
    const received = nextFrame(chain.phone)
    chain.emitSession({ id: 's1', header: {} }, { type: 'turn/end', data: { turn: 4, reason: { kind: 'error', error: { message: 'x', code: 'UNKNOWN' } } } })
    const frame = await received
    const key = await tunnelKey(chain.secret)
    expect((await decryptJSON(key, frame.blob) as { notify: { kind: string } }).notify.kind).toBe('turn-failed')
    expect(chain.deliveries.at(-1)?.kind).toBe('turn-failed')

    let silent = true
    chain.phone.on('message', () => { silent = false })
    chain.emitSession({ id: 's1', header: {} }, { type: 'turn/end', data: { turn: 5, reason: { kind: 'aborted', reason: { kind: 'user' } } } })
    chain.emitSession({ id: 'child', header: { origin: 'subagent' } }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(silent).toBe(true)
    expect(chain.deliveries).toHaveLength(1)
  })

  it('approval requests notify approval-needed through the waterfall observer', async () => {
    const chain = await bootChain()
    const received = nextFrame(chain.phone)
    const session = { id: 's2', header: {} }
    await chain.ctx.emit('approval/request', { agent: { session }, toolName: 'bash', reason: 'run a command' } as never, (() => Promise.resolve('allowed-once')) as never)
    const frame = await received
    const key = await tunnelKey(chain.secret)
    expect(await decryptJSON(key, frame.blob)).toEqual({ notify: { kind: 'approval-needed', sessionId: 's2', toolName: 'bash', reason: 'run a command' } })
    expect(chain.deliveries).toEqual([{ platform: 'fcm', token: 'phone-token', kind: 'approval-needed' }])
  })

  it('the pairing QR carries the phone cache and heartbeat configuration', async () => {
    const chain = await bootChain()
    const identity = JSON.parse(readFileSync(join(process.env.DSH_HOME!, 'mobile-bridge-identity.json'), 'utf8')) as { bridgeId: string }
    expect(identity.bridgeId).toBeTruthy()
    const statusRoute = chain.ctx.get('webServer') as WebServerStub
    let body = ''
    statusRoute.routes.find(entry => entry.path === '/mobile')!.handler(
      { method: 'GET', url: '/mobile/bridge/status', headers: {}, on: () => {} },
      { writeHead: () => {}, end: (chunk?: string) => { body = chunk ?? '' } },
    )
    const status = JSON.parse(body) as { qrUrl: string }
    const pair = JSON.parse(decodeURIComponent(status.qrUrl.slice(status.qrUrl.indexOf('#') + 1))) as Record<string, unknown>
    expect(pair).toMatchObject({ oc: true, ocn: 5, ocm: 50, oct: 7, hw: 30000, hc: 50000, hj: 10000 })
  })
})
