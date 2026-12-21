/**
 * Pair-code pairing chain over a real relay + plugin composition: the desktop
 * seals the E2EE pairing payload under each ticket code, the phone asks the
 * relay for that sealed secret, decrypts it with the code alone, and the
 * existing QR/email-challenge login still consumes the same ticket.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { Context, Service } from '@deepseek-ai/cordis'
import { createBridgeServer } from '../../mobile-bridge-server/src/server.ts'
import { UserStore } from '../../mobile-bridge-server/src/store.ts'
import * as MobileBridge from '../src/index.ts'
import { openPairingSecret, sealPairingSecret } from '../src/crypto.ts'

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

const post = (url: string, body: unknown) => fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

interface StatusView { connected: boolean; pairingCode: string; qrUrl: string }

async function bootBridge(config: Record<string, unknown> = {}, relayBasePath = '') {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-pair-code-chain-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  const store = new UserStore(join(dir, 'relay-users.json'), 'test-secret-at-least-16-chars')
  const server = createBridgeServer(store, relayBasePath === '' ? {} : { basePath: relayBasePath })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + String((server.address() as AddressInfo).port) + relayBasePath
  const ctx = new Context()
  await ctx.plugin(WebServerStub)
  const web = ctx.get('webServer') as WebServerStub
  await ctx.plugin(MobileBridge, { serverUrl: base, autoConnect: true, autoReconnect: false, localPort: 3080, ...config })
  cleanup.push(async () => {
    await ctx.fiber.dispose()
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections() })
    rmSync(dir, { recursive: true, force: true })
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
  })
  const statusOf = (): StatusView => {
    const route = web.routes.find(entry => entry.path === '/mobile')!
    let body = ''
    route.handler(
      { method: 'GET', url: '/mobile/bridge/status', headers: {}, on: () => {} },
      { writeHead: () => {}, end: (chunk?: string) => { body = chunk ?? '' } },
    )
    return JSON.parse(body) as StatusView
  }
  const waitFor = async (predicate: () => boolean): Promise<void> => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    throw new Error('bridge composition did not reach the expected state')
  }
  await waitFor(() => statusOf().connected && statusOf().qrUrl !== '')
  return { base, statusOf, waitFor }
}

describe('sealed pairing secret crypto', () => {
  it('round-trips under the code and rejects a different code', async () => {
    const sealed = await sealPairingSecret('a1b2c3', { s: 'bridge-secret', oc: true })
    await expect(openPairingSecret('a1b2c3', sealed)).resolves.toEqual({ s: 'bridge-secret', oc: true })
    await expect(openPairingSecret('ffffff', sealed)).rejects.toThrow()
  })
})

describe('pair-code chain', () => {
  it('keeps a configured path prefix on API calls and pairing URLs', async () => {
    const { base, statusOf, waitFor } = await bootBridge({}, '/YJZS_TEST')
    const status = statusOf()
    expect(status.connected).toBe(true)
    expect(status.qrUrl.startsWith(base + '/bridge/#')).toBe(true)
    const qrPair = JSON.parse(decodeURIComponent(status.qrUrl.slice(status.qrUrl.indexOf('#') + 1))) as { u: string; c: string }
    expect(qrPair.u).toBe(base)
    const fetched = await post(base + '/bridge/api/pair/code', { code: qrPair.c })
    expect(fetched.status).toBe(200)
    const login = await post(base + '/bridge/api/login/bridge', { code: qrPair.c })
    expect(login.status).toBe(200)
    await waitFor(() => statusOf().pairingCode !== '' && statusOf().pairingCode !== qrPair.c)
  }, 15_000)

  it('publishes a sealed secret for each rotated code that decrypts to the same E2EE secret', async () => {
    const { base, statusOf, waitFor } = await bootBridge()
    const first = statusOf()
    const qrPair = JSON.parse(decodeURIComponent(first.qrUrl.slice(first.qrUrl.indexOf('#') + 1))) as { c: string; s: string }
    const fetched = await post(base + '/bridge/api/pair/code', { code: qrPair.c })
    expect(fetched.status).toBe(200)
    const { sealedSecret, expiresAt } = await fetched.json() as { sealedSecret: string; expiresAt: number }
    const payload = await openPairingSecret(qrPair.c, sealedSecret) as Record<string, unknown>
    expect(payload).toMatchObject({
      u: base, c: qrPair.c, b: qrPair.c, s: qrPair.s, k: '',
      oc: true, ocn: 5, ocm: 50, oct: 7, hw: 30000, hc: 50000, hj: 10000,
    })
    expect(payload.exp).toBe(expiresAt)

    const login = await post(base + '/bridge/api/login/bridge', { code: qrPair.c })
    expect(login.status).toBe(200)
    await waitFor(() => statusOf().pairingCode !== '' && statusOf().pairingCode !== qrPair.c)
    const rotated = statusOf()
    const nextFetched = await post(base + '/bridge/api/pair/code', { code: rotated.pairingCode })
    expect(nextFetched.status).toBe(200)
    const nextPayload = await openPairingSecret(rotated.pairingCode, (await nextFetched.json() as { sealedSecret: string }).sealedSecret) as Record<string, unknown>
    expect(nextPayload.s).toBe(qrPair.s)
    expect(nextPayload.c).toBe(rotated.pairingCode)
    expect((await post(base + '/bridge/api/pair/code', { code: qrPair.c })).status).toBe(401)
  }, 15_000)

  it('omits the empty-passphrase marker when the desktop sets a user passphrase', async () => {
    const { base, statusOf } = await bootBridge({ userKey: 'desktop-passphrase' })
    const status = statusOf()
    const qrPair = JSON.parse(decodeURIComponent(status.qrUrl.slice(status.qrUrl.indexOf('#') + 1))) as { c: string; s: string }
    expect(qrPair).not.toHaveProperty('k')
    const sealedSecret = (await (await post(base + '/bridge/api/pair/code', { code: qrPair.c })).json() as { sealedSecret: string }).sealedSecret
    const payload = await openPairingSecret(qrPair.c, sealedSecret) as Record<string, unknown>
    expect(payload).not.toHaveProperty('k')
    expect(payload.s).toBe(qrPair.s)
  }, 15_000)
})
