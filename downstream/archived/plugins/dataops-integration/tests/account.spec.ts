/**
 * The standalone DataOps connector account: the display mapping and the OAuth
 * operation lifecycle (connect PKCE transaction, code exchange, sign-out
 * revocation/target rotation, cancel). The DataOps HTTP API is the stubbed
 * external boundary; the credential provider and MCP manager are consumed
 * through their seam contracts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { McpManagedServerView } from '@deepseek-ai/dsh-mcp-manager/types'
import { DataOpsAccount, present, type DataOpsAccountView } from '../src/account.ts'

const TARGET = 'a'.repeat(43)
const ACCESS_REF = credentialRef('DATAOPS_MCP_TOKEN')
const TARGET_REF = credentialRef('DATAOPS_DSH_TARGET')

interface FakeHarness {
  ctx: Context
  store: Map<string, string>
  servers: McpManagedServerView[]
  restart: ReturnType<typeof vi.fn>
  emit: (name: string) => void
}

function harness(options: { targetWritable?: boolean } = {}): FakeHarness {
  const store = new Map<string, string>()
  const servers: McpManagedServerView[] = []
  const statusListeners = new Set<(name: string) => void>()
  const restart = vi.fn(async () => {})
  const ctx = {
    credentials: {
      describe: async (ref: { toString(): string }) => ({ configured: store.has(String(ref)), writable: true }),
      resolve: async (ref: { toString(): string }) => store.has(String(ref)) ? { value: store.get(String(ref)) } : undefined,
      set: async (ref: { toString(): string }, value: string) => { store.set(String(ref), value) },
      unset: async (ref: { toString(): string }) => { store.delete(String(ref)) },
    },
    mcpManager: { list: () => servers, restart },
    webServer: { host: '127.0.0.1', port: 3080 },
    on: (event: string, listener: (name: string) => void) => {
      if (event !== 'mcp-manager/status') throw new Error('unexpected event ' + event)
      statusListeners.add(listener)
      return () => { statusListeners.delete(listener) }
    },
    logger: { warn: () => {}, info: () => {} },
  } as unknown as Context
  return { ctx, store, servers, restart, emit: (name) => { for (const listener of statusListeners) listener(name) } }
}

function account(h: FakeHarness, targetWritable = true): DataOpsAccount {
  return new DataOpsAccount(h.ctx, {
    serverName: 'dataops',
    accessRef: ACCESS_REF,
    targetRefKey: TARGET_REF,
    targetWritable,
    baseUrl: 'http://127.0.0.1:3000',
    callbackPath: '/integrations/dataops/callback',
  }, TARGET)
}

function connectedServer(): McpManagedServerView {
  return { name: 'dataops', configured: true, status: { state: 'connected', toolCount: 3, connectedAt: 1 } }
}

const identity = { username: 'ada', displayName: 'Ada', email: 'ada@example.com' }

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

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe('present', () => {
  it('shows a connected account with Authorize again and Sign out and its identity', () => {
    const display = present(view({ credential: { configured: true, writable: true }, account: identity, server: connectedServer() }))
    expect(display.phase).toBe('connected')
    expect(display.buttons.map(button => button.command)).toEqual([
      { kind: 'start', operation: 'connect' },
      { kind: 'start', operation: 'sign-out' },
    ])
    expect(display.buttons[1]?.confirm).toBeDefined()
    expect(display.notes[0]?.text).toContain('ada@example.com')
  })

  it('offers Connect when no grant exists', () => {
    const display = present(view())
    expect(display.phase).toBe('disconnected')
    expect(display.connect).toEqual({ kind: 'start', operation: 'connect' })
    expect(display.buttons[0]?.command).toEqual({ kind: 'start', operation: 'connect' })
  })

  it('offers Connect again when userinfo rejected the saved grant', () => {
    const display = present(view({ credential: { configured: true, writable: true }, account: null, server: connectedServer() }))
    expect(display.phase).toBe('disconnected')
    expect(display.buttons[0]?.command).toEqual({ kind: 'start', operation: 'connect' })
  })

  it('shows an administrator-managed credential as unavailable without actions', () => {
    const display = present(view({ credential: { configured: true, writable: false }, account: identity, server: connectedServer() }))
    expect(display.phase).toBe('connected')
    expect(display.buttons).toEqual([])
    const managed = present(view({ credential: { configured: false, writable: false } }))
    expect(managed.phase).toBe('unavailable')
    expect(managed.buttons).toEqual([])
  })

  it('shows Open and Cancel while waiting for the browser', () => {
    const display = present(view({}, {
      operation: { id: 'op' as never, kind: 'connect', phase: 'waiting-browser', cancellable: true, authorizationUrl: 'http://127.0.0.1:3000/authorize' },
    }))
    expect(display.phase).toBe('connecting')
    expect(display.buttons.map(button => button.command.kind)).toEqual(['open', 'cancel'])
  })

  it('offers Retry when the managed server stopped', () => {
    const display = present(view({ credential: { configured: true, writable: true }, account: identity, server: { name: 'dataops', configured: true, status: { state: 'closed', result: { closeConfirmed: true } } as never } }))
    expect(display.phase).toBe('unavailable')
    expect(display.buttons[0]?.command).toEqual({ kind: 'start', operation: 'retry' })
  })
})

describe('DataOpsAccount operations', () => {
  it('starts connect with a PKCE authorization page carrying the target and callback', async () => {
    const h = harness()
    const a = account(h)
    const id = await a.start('connect')
    const operation = a.snapshot().operation
    expect(operation?.id).toBe(id)
    expect(operation?.phase).toBe('waiting-browser')
    const url = new URL(operation?.authorizationUrl ?? '')
    expect(url.pathname).toBe('/api/auth/dsh/authorize')
    expect(url.searchParams.get('target_ref')).toBe(TARGET)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:3080/integrations/dataops/callback')
    expect(url.searchParams.get('state')).toBeTruthy()
  })

  it('exchanges the code, stores the credential, and settles succeeded', async () => {
    const h = harness()
    const a = account(h)
    await a.start('connect')
    const state = new URL(a.snapshot().operation?.authorizationUrl ?? '').searchParams.get('state') ?? ''
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/auth/dsh/token')) {
        return new Response(JSON.stringify({ access_token: 'tok', token_type: 'Bearer', expires_in: 3600, scope: 'openid dataops.mcp' }), { status: 200 })
      }
      if (url.includes('/api/auth/dsh/userinfo')) {
        return new Response(JSON.stringify({ preferred_username: 'ada', name: 'Ada', email: 'ada@example.com' }), { status: 200 })
      }
      throw new Error('unexpected fetch ' + url)
    }) as unknown as typeof fetch
    const outcome = await a.exchangeAuthorization(state, 'code-1', false)
    expect(outcome).toBe('succeeded')
    expect(h.store.get('DATAOPS_MCP_TOKEN')).toBe('tok')
    expect(a.snapshot().result?.outcome).toBe('succeeded')
    expect(a.snapshot().operation).toBeUndefined()
  })

  it('settles cancelled when DataOps returns an authorization error', async () => {
    const h = harness()
    const a = account(h)
    await a.start('connect')
    const state = new URL(a.snapshot().operation?.authorizationUrl ?? '').searchParams.get('state') ?? ''
    const outcome = await a.exchangeAuthorization(state, null, true)
    expect(outcome).toBe('cancelled')
    expect(a.snapshot().result?.outcome).toBe('cancelled')
    expect(h.store.has('DATAOPS_MCP_TOKEN')).toBe(false)
  })

  it('cancels a waiting connect and clears the transaction', async () => {
    const h = harness()
    const a = account(h)
    const id = await a.start('connect')
    await a.cancel(id)
    expect(a.snapshot().result?.outcome).toBe('cancelled')
    expect(a.snapshot().operation).toBeUndefined()
  })

  it('signs out by revoking, clearing the credential, and rotating a writable target', async () => {
    const h = harness()
    h.store.set('DATAOPS_MCP_TOKEN', 'tok')
    h.store.set('DATAOPS_DSH_TARGET', TARGET)
    const a = account(h, true)
    const revoked: string[] = []
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/auth/dsh/revoke')) {
        revoked.push(String(init?.body))
        return new Response('{}', { status: 200 })
      }
      throw new Error('unexpected fetch ' + url)
    }) as unknown as typeof fetch
    await a.start('sign-out')
    expect(revoked[0]).toContain('token=tok')
    expect(h.store.has('DATAOPS_MCP_TOKEN')).toBe(false)
    expect(h.store.get('DATAOPS_DSH_TARGET')).not.toBe(TARGET)
    expect(a.snapshot().result?.outcome).toBe('succeeded')
  })

  it('retry restarts the managed server', async () => {
    const h = harness()
    const a = account(h)
    await a.start('retry')
    expect(h.restart).toHaveBeenCalledWith('dataops')
    expect(a.snapshot().result?.outcome).toBe('succeeded')
  })
})