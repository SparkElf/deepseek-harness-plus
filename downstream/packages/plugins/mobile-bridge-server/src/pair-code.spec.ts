/**
 * Pair-code login and bridge-service selection: a phone that only knows the
 * six-character code fetches the sealed E2EE pairing payload from the relay,
 * while the existing QR/email-challenge login stays unchanged.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { Script } from 'node:vm'
import type { AddressInfo } from 'node:net'
import WebSocket from 'ws'
import { createBridgeServer, type CodeMailer } from './server.ts'
import { UserStore } from './store.ts'
import { CLIENT_SOURCE } from './phone.ts'

const open: Array<{ close: () => void }> = []
afterEach(() => { for (const entry of open.splice(0)) entry.close() })

const startServer = async (mailer?: CodeMailer) => {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-pair-code-'))
  const store = new UserStore(join(dir, 'users.json'), 'test-secret-at-least-16-chars')
  const server = createBridgeServer(store, mailer === undefined ? {} : { mailer })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  open.push({ close: () => { server.close(); rmSync(dir, { recursive: true, force: true }) } })
  return { base: 'http://127.0.0.1:' + String(port), wsBase: 'ws://127.0.0.1:' + String(port) }
}

const identities = () => ({ bridgeId: randomBytes(16).toString('hex'), bridgeToken: randomBytes(32).toString('hex') })

const sealedFixture = () => Buffer.from('sealed-pairing-secret-payload-0123456789').toString('base64')

const post = (url: string, body: unknown) => fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

/** Register a desktop ticket and open its relay socket, returning the ticket credentials. */
async function startDesktop(base: string, wsBase: string, extra: Record<string, unknown> = {}) {
  const identity = identities()
  const started = await post(base + '/bridge/api/bridge/start', { ...identity, ...extra })
  const ticket = await started.json() as { code: string; refreshToken: string; expiresAt: number }
  const desktop = new WebSocket(wsBase + '/ws/bridge?bridgeId=' + identity.bridgeId, {
    headers: { authorization: 'Bearer ' + ticket.refreshToken },
  })
  await new Promise<void>((resolve, reject) => { desktop.on('open', () => resolve()); desktop.on('error', reject) })
  open.push({ close: () => desktop.close() })
  return { identity, ticket, desktop }
}

