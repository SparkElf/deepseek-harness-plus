/**
 * Service-worker behavior at its real source boundary: SW_SOURCE runs in a vm
 * with the browser APIs it consumes (CacheStorage, WebSocket, clients) stubbed
 * at the approved external boundary, and node webcrypto as the real crypto.
 * Covers the offline read-only cache (snapshot, serve, write rejection,
 * revocation clear), notify consumption, and the adaptive heartbeat.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { webcrypto } from 'node:crypto'
import { Script, createContext } from 'node:vm'
import { SOCKET_CLIENT_SOURCE, SW_SOURCE, swSource } from './phone.ts'

const PAIR = { u: 'http://localhost', c: 'code', s: 'pair-secret', k: '', b: 'code', oc: true, ocn: 5, ocm: 50, oct: 7, hw: 60, hc: 120, hj: 10 }

/** The SW's own key derivation, replicated with node webcrypto. */
async function tunnelKey(pair: { k?: string; s: string }): Promise<CryptoKey> {
  const material = await webcrypto.subtle.importKey('raw', new TextEncoder().encode('dsh-mobile-bridge/v1:' + (pair.k ?? '') + ':' + pair.s), 'HKDF', false, ['deriveKey'])
  return webcrypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('dsh-mobile-bridge'), info: new Uint8Array(0) }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function encryptJSON(key: CryptoKey, value: unknown): Promise<string> {
  const nonce = webcrypto.getRandomValues(new Uint8Array(12))
  const ct = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, new TextEncoder().encode(JSON.stringify(value)))
  const out = new Uint8Array(12 + ct.byteLength)
  out.set(nonce, 0)
  out.set(new Uint8Array(ct), 12)
  return Buffer.from(out).toString('base64')
}

async function decryptJSON(key: CryptoKey, blob: string): Promise<unknown> {
  const raw = Buffer.from(blob, 'base64')
  const pt = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, key, raw.subarray(12))
  return JSON.parse(new TextDecoder().decode(pt))
}

/** In-memory CacheStorage stub: the browser API boundary, not the SW logic. */
function makeCaches() {
  const buckets = new Map<string, Map<string, Response>>()
  return {
    buckets,
    api: {
      open: async (name: string) => {
        if (!buckets.has(name)) buckets.set(name, new Map())
        const bucket = buckets.get(name)!
        return {
          // Real CacheStorage returns a fresh Response; clone so repeated reads behave the same.
          match: async (key: string | Request) => {
            const hit = bucket.get(String(typeof key === 'string' ? key : key.url))
            return hit === undefined ? undefined : hit.clone()
          },
          put: async (key: string | Request, response: Response) => { bucket.set(String(typeof key === 'string' ? key : key.url), response) },
          delete: async (key: string | Request) => bucket.delete(String(typeof key === 'string' ? key : key.url)),
          keys: async () => [...bucket.keys()].map(url => ({ url })),
        }
      },
      keys: async () => [...buckets.keys()],
      delete: async (name: string) => buckets.delete(name),
    },
  }
}

interface SwHarness {
  caches: ReturnType<typeof makeCaches>
  clientMessages: Array<Record<string, unknown>>
  clientNavigations: string[]
  sockets: StubWebSocket[]
  waitUntil: Promise<unknown>[]
  warnings: string[]
  failConnect?: boolean
  dispatchMessage: (data: unknown, ports?: unknown[], source?: unknown) => void
  dispatchFetch: (request: Request) => Promise<Response>
  sendFrame: (frame: unknown) => void
  closeSocket: (code: number) => void
  failNextConnect: () => void
}

class StubWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  readyState = StubWebSocket.CONNECTING
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  sent: string[] = []
  constructor(public url: string, harness: SwHarness) {
    harness.sockets.push(this)
    const fail = harness.failConnect === true
    if (fail) harness.failConnect = false
    setTimeout(() => {
      if (fail) {
        this.readyState = StubWebSocket.CLOSED
        this.onerror?.()
        this.onclose?.({ code: 1006 })
      } else {
        this.readyState = StubWebSocket.OPEN
        this.onopen?.()
      }
    }, 0)
  }
  send(data: string) {
    if (this.readyState !== StubWebSocket.OPEN) throw new Error('socket not open')
    this.sent.push(data)
  }
  close(code = 1000) {
    this.readyState = StubWebSocket.CLOSED
    this.onclose?.({ code })
  }
}

