/**
 * The standalone DataOps OAuth connector account: PKCE authorization, single-use callback
 * exchange, credential storage, sign-out revocation and target rotation, and the account
 * presentation. DataOps HTTP is the stubbed external boundary.
 *
 * @module tests/oauth.test
 */
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import {
  DataOpsAccount,
  OAUTH_CALLBACK_PATH,
  present,
  type DataOpsAccountOptions,
  type DataOpsAccountView,
  type DataOpsMcpServerPhase,
} from '../src/oauth.ts'

const TARGET = 'a'.repeat(43)
const ACCESS_REF = credentialRef('DATAOPS_ACCESS_TOKEN')
const TARGET_REF = credentialRef('DATAOPS_DSH_TARGET')
const ORIGIN = 'http://127.0.0.1:3080'

interface Harness {
  ctx: Context
  store: Map<string, string>
  connected: ReturnType<typeof vi.fn>
  signedOut: ReturnType<typeof vi.fn>
  restartMcp: ReturnType<typeof vi.fn>
  setServer: (phase: DataOpsMcpServerPhase | undefined) => void
}

function harness(): Harness {
  const store = new Map<string, string>()
  const connected = vi.fn(async () => {})
  const signedOut = vi.fn(async () => {})
  const restartMcp = vi.fn(async () => {})
  let server: DataOpsMcpServerPhase | undefined = 'connected'
  const ctx = {
    credentials: {
      describe: async (ref: { toString(): string }) => ({ configured: store.has(String(ref)), writable: true }),
      resolve: async (ref: { toString(): string }) => store.has(String(ref)) ? { value: store.get(String(ref)) } : undefined,
      set: async (ref: { toString(): string }, value: string) => { store.set(String(ref), value) },
      unset: async (ref: { toString(): string }) => { store.delete(String(ref)) },
    },
    webServer: { getOrigin: () => ORIGIN },
    logger: { warn: vi.fn(), info: vi.fn() },
  } as unknown as Context
  return {
    ctx,
    store,
    connected,
    signedOut,
    restartMcp,
    setServer: (phase) => { server = phase },
  }
}

function account(h: Harness, overrides: Partial<DataOpsAccountOptions> = {}): DataOpsAccount {
  return new DataOpsAccount(h.ctx, {
    serverName: 'dataops',
    accessRef: ACCESS_REF,
    targetRefKey: TARGET_REF,
    targetWritable: true,
    baseUrl: 'http://dataops.test:3100',
    callbackPath: OAUTH_CALLBACK_PATH,
    readServer: () => undefined,
    onConnected: h.connected,
    onSignedOut: h.signedOut,
    restartMcp: h.restartMcp,
    ...overrides,
  }, TARGET)
}

function operationUrl(a: DataOpsAccount): URL {
  return new URL(a.snapshot().operation?.authorizationUrl ?? '')
}

