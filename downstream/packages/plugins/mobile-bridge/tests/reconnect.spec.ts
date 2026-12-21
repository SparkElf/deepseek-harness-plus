/**
 * Tunnel liveness and recovery over a real composition: the plugin boots in a
 * cordis Context, and the two authoritative failure signals a transient host
 * network outage produces are injected at their real boundaries.
 *
 * 1. rotate 401 `bridge is offline`: the relay verified the ticket but holds
 *    no live tunnel; the plugin re-registers immediately instead of retrying
 *    every 5s until the ticket expires (≤5min of functional offline).
 * 2. A half-open tunnel answers no protocol pong; the heartbeat terminates it
 *    once pongs stay absent past 2×(heartbeatMs+heartbeatJitterMs), and the
 *    existing autoReconnect path re-registers after its 5s delay.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import WebSocket, { WebSocketServer } from 'ws'
import { Context, Service } from '@deepseek-ai/cordis'
import { createBridgeServer } from '../../mobile-bridge-server/src/server.ts'
import { UserStore } from '../../mobile-bridge-server/src/store.ts'
import * as MobileBridge from '../src/index.ts'
import { deriveKey, encryptJSON } from '../src/crypto.ts'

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

interface StatusView { connected: boolean; pairingCode: string; qrUrl: string }

/** Read the plugin's own status route, the same projection the settings page consumes. */
function statusReader(web: WebServerStub): () => StatusView {
  return () => {
    const route = web.routes.find(entry => entry.path === '/mobile')!
    let body = ''
    route.handler(
      { method: 'GET', url: '/mobile/bridge/status', headers: {}, on: () => {} },
      { writeHead: () => {}, end: (chunk?: string) => { body = chunk ?? '' } },
    )
    return JSON.parse(body) as StatusView
  }
}

/** Bounded wait: the budget only bounds the wait; the predicate is the condition. */
async function waitFor(what: string, predicate: () => boolean, budgetMs: number): Promise<void> {
  const deadline = Date.now() + budgetMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  throw new Error(`timed out after ${budgetMs}ms waiting for ${what}`)
}

/** Per-test Harness home; the plugin persists its minted identity there. */
function harnessHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-liveness-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  cleanup.push(() => {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(dir, { recursive: true, force: true })
  })
  return dir
}

describe('rotate 401 bridge is offline', () => {
  // The budget stays below the 5s retry cadence: before the fix the plugin
  // keeps the half-open tunnel and the original ticket, so no new pairing
  // code can appear inside this window.
  it('re-registers immediately instead of retrying until the ticket expires', async () => {
    const dir = harnessHome()
    const store = new UserStore(join(dir, 'relay-users.json'), 'test-secret-at-least-16-chars')
    const server = createBridgeServer(store)
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const base = 'http://127.0.0.1:' + String((server.address() as AddressInfo).port)

    const ctx = new Context()
    await ctx.plugin(WebServerStub)
    const web = ctx.get('webServer') as WebServerStub
    await ctx.plugin(MobileBridge, { serverUrl: base, autoConnect: true, autoReconnect: true, localPort: 3080 })
    cleanup.push(async () => {
      await ctx.fiber.dispose()
      await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections() })
    })
    const statusOf = statusReader(web)
    await waitFor('the tunnel to connect', () => statusOf().connected && statusOf().qrUrl !== '', 5000)
    const originalCode = statusOf().pairingCode
    expect(originalCode).not.toBe('')

    // The relay's authoritative offline declaration, injected only at the
    // rotate boundary; every other request reaches the real relay.
    const realFetch = globalThis.fetch
    let rotateCalls = 0
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/bridge/api/bridge/rotate') && init?.method === 'POST') {
        rotateCalls += 1
        return new Response(JSON.stringify({ error: 'bridge is offline' }), { status: 401, headers: { 'content-type': 'application/json' } })
      }
      return realFetch(input, init)
    })
    cleanup.push(() => { fetchSpy.mockRestore() })

    // Pairing a phone makes the relay send the `paired` control frame, which
    // triggers rotatePairing on the live tunnel.
    const qr = statusOf().qrUrl
    const pair = JSON.parse(decodeURIComponent(qr.slice(qr.indexOf('#') + 1))) as { c: string }
    const login = await realFetch(base + '/bridge/api/login/bridge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: pair.c }),
    })
    expect(login.status).toBe(200)

    await waitFor('a fresh registration (new pairing code) after the offline declaration', () => {
      const status = statusOf()
      return status.connected && status.pairingCode !== '' && status.pairingCode !== originalCode
    }, 4000)
    expect(rotateCalls).toBe(1)
  }, 15_000)
})