/** Boot SW_SOURCE in a vm with the browser surface it consumes. */
function bootSw(base = ''): SwHarness {
  const caches = makeCaches()
  const clientMessages: Array<Record<string, unknown>> = []
  const clientNavigations: string[] = []
  const listeners = new Map<string, Array<(event: unknown) => void>>()
  const waitUntil: Promise<unknown>[] = []
  const warnings: string[] = []
  const harness: SwHarness & { failConnect?: boolean } = {
    caches,
    clientMessages,
    clientNavigations,
    sockets: [],
    waitUntil,
    warnings,
    dispatchMessage: (data, ports = [], source) => {
      for (const listener of listeners.get('message') ?? []) listener({ data, ports, source, waitUntil: (p: Promise<unknown>) => waitUntil.push(p) })
    },
    dispatchFetch: (request) => {
      let respondWith: Promise<Response> | undefined
      for (const listener of listeners.get('fetch') ?? []) {
        listener({ request, respondWith: (p: Promise<Response>) => { respondWith = p }, waitUntil: (p: Promise<unknown>) => waitUntil.push(p) })
      }
      if (respondWith === undefined) throw new Error('SW did not respond to fetch')
      return respondWith
    },
    sendFrame: (frame) => {
      const socket = harness.sockets.at(-1)
      socket?.onmessage?.({ data: JSON.stringify(frame) })
    },
    closeSocket: (code) => {
      const socket = harness.sockets.at(-1)
      socket?.close(code)
    },
    failNextConnect: () => { harness.failConnect = true },
  }
  const self = {
    addEventListener: (name: string, listener: (event: unknown) => void) => {
      if (!listeners.has(name)) listeners.set(name, [])
      listeners.get(name)!.push(listener)
    },
    skipWaiting: () => {},
    clients: {
      claim: async () => {},
      matchAll: async () => [{
        url: 'http://localhost/',
        postMessage: (message: Record<string, unknown>) => clientMessages.push(message),
        navigate: async (url: string) => { clientNavigations.push(url); return null },
      }],
    },
    location: { origin: 'http://localhost' },
    registration: {},
  }
  const context = createContext({
    self,
    location: self.location,
    caches: caches.api,
    crypto: webcrypto,
    WebSocket: class extends StubWebSocket { constructor(url: string) { super(url, harness) } },
    Request,
    Response,
    URL,
    Blob,
    TextEncoder,
    TextDecoder,
    DecompressionStream,
    console: { error: console.error, info: console.info, log: console.log, warn: (...args: unknown[]) => { warnings.push(args.map(String).join(' ')) } },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    btoa: (value: string) => Buffer.from(value, 'binary').toString('base64'),
    atob: (value: string) => Buffer.from(value, 'base64').toString('binary'),
  })
  new Script(swSource(base)).runInContext(context)
  return harness
}