const identity = { preferred_username: 'ada', name: 'Ada', email: 'ada@example.com' }
const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('DataOpsAccount authorization', () => {
  it('starts connect with a PKCE authorization page and the loopback callback', async () => {
    const h = harness()
    const a = account(h)
    const id = await a.start('connect')
    const operation = a.snapshot().operation
    expect(operation?.id).toBe(id)
    expect(operation?.phase).toBe('waiting-browser')
    const url = operationUrl(a)
    expect(url.origin + url.pathname).toBe('http://dataops.test:3100/api/auth/dsh/authorize')
    expect(url.searchParams.get('client_id')).toBe('deepseek-harness-plus')
    expect(url.searchParams.get('target_ref')).toBe(TARGET)
    expect(url.searchParams.get('redirect_uri')).toBe(`${ORIGIN}${OAUTH_CALLBACK_PATH}`)
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('code_challenge')).toHaveLength(43)
    expect(url.searchParams.get('state')).toHaveLength(43)
    expect(url.searchParams.get('scope')).toBe('openid dataops.mcp')
    expect(url.searchParams.get('prompt')).toBe('select_account')
  })

  it('exchanges the code with the PKCE verifier, stores the shared credential, and settles succeeded', async () => {
    const h = harness()
    const a = account(h)
    await a.start('connect')
    const url = operationUrl(a)
    const state = url.searchParams.get('state') ?? ''
    const challenge = url.searchParams.get('code_challenge') ?? ''
    const calls: { url: string; form?: URLSearchParams; authorization?: string }[] = []
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = String(input)
      if (target.endsWith('/api/auth/dsh/token')) {
        const form = init?.body instanceof URLSearchParams ? init.body : undefined
        calls.push({ url: target, ...(form === undefined ? {} : { form }) })
        return new Response(JSON.stringify({ access_token: 'tok', token_type: 'Bearer', expires_in: 3600, scope: 'openid dataops.mcp' }), { status: 200 })
      }
      if (target.endsWith('/api/auth/dsh/userinfo')) {
        calls.push({ url: target, authorization: (init?.headers as Record<string, string> | undefined)?.authorization })
        return new Response(JSON.stringify(identity), { status: 200 })
      }
      throw new Error('unexpected fetch ' + target)
    }) as unknown as typeof fetch

    const outcome = await a.exchangeAuthorization(state, 'code-1', false)
    expect(outcome).toBe('succeeded')
    expect(h.store.get('DATAOPS_ACCESS_TOKEN')).toBe('tok')
    expect(h.connected).toHaveBeenCalledOnce()
    expect(a.snapshot().result?.outcome).toBe('succeeded')
    expect(a.snapshot().operation).toBeUndefined()
    expect(a.snapshot().account.account).toEqual({ username: 'ada', displayName: 'Ada', email: 'ada@example.com' })

    const token = calls.find(call => call.url.endsWith('/api/auth/dsh/token'))
    expect(token?.form?.get('grant_type')).toBe('authorization_code')
    expect(token?.form?.get('code')).toBe('code-1')
    expect(token?.form?.get('client_id')).toBe('deepseek-harness-plus')
    expect(token?.form?.get('redirect_uri')).toBe(`${ORIGIN}${OAUTH_CALLBACK_PATH}`)
    const verifier = token?.form?.get('code_verifier') ?? ''
    expect(createHash('sha256').update(verifier, 'ascii').digest('base64url')).toBe(challenge)
    expect(calls.find(call => call.url.endsWith('/api/auth/dsh/userinfo'))?.authorization).toBe('Bearer tok')
  })

  it('consumes the state once so a replayed callback cannot exchange again', async () => {
    const h = harness()
    const a = account(h)
    await a.start('connect')
    const state = operationUrl(a).searchParams.get('state') ?? ''
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input)
      if (target.endsWith('/api/auth/dsh/token')) {
        return new Response(JSON.stringify({ access_token: 'tok', token_type: 'Bearer', expires_in: 3600, scope: 'openid dataops.mcp' }), { status: 200 })
      }
      if (target.endsWith('/api/auth/dsh/userinfo')) return new Response(JSON.stringify(identity), { status: 200 })
      throw new Error('unexpected fetch ' + target)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch
    await expect(a.exchangeAuthorization(state, 'code-1', false)).resolves.toBe('succeeded')
    await expect(a.exchangeAuthorization(state, 'code-1', false)).resolves.toBe('failed')
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/api/auth/dsh/token'))).toHaveLength(1)
  })

  it('leaves an active transaction untouched for an unknown state', async () => {
    const h = harness()
    const a = account(h)
    await a.start('connect')
    await expect(a.exchangeAuthorization('not-a-pending-state', 'code-1', false)).resolves.toBe('failed')
    expect(a.snapshot().operation?.phase).toBe('waiting-browser')
  })

  it('settles cancelled when DataOps returns an authorization error without calling the token endpoint', async () => {
    const h = harness()
    const a = account(h)
    await a.start('connect')
    const state = operationUrl(a).searchParams.get('state') ?? ''
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch
    await expect(a.exchangeAuthorization(state, null, true)).resolves.toBe('cancelled')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(h.store.has('DATAOPS_ACCESS_TOKEN')).toBe(false)
    expect(a.snapshot().result?.outcome).toBe('cancelled')
  })

  it('expires a pending transaction after the ten minute window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-17T00:00:00Z'))
    const h = harness()
    const a = account(h)
    await a.start('connect')
    const state = operationUrl(a).searchParams.get('state') ?? ''
    vi.setSystemTime(new Date('2026-12-17T00:11:00Z'))
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch
    await expect(a.exchangeAuthorization(state, 'code-1', false)).resolves.toBe('failed')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('cancels a waiting connect and clears the transaction', async () => {
    const h = harness()
    const a = account(h)
    const id = await a.start('connect')
    await a.cancel(id)
    expect(a.snapshot().result?.outcome).toBe('cancelled')
    expect(a.snapshot().operation).toBeUndefined()
  })

  it('refuses a second concurrent operation', async () => {
    const h = harness()
    const a = account(h)
    await a.start('connect')
    await expect(a.start('connect')).rejects.toThrow('an operation is already running')
  })

  it('signs out by revoking, clearing the credential, rotating a writable target, and running the callback', async () => {
    const h = harness()
    h.store.set('DATAOPS_ACCESS_TOKEN', 'tok')
    h.store.set('DATAOPS_DSH_TARGET', TARGET)
    const a = account(h)
    const revoked: string[] = []
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/api/auth/dsh/revoke')) {
        revoked.push(String(init?.body))
        return new Response('{}', { status: 200 })
      }
      throw new Error('unexpected fetch ' + String(input))
    }) as unknown as typeof fetch
    await a.start('sign-out')
    expect(revoked[0]).toContain('token=tok')
    expect(h.store.has('DATAOPS_ACCESS_TOKEN')).toBe(false)
    expect(h.store.get('DATAOPS_DSH_TARGET')).not.toBe(TARGET)
    expect(h.signedOut).toHaveBeenCalledOnce()
    expect(a.snapshot().result?.outcome).toBe('succeeded')
  })

  it('retry restarts the local DataOps MCP client', async () => {
    const h = harness()
    const a = account(h)
    await a.start('retry')
    expect(h.restartMcp).toHaveBeenCalledOnce()
    expect(a.snapshot().result?.outcome).toBe('succeeded')
  })
})