interface SilentConnection {
  socket: Socket
  openedAt: number
  closedAt: number | undefined
  pings: number
  closeFrame: boolean
}

/**
 * A relay that completes the WebSocket handshake and then answers nothing:
 * no pong, no close frame. The TCP connection stays up, so the plugin's
 * socket reads OPEN while the peer is gone — the half-open state a NAT drop
 * leaves behind. HTTP start/devices still answer so registration succeeds.
 */
function startSilentRelay(): { connections: SilentConnection[]; starts: () => number; server: ReturnType<typeof createServer> } {
  const connections: SilentConnection[] = []
  let starts = 0
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (req.method === 'POST' && url.pathname === '/bridge/api/bridge/start') {
      starts += 1
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ code: String(starts).padStart(6, '0'), refreshToken: 'r'.repeat(64), expiresAt: Date.now() + 600_000 }))
      return
    }
    if (req.method === 'GET' && url.pathname === '/bridge/api/bridge/devices') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ devices: [] }))
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })
  server.on('upgrade', (req: IncomingMessage, socket: Socket) => {
    const key = req.headers['sec-websocket-key']
    const accept = createHash('sha1').update(String(key) + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n')
    const record: SilentConnection = { socket, openedAt: Date.now(), closedAt: undefined, pings: 0, closeFrame: false }
    connections.push(record)
    let buffer = Buffer.alloc(0)
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      // Client frames are masked; parse only the opcode and small payloads
      // this plugin sends (payload-free ping, short close).
      while (buffer.length >= 2) {
        const opcode = buffer.readUInt8(0) & 0x0f
        const length = buffer.readUInt8(1) & 0x7f
        if (length >= 126) break
        const total = 2 + 4 + length
        if (buffer.length < total) break
        if (opcode === 0x9) record.pings += 1
        if (opcode === 0x8) record.closeFrame = true
        buffer = buffer.subarray(total)
      }
    })
    socket.on('close', () => { record.closedAt = Date.now() })
    // The upgraded socket is half-open tolerant: complete the FIN handshake so
    // the peer's terminate() surfaces as a close record.
    socket.on('end', () => { socket.end() })
    // terminate() can surface as RST on the peer; the close record above is the observation.
    socket.on('error', () => {})
  })
  return { connections, starts: () => starts, server }
}

describe('heartbeat pong deadline', () => {
  // Two bounded 10s waits surround the deadlines under test (2s pong deadline,
  // 5s autoReconnect delay); the budget stays far above both so load cannot
  // decide which deadline reports first.
  it('terminates a tunnel that answers no pong and reconnects through autoReconnect', async () => {
    harnessHome()
    const relay = startSilentRelay()
    await new Promise<void>(resolve => relay.server.listen(0, '127.0.0.1', resolve))
    const base = 'http://127.0.0.1:' + String((relay.server.address() as AddressInfo).port)

    const ctx = new Context()
    await ctx.plugin(WebServerStub)
    const web = ctx.get('webServer') as WebServerStub
    await ctx.plugin(MobileBridge, {
      serverUrl: base, autoConnect: true, autoReconnect: true, localPort: 3080,
      heartbeatMs: 1000, heartbeatJitterMs: 0,
    })
    cleanup.push(async () => {
      await ctx.fiber.dispose()
      for (const connection of relay.connections) connection.socket.destroy()
      await new Promise<void>(resolve => { relay.server.close(() => resolve()); relay.server.closeAllConnections() })
    })
    const statusOf = statusReader(web)

    await waitFor('the half-open tunnel to be terminated', () => relay.connections[0]?.closedAt !== undefined, 10_000)
    const first = relay.connections[0]!
    expect(first.pings).toBeGreaterThanOrEqual(1)
    // terminate(), not a polite close: no close frame precedes the TCP end.
    expect(first.closeFrame).toBe(false)
    expect(first.closedAt! - first.openedAt).toBeGreaterThanOrEqual(1900)

    await waitFor('the autoReconnect re-registration', () => relay.connections.length >= 2, 10_000)
    const second = relay.connections[1]!
    expect(relay.starts()).toBe(2)
    expect(second.openedAt - first.closedAt!).toBeGreaterThanOrEqual(4800)
    await waitFor('the status to report connected again', () => statusOf().connected, 2000)
  }, 30_000)
})