/** Pair the SW and let the precache round trip settle against a minimal shell. */
async function pairSw(harness: SwHarness, pair: Record<string, unknown> = PAIR): Promise<void> {
  const key = await tunnelKey(pair as { k?: string; s: string })
  const responder = setInterval(() => {
    const socket = harness.sockets.at(-1)
    if (socket === undefined) return
    for (const raw of socket.sent.splice(0)) {
      const frame = JSON.parse(raw) as { id?: string; blob?: string; heartbeat?: boolean }
      if (frame.heartbeat === true) {
        socket.onmessage?.({ data: JSON.stringify({ heartbeat: true }) })
        continue
      }
      if (frame.id === undefined || frame.blob === undefined) continue
      void decryptJSON(key, frame.blob).then(async request => {
        const req = request as { path?: string }
        const body = req.path === '/'
          ? { status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.from('<html><head></head><body>app</body></html>').toString('base64') }
          : { status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ type: 'server-response', rpcId: 'boot', result: { ok: true, value: {} } })).toString('base64') }
        socket.onmessage?.({ data: JSON.stringify({ id: frame.id, blob: await encryptJSON(key, body) }) })
      })
    }
  }, 5)
  harness.dispatchMessage({ type: 'pair', pair }, [{ postMessage: () => {} }])
  await Promise.all(harness.waitUntil.splice(0))
  // The page confirms after its login request stored the session cookie; only
  // then does the SW precache (and open) the tunnel.
  harness.dispatchMessage({ type: 'pair-confirmed' }, [{ postMessage: () => {} }])
  await Promise.all(harness.waitUntil.splice(0))
  await new Promise(resolve => setTimeout(resolve, 30))
  clearInterval(responder)
}

const open: Array<() => void> = []
afterEach(() => { for (const close of open.splice(0)) close() })

// 缓存/notify 用例把心跳档拉到测试窗口之外：心跳定时器的重连/静默关闭
// 会与离线步骤交织成竞态；心跳行为由下方专测覆盖。
const CALM_PAIR = { ...PAIR, hw: 60000, hc: 60000, hj: 0 }