function view(overrides: Partial<DataOpsAccountView['account']> = {}, rest: Partial<DataOpsAccountView> = {}): DataOpsAccountView {
  return {
    account: {
      credential: { configured: false, writable: true },
      targetWritable: true,
      account: null,
      server: undefined,
      ...overrides,
    },
    ...rest,
  }
}

describe('present', () => {
  const connectedAccount = { username: 'ada', displayName: 'Ada', email: 'ada@example.com' }

  it('shows Connect when no grant exists', () => {
    const display = present(view())
    expect(display.phase).toBe('disconnected')
    expect(display.connect).toEqual({ kind: 'start', operation: 'connect' })
  })

  it('shows a connected account with Authorize again and Sign out', () => {
    const display = present(view({ credential: { configured: true, writable: true }, account: connectedAccount, server: 'connected' }))
    expect(display.phase).toBe('connected')
    expect(display.buttons.map(button => button.command)).toEqual([
      { kind: 'start', operation: 'connect' },
      { kind: 'start', operation: 'sign-out' },
    ])
    expect(display.buttons[1]?.confirm).toBeDefined()
  })

  it('offers Connect again when userinfo rejected the saved grant', () => {
    const display = present(view({ credential: { configured: true, writable: true }, account: null, server: 'connected' }))
    expect(display.phase).toBe('disconnected')
    expect(display.buttons[0]?.command).toEqual({ kind: 'start', operation: 'connect' })
  })

  it('shows Open and Cancel while waiting for the browser', () => {
    const display = present(view({}, {
      operation: { id: 'op', kind: 'connect', phase: 'waiting-browser', cancellable: true, authorizationUrl: 'http://dataops.test:3100/authorize' },
    }))
    expect(display.phase).toBe('connecting')
    expect(display.buttons.map(button => button.command.kind)).toEqual(['open', 'cancel'])
  })

  it('offers Retry when the local MCP client failed', () => {
    const display = present(view({ credential: { configured: true, writable: true }, account: connectedAccount, server: 'failed' }))
    expect(display.phase).toBe('unavailable')
    expect(display.buttons[0]?.command).toEqual({ kind: 'start', operation: 'retry' })
  })
})