describe('pairing code secret relay contract', () => {
  it('exposes the sealed secret only after desktop upload, and consumes the ticket on login', async () => {
    const { base, wsBase } = await startServer()
    const { identity, ticket } = await startDesktop(base, wsBase)
    const sealedSecret = sealedFixture()

    const beforeUpload = await post(base + '/bridge/api/pair/code', { code: ticket.code })
    expect(beforeUpload.status).toBe(401)
    expect(await beforeUpload.json()).toEqual({ error: 'pairing code requires QR scan' })

    const uploaded = await post(base + '/bridge/api/bridge/secret', {
      bridgeId: identity.bridgeId, bridgeToken: identity.bridgeToken, code: ticket.code, sealedSecret,
    })
    expect(uploaded.status).toBe(200)
    expect(await uploaded.json()).toEqual({ stored: true })

    const fetched = await post(base + '/bridge/api/pair/code', { code: ticket.code })
    expect(fetched.status).toBe(200)
    expect(await fetched.json()).toEqual({ sealedSecret, expiresAt: ticket.expiresAt })

    const login = await post(base + '/bridge/api/login/bridge', { code: ticket.code })
    expect(login.status).toBe(200)
    expect((await login.json() as { token: string }).token).toBeTruthy()

    const used = await post(base + '/bridge/api/pair/code', { code: ticket.code })
    expect(used.status).toBe(401)
    expect(await used.json()).toEqual({ error: 'pairing code already used' })
  })

  it('rejects uploads with wrong bridge credentials or malformed sealed secrets', async () => {
    const { base, wsBase } = await startServer()
    const { identity, ticket } = await startDesktop(base, wsBase)
    const wrongBridge = await post(base + '/bridge/api/bridge/secret', {
      bridgeId: identity.bridgeId, bridgeToken: '0'.repeat(64), code: ticket.code, sealedSecret: sealedFixture(),
    })
    expect(wrongBridge.status).toBe(401)
    const malformed = await post(base + '/bridge/api/bridge/secret', {
      bridgeId: identity.bridgeId, bridgeToken: identity.bridgeToken, code: ticket.code, sealedSecret: 'not base64!',
    })
    expect(malformed.status).toBe(401)
    expect(await malformed.json()).toEqual({ error: 'invalid sealed pairing secret' })
  })

  it('rotates the code with its sealed secret and expires the old one', async () => {
    const { base, wsBase } = await startServer()
    const { identity, ticket } = await startDesktop(base, wsBase)
    const first = sealedFixture()
    expect((await post(base + '/bridge/api/bridge/secret', {
      bridgeId: identity.bridgeId, bridgeToken: identity.bridgeToken, code: ticket.code, sealedSecret: first,
    })).status).toBe(200)

    const rotated = await post(base + '/bridge/api/bridge/rotate', {
      bridgeId: identity.bridgeId, code: ticket.code, refreshToken: ticket.refreshToken,
    })
    expect(rotated.status).toBe(200)
    const next = await rotated.json() as { code: string }
    expect(next.code).not.toBe(ticket.code)
    expect((await post(base + '/bridge/api/pair/code', { code: ticket.code })).status).toBe(401)

    const second = Buffer.from('rotated-sealed-pairing-secret-payload-0123456789').toString('base64')
    expect((await post(base + '/bridge/api/bridge/secret', {
      bridgeId: identity.bridgeId, bridgeToken: identity.bridgeToken, code: next.code, sealedSecret: second,
    })).status).toBe(200)
    const fetched = await post(base + '/bridge/api/pair/code', { code: next.code })
    expect(await fetched.json()).toMatchObject({ sealedSecret: second })
  })

  it('keeps the email two-factor challenge after the sealed secret is fetched', async () => {
    const mails: Array<{ email: string; code: string }> = []
    const { base, wsBase } = await startServer(async (email, code) => { mails.push({ email, code }) })
    const { identity, ticket } = await startDesktop(base, wsBase, { email2fa: 'owner@example.com' })
    expect((await post(base + '/bridge/api/bridge/secret', {
      bridgeId: identity.bridgeId, bridgeToken: identity.bridgeToken, code: ticket.code, sealedSecret: sealedFixture(),
    })).status).toBe(200)
    expect((await post(base + '/bridge/api/pair/code', { code: ticket.code })).status).toBe(200)
    expect(mails).toHaveLength(0)

    const login = await post(base + '/bridge/api/login/bridge', { code: ticket.code })
    expect(login.status).toBe(200)
    expect(await login.json()).toEqual({ challenge: 'email' })
    expect(mails).toHaveLength(1)
    const verify = await post(base + '/bridge/api/login/bridge/verify', { code: ticket.code, emailCode: mails[0]!.code })
    expect(verify.status).toBe(200)
    expect((await verify.json() as { token: string }).token).toBeTruthy()
  })
})

describe('phone landing surface', () => {
  it('presents bridge service selection and direct pairing-code login on the first screen', async () => {
    const { base } = await startServer()
    const html = await (await fetch(base + '/bridge/')).text()
    expect(html).toContain('id="serviceSelect"')
    expect(html).toContain('tokensfree（https://www.tokensfree.eu.cc）')
    expect(html).toContain('id="serviceUrl"')
    expect(html).toContain('id="pairConnect"')
    expect(html).toContain('id="pc"')
    expect(html).not.toContain('id="x" role="alert"></p></section></main>')
    expect(CLIENT_SOURCE).toContain("api('/api/pair/code'")
    expect(CLIENT_SOURCE).toContain('openPairingSecret')
    expect(CLIENT_SOURCE).toContain("localStorage.setItem('dshmb-bridge-url'")
    expect(() => new Script(CLIENT_SOURCE)).not.toThrow()
  })
})