describe('offline read-only session cache', () => {
  it('snapshots session reads online, serves them offline with the current rpcId, and rejects writes', async () => {
    const harness = bootSw()
    await pairSw(harness, CALM_PAIR)
    const key = await tunnelKey(PAIR)
    const socket = harness.sockets.at(-1)!

    // Online: the app reads the session list; the SW snapshots the decrypted response.
    const listRequest = new Request('http://localhost/api/session/list', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-online', method: 'session/list', payload: {} }),
    })
    const listResponse = harness.dispatchFetch(listRequest)
    await new Promise(resolve => setTimeout(resolve, 10))
    const sent = JSON.parse(socket.sent.at(-1)!) as { id: string; blob: string }
    const listValue = { items: [{ sessionId: 's1', title: '会话一' }] }
    socket.onmessage?.({ data: JSON.stringify({ id: sent.id, blob: await encryptJSON(key, { status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ type: 'server-response', rpcId: 'rpc-online', result: { ok: true, value: listValue } })).toString('base64') }) }) })
    const online = await listResponse
    expect(online.status).toBe(200)
    // 快照是 fire-and-forget：轮询等它落桶，避免固定等待在负载下竞态。
    let snapshotted = false
    for (let attempt = 0; attempt < 100 && !snapshotted; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
      for (const [name, bucket] of harness.caches.buckets) {
        if (name.startsWith('dshmb-session-') && bucket.has('/api/session/list')) snapshotted = true
      }
    }
    expect(snapshotted).toBe(true)

    // Offline: the relay socket cannot connect; the cached list serves the new rpcId.
    harness.dispatchMessage({ type: 'network-state', state: 'offline' })
    harness.closeSocket(1006)
    harness.failNextConnect()
    const offlineRequest = new Request('http://localhost/api/session/list', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-offline', method: 'session/list', payload: {} }),
    })
    const offline = await harness.dispatchFetch(offlineRequest)
    expect(offline.status).toBe(200)
    const replayed = await offline.json() as { rpcId: string; result: { value: unknown } }
    expect(replayed.rpcId).toBe('rpc-offline')
    expect(replayed.result.value).toEqual(listValue)
    expect(harness.clientMessages.some(message => message.type === 'dsh-mobile-bridge:offline' && message.offline === true)).toBe(true)

    // Offline writes are refused with a clear read-only error.
    harness.failNextConnect()
    const write = await harness.dispatchFetch(new Request('http://localhost/api/session/prompt', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-write', method: 'session/prompt', payload: {} }),
    }))
    expect(write.status).toBe(503)
    expect((await write.json() as { error: string }).error).toContain('离线')
  })

  it('revalidates session reads with If-None-Match and replays the cached value on 304', async () => {
    const harness = bootSw()
    await pairSw(harness, CALM_PAIR)
    const key = await tunnelKey(PAIR)
    const socket = harness.sockets.at(-1)!
    const listValue = { items: [{ sessionId: 's1', title: '会话一' }] }
    const call = async (path: string, payload: unknown, status: number, headers: Record<string, string>, value: unknown, withBody = true) => {
      socket.sent.length = 0
      const request = new Request('http://localhost' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-' + String(Math.random()), method: path.slice('/api/'.length), payload }),
      })
      const rpcId = (JSON.parse(await request.clone().text()) as { rpcId: string }).rpcId
      const responsePromise = harness.dispatchFetch(request)
      let frame: { id: string; blob: string } | null = null
      for (let attempt = 0; attempt < 200 && frame === null; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 5))
        const raw = socket.sent[0]
        if (raw !== undefined) frame = JSON.parse(raw) as { id: string; blob: string }
      }
      if (frame === null) throw new Error('session read did not reach the relay')
      const decoded = await decryptJSON(key, frame.blob) as { headers: Record<string, string> }
      const responseBody = { type: 'server-response', rpcId, result: { ok: true, value } }
      socket.onmessage?.({ data: JSON.stringify({ id: frame.id, blob: await encryptJSON(key, { status, headers, body: withBody ? Buffer.from(JSON.stringify(responseBody)).toString('base64') : '' }) }) })
      const response = await responsePromise
      return { response, decoded, rpcId }
    }

    const first = await call('/api/session/list', {}, 200, { 'content-type': 'application/json', etag: '"list-v1"' }, listValue)
    expect(first.decoded.headers['x-dsh-rpc-etag']).toBe('1')
    expect(first.decoded.headers['if-none-match']).toBeUndefined()
    expect(first.response.status).toBe(200)
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const bucket = [...harness.caches.buckets.entries()].find(([name]) => name.startsWith('dshmb-session-'))?.[1]
      if (bucket?.has('/api/session/list')) break
      await new Promise(resolve => setTimeout(resolve, 5))
    }

    const revalidated = await call('/api/session/list', {}, 304, { etag: '"list-v1"' }, null, false)
    expect(revalidated.decoded.headers['if-none-match']).toBe('"list-v1"')
    expect(revalidated.response.status).toBe(200)
    const replayed = await revalidated.response.json() as { rpcId: string; result: { value: unknown } }
    expect(replayed.rpcId).toBe(revalidated.rpcId)
    expect(replayed.result.value).toEqual(listValue)

    const pagePayload = (beforeSeq: number) => ({ address: { kind: 'session', sessionId: 's1' }, beforeSeq })
    const page = await call('/api/session/page', pagePayload(10), 200, { 'content-type': 'application/json', etag: '"page-v1"' }, { records: [], hasMore: false })
    expect(page.decoded.headers['if-none-match']).toBeUndefined()
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const bucket = [...harness.caches.buckets.entries()].find(([name]) => name.startsWith('dshmb-session-'))?.[1]
      if (bucket?.has('/api/session/page#s1')) break
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    const otherPage = await call('/api/session/page', pagePayload(20), 200, { 'content-type': 'application/json', etag: '"page-v2"' }, { records: [], hasMore: false })
    expect(otherPage.decoded.headers['x-dsh-rpc-etag']).toBe('1')
    expect(otherPage.decoded.headers['if-none-match']).toBeUndefined()
  })

  it('revocation clears every per-pair bucket and persists the revoked state', async () => {
    const harness = bootSw()
    await pairSw(harness, CALM_PAIR)
    expect(harness.caches.buckets.size).toBeGreaterThan(0)
    harness.closeSocket(4003)
    let cleared = false
    for (let attempt = 0; attempt < 100 && !cleared; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
      cleared = ![...harness.caches.buckets.keys()].some(name => name.startsWith('dshmb-'))
    }
    expect(cleared).toBe(true)
    expect(harness.clientMessages.some(message => message.type === 'dsh-mobile-bridge:revoked')).toBe(true)
    const pairState = harness.caches.buckets.get('dsh-mobile-bridge-pair-v1')
    const stored = await pairState?.get('/bridge/.pair-state')?.json() as { revoked?: boolean }
    expect(stored.revoked).toBe(true)
  })

  it('police configuration disables the session cache entirely', async () => {
    const harness = bootSw()
    await pairSw(harness, { ...CALM_PAIR, oc: false })
    const key = await tunnelKey(PAIR)
    const socket = harness.sockets.at(-1)!
    const request = new Request('http://localhost/api/session/list', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-1', method: 'session/list', payload: {} }),
    })
    const response = harness.dispatchFetch(request)
    await new Promise(resolve => setTimeout(resolve, 10))
    const sent = JSON.parse(socket.sent.at(-1)!) as { id: string }
    socket.onmessage?.({ data: JSON.stringify({ id: sent.id, blob: await encryptJSON(key, { status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ type: 'server-response', rpcId: 'rpc-1', result: { ok: true, value: { items: [] } } })).toString('base64') }) }) })
    await response
    await new Promise(resolve => setTimeout(resolve, 20))
    expect([...harness.caches.buckets.keys()].some(name => name.startsWith('dshmb-session-'))).toBe(false)
  })
})

