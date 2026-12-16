/**
 * Standalone Host wiring: environment detection selects OAuth, the callback route is reachable
 * without a DSH cookie while remaining bound to the single-use PKCE state, the token lands in
 * the shared credential so the MCP client mounts, and the connection/status routes expose the
 * state the desktop client polls.
 *
 * @module tests/oauth-routes.test
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetAuthState } from '../src/auth-state.ts'
import {
  apply,
  DATAOPS_MANAGED_PACKAGE,
  MANAGED_AUTH_PATH,
  type Config,
} from '../src/index.ts'
import {
  OAUTH_CALLBACK_PATH,
  OAUTH_CONNECTION_PATH,
  OAUTH_START_PATH,
  type DataOpsAccountView,
} from '../src/oauth.ts'

interface Route {
  path: string
  auth?: unknown
  handler: (request: unknown, response: unknown) => Promise<void>
}

interface ConnectorRegistration {
  key: string
  packageName: string
  operations: readonly { kind: string }[]
  source: { snapshot(): DataOpsAccountView }
}

function responseRecorder() {
  const written: Array<{ status: number; body: string; headers?: Record<string, unknown> }> = []
  return {
    written,
    response: {
      writeHead: (status: number, headers?: Record<string, unknown>) => { written.push({ status, body: '', ...(headers === undefined ? {} : { headers }) }) },
      end: (body?: string) => {
        if (body !== undefined && written.length > 0) written[written.length - 1]!.body = body
      },
      setHeader: () => undefined,
    },
  }
}

function harness() {
  const routes = new Map<string, Route>()
  const registrations: ConnectorRegistration[] = []
  const plugins: Array<{ name: unknown; config: Record<string, unknown> }> = []
  const store = new Map<string, string>()
  const services: Record<string, unknown> = {
    credentials: {
      describe: async (ref: { toString(): string }) => ({ configured: store.has(String(ref)), writable: true }),
      resolve: async (ref: { toString(): string }) => store.has(String(ref)) ? { value: store.get(String(ref)) } : undefined,
      set: async (ref: { toString(): string }, value: string) => { store.set(String(ref), value) },
      unset: async (ref: { toString(): string }) => { store.delete(String(ref)) },
    },
    webServer: {
      getOrigin: () => 'http://127.0.0.1:3080',
      register: (route: Route) => { routes.set(route.path, route); return () => undefined },
    },
    connectorAccounts: {
      register: (registration: ConnectorRegistration) => {
        registrations.push(registration)
        return () => undefined
      },
    },
    settings: { describe: () => [], update: async () => undefined },
    skills: { list: () => [], registerProvider: () => () => undefined },
    tools: { register: () => () => undefined },
    approval: {},
    agents: { list: () => [], get: vi.fn(), resume: vi.fn() },
  }
  const cleanups: Array<() => void> = []
  const context = {
    get credentials() { return services.credentials },
    get webServer() { return services.webServer },
    get settings() { return services.settings },
    get skills() { return services.skills },
    get tools() { return services.tools },
    get approval() { return services.approval },
    get agents() { return services.agents },
    effect: (factory: () => unknown) => {
      const result = factory()
      if (typeof result === 'function') cleanups.push(result as () => void)
      return () => undefined
    },
    on: () => () => undefined,
    plugin: (name: unknown, config: Record<string, unknown>) => {
      plugins.push({ name, config })
      return { uid: 1, await: async () => undefined, dispose: async () => undefined }
    },
    inject: (names: readonly string[], callback: (scope: unknown) => void) => {
      if (names.includes('connectorAccounts')) {
        const scope = {
          connectorAccounts: services.connectorAccounts,
          effect: (factory: () => unknown) => {
            const result = factory()
            if (typeof result === 'function') cleanups.push(result as () => void)
            return () => undefined
          },
        }
        callback(scope)
      }
      return {}
    },
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
  }
  return { context, routes, registrations, plugins, store, cleanups }
}

const CONFIG = {
  baseUrl: 'http://dataops.test:3100',
  webBaseUrl: '',
  authMode: 'standalone',
  serverName: 'dataops',
  credentialRef: 'DATAOPS_ACCESS_TOKEN',
  targetCredentialRef: 'DATAOPS_DSH_TARGET',
  callbackOrigin: '',
  toolCallTimeoutMs: 300_000,
  distributedSettingsNamespaces: [],
} as unknown as Config

const MANAGED_CONFIG = { ...CONFIG, authMode: 'auto' } as unknown as Config

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function stubAuthGateway(options: { token?: string } = {}) {
  let tokenCalls = 0
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith('/api/auth/dsh/token')) {
      tokenCalls += 1
      const form = init?.body instanceof URLSearchParams ? init.body : undefined
      expect(form?.get('grant_type')).toBe('authorization_code')
      return jsonResponse({ access_token: options.token ?? 'delegated-token', token_type: 'Bearer', expires_in: 3600, scope: 'openid dataops.mcp' })
    }
    if (url.endsWith('/api/auth/dsh/userinfo')) {
      return jsonResponse({ preferred_username: 'ada', name: 'Ada', email: 'ada@example.com' })
    }
    return jsonResponse({ error: 'not found' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, tokenCalls: () => tokenCalls }
}

const environment = { ...process.env }

beforeEach(() => {
  resetAuthState()
})

afterEach(() => {
  vi.unstubAllGlobals()
  for (const key of ['DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL', 'DATAOPS_AI_WORKSPACE_INTERNAL_TOKEN', 'DATAOPS_AI_WORKSPACE_USER_ID']) {
    if (environment[key] === undefined) delete process.env[key]
    else process.env[key] = environment[key]
  }
})

describe('standalone OAuth Host wiring', () => {
  it('registers the anonymous callback, start, connection, and connector account routes', async () => {
    const h = harness()
    await apply(h.context as never, CONFIG)

    expect(h.routes.get(OAUTH_CALLBACK_PATH)?.auth).toBe('anonymous')
    expect(h.routes.has(OAUTH_START_PATH)).toBe(true)
    expect(h.routes.has(OAUTH_CONNECTION_PATH)).toBe(true)
    expect(h.routes.get(OAUTH_START_PATH)?.auth).toBeUndefined()
    expect(h.routes.has(MANAGED_AUTH_PATH)).toBe(true)
    expect(h.registrations).toHaveLength(1)
    const registration = h.registrations[0]!
    expect(registration.key).toBe(DATAOPS_MANAGED_PACKAGE)
    expect(registration.packageName).toBe(DATAOPS_MANAGED_PACKAGE)
    expect(registration.operations.map(operation => operation.kind)).toEqual(['connect', 'sign-out', 'retry'])
    expect(registration.source.snapshot().account.credential.configured).toBe(false)
    // The target credential is minted for a fresh installation so DataOps can bind it on approval.
    expect(h.store.get('DATAOPS_DSH_TARGET')).toMatch(/^[A-Za-z0-9_-]{32,128}$/u)
  })

  it('reports standalone connection state and ignores gateway headers for JWT adoption', async () => {
    const h = harness()
    await apply(h.context as never, CONFIG)

    const connection = responseRecorder()
    await h.routes.get(OAUTH_CONNECTION_PATH)!.handler({ method: 'GET' }, connection.response)
    expect(connection.written[0]?.status).toBe(200)
    expect(JSON.parse(connection.written[0]!.body)).toEqual({
      mode: 'standalone',
      baseUrl: 'http://dataops.test:3100',
      webBaseUrl: 'http://dataops.test:3100',
      connected: false,
      state: 'unknown',
      account: null,
    })

    const authState = responseRecorder()
    await h.routes.get('/integrations/dataops/auth-state')!.handler({
      method: 'GET',
      headers: { authorization: 'Bearer gateway-header-must-not-be-stored' },
    }, authState.response)
    expect(JSON.parse(authState.written[0]!.body)).toEqual({ state: 'unknown', mode: 'standalone' })
    expect(h.store.has('DATAOPS_ACCESS_TOKEN')).toBe(false)

    const managedAuth = responseRecorder()
    await h.routes.get(MANAGED_AUTH_PATH)!.handler({
      method: 'POST',
      headers: { authorization: 'Bearer gateway-header-must-not-be-stored' },
      [Symbol.asyncIterator]: async function* () {},
    }, managedAuth.response)
    expect(managedAuth.written[0]?.status).toBe(409)
    expect(h.store.has('DATAOPS_ACCESS_TOKEN')).toBe(false)
  })

  it('starts PKCE, completes the callback in one use, mounts MCP, and reports connected immediately', async () => {
    const h = harness()
    await apply(h.context as never, CONFIG)
    const { fetchMock, tokenCalls } = stubAuthGateway()

    const started = responseRecorder()
    await h.routes.get(OAUTH_START_PATH)!.handler({ method: 'POST' }, started.response)
    expect(started.written[0]?.status).toBe(200)
    const authorizationUrl = new URL(JSON.parse(started.written[0]!.body).authorizationUrl)
    expect(authorizationUrl.origin + authorizationUrl.pathname).toBe('http://dataops.test:3100/api/auth/dsh/authorize')
    expect(authorizationUrl.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:3080/integrations/dataops/callback')
    expect(authorizationUrl.searchParams.get('code_challenge_method')).toBe('S256')
    const state = authorizationUrl.searchParams.get('state') ?? ''
    expect(state).toHaveLength(43)

    const wrongState = responseRecorder()
    await h.routes.get(OAUTH_CALLBACK_PATH)!.handler({
      method: 'GET',
      url: `${OAUTH_CALLBACK_PATH}?state=wrong-state&code=code-1`,
    }, wrongState.response)
    expect(wrongState.written[0]?.status).toBe(200)
    expect(wrongState.written[0]!.body).toContain('授权失败')
    expect(tokenCalls()).toBe(0)

    const callback = responseRecorder()
    await h.routes.get(OAUTH_CALLBACK_PATH)!.handler({
      method: 'GET',
      url: `${OAUTH_CALLBACK_PATH}?state=${encodeURIComponent(state)}&code=code-1`,
    }, callback.response)
    expect(callback.written[0]?.status).toBe(200)
    expect(callback.written[0]!.body).toContain('授权完成')
    expect(h.store.get('DATAOPS_ACCESS_TOKEN')).toBe('delegated-token')
    expect(h.plugins.some(plugin => plugin.config.serverName === 'dataops'
      && plugin.config.bearerTokenRef === 'DATAOPS_ACCESS_TOKEN')).toBe(true)

    const connection = responseRecorder()
    await h.routes.get(OAUTH_CONNECTION_PATH)!.handler({ method: 'GET' }, connection.response)
    expect(JSON.parse(connection.written[0]!.body)).toEqual({
      mode: 'standalone',
      baseUrl: 'http://dataops.test:3100',
      webBaseUrl: 'http://dataops.test:3100',
      connected: true,
      state: 'valid',
      account: { username: 'ada', displayName: 'Ada', email: 'ada@example.com' },
    })

    // A replayed callback never exchanges the code a second time.
    const replay = responseRecorder()
    await h.routes.get(OAUTH_CALLBACK_PATH)!.handler({
      method: 'GET',
      url: `${OAUTH_CALLBACK_PATH}?state=${encodeURIComponent(state)}&code=code-1`,
    }, replay.response)
    expect(replay.written[0]!.body).toContain('授权失败')
    expect(tokenCalls()).toBe(1)
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/api/auth/dsh/userinfo'))).toBe(true)

    const postCallback = responseRecorder()
    await h.routes.get(OAUTH_CALLBACK_PATH)!.handler({ method: 'POST', url: OAUTH_CALLBACK_PATH }, postCallback.response)
    expect(postCallback.written[0]?.status).toBe(405)

    const wrongMethod = responseRecorder()
    await h.routes.get(OAUTH_START_PATH)!.handler({ method: 'GET' }, wrongMethod.response)
    expect(wrongMethod.written[0]?.status).toBe(405)
  })

  it('uses the configured split-origin webBaseUrl for browser-facing links', async () => {
    const h = harness()
    await apply(h.context as never, { ...CONFIG, webBaseUrl: 'http://portal.test:8080' } as unknown as Config)
    const connection = responseRecorder()
    await h.routes.get(OAUTH_CONNECTION_PATH)!.handler({ method: 'GET' }, connection.response)
    expect(JSON.parse(connection.written[0]!.body)).toMatchObject({
      baseUrl: 'http://dataops.test:3100',
      webBaseUrl: 'http://portal.test:8080',
    })
  })
})

describe('managed auto-detection', () => {
  it('keeps the managed JWT intake transport when the workspace environment markers are set', async () => {
    process.env.DATAOPS_AI_WORKSPACE_USER_ID = 'u1'
    const h = harness()
    await apply(h.context as never, MANAGED_CONFIG)

    expect(h.routes.has(OAUTH_CALLBACK_PATH)).toBe(false)
    expect(h.routes.has(OAUTH_START_PATH)).toBe(false)
    expect(h.routes.has(OAUTH_CONNECTION_PATH)).toBe(false)
    expect(h.registrations).toHaveLength(0)

    const authState = responseRecorder()
    await h.routes.get('/integrations/dataops/auth-state')!.handler({
      method: 'GET',
      headers: { authorization: 'Bearer gateway-jwt' },
    }, authState.response)
    expect(JSON.parse(authState.written[0]!.body)).toEqual({ state: 'unknown', mode: 'managed' })
    expect(h.store.get('DATAOPS_ACCESS_TOKEN')).toBe('gateway-jwt')
  })
})