describe('local application sockets on bridge close', () => {
  it('closes a paired phone application websocket with 1012 when the desktop relay socket is replaced', async () => {
    const dir = harnessHome()
    const appSockets = new WebSocketServer({ host: '127.0.0.1', port: 0 })
    await new Promise<void>(resolve => appSockets.once('listening', resolve))
    const appPort = (appSockets.address() as AddressInfo).port
    const localConnections: Array<{ open: boolean; code?: number; reason?: string }> = []
    appSockets.on('connection', socket => {
      const record: { open: boolean; code?: number; reason?: string } = { open: true }
      localConnections.push(record)
      socket.on('close', (code, reason) => {
        record.open = false
        record.code = code
        record.reason = String(reason)
      })
    })
    cleanup.push(async () => { await new Promise<void>(resolve => appSockets.close(() => resolve())) })

    const store = new UserStore(join(dir, 'relay-users.json'), 'test-secret-at-least-16-chars')
    const server = createBridgeServer(store)
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const base = 'http://127.0.0.1:' + String((server.address() as AddressInfo).port)
    const ctx = new Context()
    await ctx.plugin(WebServerStub)
    const web = ctx.get('webServer') as WebServerStub
    await ctx.plugin(MobileBridge, { serverUrl: base, autoConnect: true, autoReconnect: false, localPort: appPort })
    cleanup.push(async () => {
      await ctx.fiber.dispose()
      await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections() })
    })
    const statusOf = statusReader(web)
    await waitFor('the tunnel to connect', () => statusOf().connected && statusOf().qrUrl !== '', 5000)

    const status = statusOf()
    const qr = JSON.parse(decodeURIComponent(status.qrUrl.slice(status.qrUrl.indexOf('#') + 1))) as { c: string; s: string; k?: string }
    const login = await fetch(base + '/bridge/api/login/bridge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: qr.c }),
    })
    expect(login.status).toBe(200)
    const { token } = await login.json() as { token: string }
    const key = await deriveKey(qr.k ?? '', qr.s)

    const phone = new WebSocket(base.replace(/^http/u, 'ws') + '/ws/client?token=' + token)
    cleanup.push(() => phone.close())
    await new Promise<void>((resolve, reject) => { phone.once('open', resolve); phone.once('error', reject) })
    const opened = new Promise<void>(resolve => {
      phone.on('message', raw => {
        const frame = JSON.parse(String(raw)) as { id?: string }
        if (frame.id === 'w1') resolve()
      })
    })
    phone.send(JSON.stringify({ id: 'w1', blob: await encryptJSON(key, { kind: 'websocket-open', path: '/ws/app', protocols: [] }) }))
    await waitFor('the local application websocket to open', () => localConnections.length === 1 && localConnections[0]!.open, 5000)
    await opened

    // A second desktop socket with the persisted identity replaces the first;
    // the plugin's bridge socket close must also close local application sockets.
    const identity = JSON.parse(readFileSync(join(dir, 'mobile-bridge-identity.json'), 'utf8')) as { bridgeId: string; bridgeToken: string }
    const started = await fetch(base + '/bridge/api/bridge/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bridgeId: identity.bridgeId, bridgeToken: identity.bridgeToken }),
    })
    const ticket = await started.json() as { refreshToken: string }
    const replacement = new WebSocket(base.replace(/^http/u, 'ws') + '/ws/bridge?bridgeId=' + identity.bridgeId, {
      headers: { authorization: 'Bearer ' + ticket.refreshToken },
    })
    cleanup.push(() => replacement.close())
    await new Promise<void>((resolve, reject) => { replacement.once('open', resolve); replacement.once('error', reject) })

    await waitFor('the local application websocket to close', () => localConnections[0]?.open === false, 5000)
    expect(localConnections[0]?.code).toBe(1012)
    expect(localConnections[0]?.reason).toBe('bridge offline')
  }, 20_000)
})