describe('notify frames and adaptive heartbeat', () => {
  it('decrypts unsolicited notify frames and posts the kind-level payload to windows', async () => {
    const harness = bootSw()
    await pairSw(harness, CALM_PAIR)
    const key = await tunnelKey(PAIR)
    harness.sendFrame({ id: 'n1', blob: await encryptJSON(key, { notify: { kind: 'approval-needed', sessionId: 's1' } }) })
    let push: Record<string, unknown> | undefined
    for (let attempt = 0; attempt < 100 && push === undefined; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
      push = harness.clientMessages.find(message => message.type === 'dsh-mobile-bridge:push')
    }
    expect(push?.payload).toEqual({ kind: 'approval-needed', sessionId: 's1' })
  })

  it('ignores turn-done notify frames while still posting approval-needed and turn-failed', async () => {
    const harness = bootSw()
    await pairSw(harness, CALM_PAIR)
    const key = await tunnelKey(PAIR)
    harness.sendFrame({ id: 'n2', blob: await encryptJSON(key, { notify: { kind: 'turn-done', sessionId: 's1', turn: 3, reason: 'completed' } }) })
    harness.sendFrame({ id: 'n3', blob: await encryptJSON(key, { notify: { kind: 'turn-failed', sessionId: 's1', turn: 4, reason: 'error' } }) })
    const pushes = () => harness.clientMessages.filter(message => message.type === 'dsh-mobile-bridge:push')
    for (let attempt = 0; attempt < 100 && pushes().length === 0; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    expect(pushes().map(message => message.payload)).toEqual([{ kind: 'turn-failed', sessionId: 's1', turn: 4, reason: 'error' }])
  })

  it('heartbeats on the configured tier and pauses when the shell reports offline', async () => {
    const harness = bootSw()
    await pairSw(harness, { ...PAIR, hw: 40, hc: 40, hj: 0 })
    const socket = harness.sockets.at(-1)!
    socket.sent.length = 0
    await new Promise(resolve => setTimeout(resolve, 70))
    const beats = socket.sent.map(raw => JSON.parse(raw) as { heartbeat?: boolean }).filter(frame => frame.heartbeat === true)
    expect(beats.length).toBeGreaterThan(0)

    harness.dispatchMessage({ type: 'network-state', state: 'offline' })
    socket.sent.length = 0
    await new Promise(resolve => setTimeout(resolve, 90))
    expect(socket.sent.filter(raw => (JSON.parse(raw) as { heartbeat?: boolean }).heartbeat === true)).toEqual([])
  })
})

describe('pair-confirmed handshake', () => {
  it('waits for login confirmation before opening the tunnel', async () => {
    const harness = bootSw()
    harness.dispatchMessage({ type: 'pair', pair: CALM_PAIR }, [{ postMessage: () => {} }])
    await Promise.all(harness.waitUntil.splice(0))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(harness.sockets).toHaveLength(0)
    harness.dispatchMessage({ type: 'pair-confirmed' }, [{ postMessage: () => {} }])
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(harness.sockets.length).toBeGreaterThan(0)
    harness.closeSocket(1000)
  })
})

describe('tunnel reconnect', () => {
  it('reopens the tunnel after a drop without navigating window clients', async () => {
    const harness = bootSw()
    await pairSw(harness, CALM_PAIR)
    expect(harness.clientNavigations).toEqual([])
    harness.closeSocket(1006)
    harness.dispatchMessage({ type: 'page-visible' })
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(harness.sockets.length).toBeGreaterThan(1)
    expect(harness.clientNavigations).toEqual([])
    harness.closeSocket(1000)
  })
})

describe('service worker keepalive and evaluation evidence', () => {
  function makePort() {
    const messages: unknown[] = []
    return { messages, postMessage(message: unknown) { messages.push(message) } }
  }

  it('logs sw-eval once at worker evaluation with a fresh instance id per start', () => {
    const first = bootSw()
    const evals = first.warnings.filter(line => line.startsWith('[dsh-mobile-bridge] sw-eval '))
    expect(evals).toHaveLength(1)
    expect(evals[0]).toMatch(/^\[dsh-mobile-bridge\] sw-eval \d+$/)

    const portA = makePort()
    first.dispatchMessage({ type: 'dshmb-keepalive' }, [portA])
    const idA = (portA.messages[0] as { instanceId: string }).instanceId
    expect(typeof idA).toBe('string')

    const second = bootSw()
    const portB = makePort()
    second.dispatchMessage({ type: 'dshmb-keepalive' }, [portB])
    const idB = (portB.messages[0] as { instanceId: string }).instanceId
    expect(idB).not.toBe(idA)
    expect(second.warnings.filter(line => line.startsWith('[dsh-mobile-bridge] sw-eval '))).toHaveLength(1)
  })

  it('answers keepalive pings on the transferred port with a stable instance id', () => {
    const harness = bootSw()
    const port = makePort()
    harness.dispatchMessage({ type: 'dshmb-keepalive' }, [port])
    harness.dispatchMessage({ type: 'dshmb-keepalive' }, [port])
    expect(port.messages).toHaveLength(2)
    expect(port.messages[0]).toMatchObject({ type: 'dshmb-keepalive-ack', ok: true })
    expect(port.messages[1]).toMatchObject({ type: 'dshmb-keepalive-ack', ok: true })
    expect((port.messages[1] as { instanceId: string }).instanceId).toBe((port.messages[0] as { instanceId: string }).instanceId)
  })

  it('handles keepalive without a usable port by falling back to event.source without throwing', async () => {
    const harness = bootSw()
    const sourceMessages: unknown[] = []
    const source = { postMessage: (message: unknown) => { sourceMessages.push(message) } }
    expect(() => harness.dispatchMessage({ type: 'dshmb-keepalive' }, [])).not.toThrow()
    expect(() => harness.dispatchMessage({ type: 'dshmb-keepalive' }, [{}], source)).not.toThrow()
    expect(sourceMessages).toHaveLength(1)
    expect(sourceMessages[0]).toMatchObject({ type: 'dshmb-keepalive-ack', ok: true })

    // Existing message types keep working after uncovered keepalive pings.
    const ready: unknown[] = []
    harness.dispatchMessage({ type: 'pair', pair: CALM_PAIR }, [{ postMessage: (m: unknown) => ready.push(m) }])
    await Promise.all(harness.waitUntil.splice(0))
    expect(ready).toContainEqual({ ready: true })
    harness.closeSocket(1000)
  })

  it('ships page-side keepalive soft recovery without reloading the page', () => {
    expect(SOCKET_CLIENT_SOURCE).toContain("type: 'dshmb-keepalive'")
    expect(SOCKET_CLIENT_SOURCE).toContain('PING_INTERVAL_MS = 20000')
    expect(SOCKET_CLIENT_SOURCE).toContain('ACK_TIMEOUT_MS = 6000')
    expect(SOCKET_CLIENT_SOURCE).toContain('bridgeSockets')
    expect(SOCKET_CLIENT_SOURCE).toContain('worker-restarted')
    expect(SOCKET_CLIENT_SOURCE).toContain('no-controller')
    expect(SOCKET_CLIENT_SOURCE).toContain('ack-timeout')
    expect(SOCKET_CLIENT_SOURCE).not.toContain('location.reload()')
    expect(SOCKET_CLIENT_SOURCE).not.toContain('RELOAD_KEY')
    expect(() => new Script(SOCKET_CLIENT_SOURCE)).not.toThrow()
    // Tunnel reconnect hands recovery to the page instead of navigating windows.
    expect(SW_SOURCE).not.toContain('reloadWindowsAfterReconnect')
    expect(SW_SOURCE).not.toContain('client.navigate')
  })
})

describe('prefixed relay base path (vm)', () => {
  it('strips the base prefix from relayed HTTP and websocket paths while leaving root paths intact', async () => {
    const harness = bootSw('/YJZS_TEST')
    await pairSw(harness, CALM_PAIR)
    const key = await tunnelKey(PAIR)
    const socket = harness.sockets.at(-1)!
    expect(socket.url).toBe('ws://localhost/YJZS_TEST/ws/client')

    const relayed = async (path: string) => {
      socket.sent.length = 0
      const request = new Request('http://localhost' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: 'rpc-base', method: 'me', payload: {} }),
      })
      const responsePromise = harness.dispatchFetch(request)
      let frame: { id: string; blob: string } | null = null
      for (let attempt = 0; attempt < 200 && frame === null; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 5))
        const raw = socket.sent[0]
        if (raw !== undefined) frame = JSON.parse(raw) as { id: string; blob: string }
      }
      if (frame === null) throw new Error('prefixed request did not reach the relay')
      const decoded = await decryptJSON(key, frame.blob) as { path: string }
      socket.onmessage?.({ data: JSON.stringify({ id: frame.id, blob: await encryptJSON(key, { status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ type: 'server-response', rpcId: 'rpc-base', result: { ok: true, value: {} } })).toString('base64') }) }) })
      return { decoded, response: await responsePromise }
    }

    const prefixed = await relayed('/YJZS_TEST/api/me')
    expect(prefixed.decoded.path).toBe('/api/me')
    expect(prefixed.response.status).toBe(200)
    expect((await relayed('/api/me')).decoded.path).toBe('/api/me')
    expect((await relayed('/YJZS_TESTX/api/me')).decoded.path).toBe('/YJZS_TESTX/api/me')

    socket.sent.length = 0
    const port = {
      received: [] as unknown[],
      onmessage: null as ((event: { data: unknown }) => void) | null,
      start() {},
      postMessage(message: unknown) { this.received.push(message) },
      close() {},
    }
    harness.dispatchMessage({ type: 'application-websocket', path: '/YJZS_TEST/api/stream?x=1', protocols: [] }, [port])
    let openFrame: { id: string; blob: string } | null = null
    for (let attempt = 0; attempt < 200 && openFrame === null; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 5))
      for (const raw of socket.sent) {
        const parsed = JSON.parse(raw) as { id?: string; blob?: string }
        if (parsed.id?.startsWith('w') === true && typeof parsed.blob === 'string') openFrame = { id: parsed.id, blob: parsed.blob }
      }
    }
    if (openFrame === null) throw new Error('application websocket open frame was not sent')
    const opened = await decryptJSON(key, openFrame.blob) as { kind: string; path: string; protocols: unknown }
    expect(opened).toEqual({ kind: 'websocket-open', path: '/api/stream?x=1', protocols: [] })
    socket.onmessage?.({ data: JSON.stringify({ id: openFrame.id, blob: await encryptJSON(key, { kind: 'websocket-open', protocol: '' }) }) })
    harness.closeSocket(1000)
  })
})
