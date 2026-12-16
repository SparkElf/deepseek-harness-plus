/**
 * The External Access host routes: unified MCP URLs come from the portal origin, and key
 * management rides the workspace JWT to the portal's owner-boundary endpoints.
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, inject, MCP_ACCESS_PATH, MCP_KEYS_PATH } from '../src/index.ts'
import { MCP_ACCESS_PATH as CLIENT_ACCESS_PATH, MCP_KEYS_PATH as CLIENT_KEYS_PATH } from '../src/client/external-access-client.ts'
import type { Config } from '../src/index.ts'

interface RegisteredRoute {
  path: string
  kind?: string
  handler: (request: unknown, response: unknown) => Promise<void>
}

function responseRecorder() {
  const written: { status: number; body: string; headers?: Record<string, unknown> }[] = []
  return {
    written,
    response: {
      writeHead: (status: number, headers?: Record<string, unknown>) => { written.push({ status, body: '', headers }) },
      end: (body?: string) => {
        if (body !== undefined && written.length > 0) written[written.length - 1]!.body = body
      },
      setHeader: () => undefined,
    },
  }
}

function contextWithHost(credential: string | null = 'jwt') {
  const routes: RegisteredRoute[] = []
  const services: Record<string, unknown> = {
    credentials: { resolve: vi.fn(async () => credential === null ? undefined : { value: credential }) },
    webServer: {
      register: (route: RegisteredRoute) => { routes.push(route); return () => undefined },
    },
    settings: { describe: () => [], update: async () => undefined },
    skills: { list: () => [], registerProvider: () => () => undefined },
    tools: { register: () => undefined },
    agents: { list: () => [], get: vi.fn(), resume: vi.fn() },
    approval: {},
  }
  const declared = new Set<string>(inject)
  const target = {
    effect: (factory: () => unknown) => { factory(); return () => undefined },
    on: () => undefined,
    plugin: () => ({ uid: 1, await: async () => undefined, dispose: async () => undefined }),
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
  }
  const context = new Proxy(target, {
    get(object, property, receiver) {
      if (typeof property === 'string' && property in services) {
        if (!declared.has(property)) throw new Error(`cannot get property "${property}" without inject`)
        return services[property]
      }
      return Reflect.get(object, property, receiver)
    },
  })
  return { context, routes }
}

const CONFIG = {
  baseUrl: 'http://dataops.test:3101',
  authMode: 'managed',
  serverName: 'dataops',
  credentialRef: 'DATAOPS_ACCESS_TOKEN',
  toolCallTimeoutMs: 300_000,
  distributedSettingsNamespaces: [],
} as unknown as Config

const CONFIG_WITH_PORTAL = { ...CONFIG, webBaseUrl: 'http://portal.test:8080' } as unknown as Config

describe('external access routes', () => {
  it('keeps the Host and client route strings identical', () => {
    expect(CLIENT_ACCESS_PATH).toBe(MCP_ACCESS_PATH.replace(/^\//u, ''))
    expect(CLIENT_KEYS_PATH).toBe(MCP_KEYS_PATH.replace(/^\//u, ''))
  })

  let directory = ''
  const previousDshHome = process.env.DSH_HOME

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'dataops-mcp-access-test-'))
    process.env.DSH_HOME = directory
  })

  afterEach(async () => {
    if (previousDshHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousDshHome
    vi.unstubAllGlobals()
    await rm(directory, { recursive: true, force: true })
  })

  it('answers the three unified URLs against the configured portal origin', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '' })))
    const { context, routes } = contextWithHost()
    await apply(context as never, CONFIG_WITH_PORTAL)
    const route = routes.find(item => item.path === MCP_ACCESS_PATH)
    expect(route).toBeDefined()
    const { response, written } = responseRecorder()
    await route!.handler({ method: 'GET' }, response)
    expect(written[0]?.status).toBe(200)
    expect(JSON.parse(written[0]!.body)).toEqual({
      endpoints: {
        knowledge: 'http://portal.test:8080/api/ai/knowledge-mcp',
        dataQuery: 'http://portal.test:8080/api/ai/data-query/mcp',
        agentTools: 'http://portal.test:8080/api/ai/agent-tools-mcp',
      },
    })
  })

  it('falls back to the backend origin without a portal webBaseUrl and refuses non-GET', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '' })))
    const { context, routes } = contextWithHost()
    await apply(context as never, CONFIG)
    const route = routes.find(item => item.path === MCP_ACCESS_PATH)!
    const { response, written } = responseRecorder()
    await route.handler({ method: 'GET' }, response)
    expect(JSON.parse(written[0]!.body).endpoints.agentTools).toBe('http://dataops.test:3101/api/ai/agent-tools-mcp')
    const post = responseRecorder()
    await route.handler({ method: 'POST' }, post.response)
    expect(post.written[0]?.status).toBe(405)
  })

  it('proxies key list/issue/revoke with the workspace JWT and the owner boundary upstream', async () => {
    const calls: { url: string; method: string; authorization?: string; body?: string }[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = String(input)
      calls.push({
        url,
        method: init?.method ?? 'GET',
        authorization: (init?.headers as Record<string, string> | undefined)?.authorization,
        body: typeof init?.body === 'string' ? init.body : undefined,
      })
      if (url.endsWith('/api/ai/mcp-keys') && (init?.method ?? 'GET') === 'GET') {
        return { ok: true, status: 200, text: async () => JSON.stringify([{ id: 'k1', name: 'n', keyPrefix: 'wxmcp_abcdef', expiresAt: null, revokedAt: null, lastUsedAt: null, createdAt: '2026-12-11T00:00:00Z' }]) } as Response
      }
      if (url.endsWith('/api/ai/mcp-keys') && init?.method === 'POST') {
        return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'k2', name: 'n', key: 'wxmcp_plaintext', keyPrefix: 'wxmcp_plaint', expiresAt: null, revokedAt: null, lastUsedAt: null, createdAt: '2026-12-11T00:00:00Z' }) } as Response
      }
      if (url.endsWith('/api/ai/mcp-keys/k2') && init?.method === 'DELETE') {
        return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'k2', revokedAt: '2026-12-11T01:00:00Z' }) } as Response
      }
      return { ok: false, status: 404, text: async () => '' } as Response
    }))
    const { context, routes } = contextWithHost()
    await apply(context as never, CONFIG)
    const route = routes.find(item => item.path === MCP_KEYS_PATH)!

    const list = responseRecorder()
    await route.handler({ method: 'GET', url: '/integrations/dataops/mcp-keys' }, list.response)
    expect(list.written[0]?.status).toBe(200)
    expect(JSON.parse(list.written[0]!.body)[0].id).toBe('k1')

    const issue = responseRecorder()
    await route.handler({
      method: 'POST',
      url: '/integrations/dataops/mcp-keys',
      [Symbol.asyncIterator]: async function* () {
        yield Buffer.from(JSON.stringify({ name: 'Claude Desktop' }))
      },
    }, issue.response)
    expect(issue.written[0]?.status).toBe(200)
    expect(JSON.parse(issue.written[0]!.body).key).toBe('wxmcp_plaintext')

    const revoke = responseRecorder()
    await route.handler({ method: 'DELETE', url: '/integrations/dataops/mcp-keys/k2' }, revoke.response)
    expect(revoke.written[0]?.status).toBe(200)

    const keyCalls = calls.filter(call => call.url.includes('/api/ai/mcp-keys'))
    expect(keyCalls.every(call => call.authorization === 'Bearer jwt')).toBe(true)
    expect(keyCalls.map(call => call.url)).toEqual([
      'http://dataops.test:3101/api/ai/mcp-keys',
      'http://dataops.test:3101/api/ai/mcp-keys',
      'http://dataops.test:3101/api/ai/mcp-keys/k2',
    ])
    expect(JSON.parse(keyCalls[1]!.body!)).toEqual({ name: 'Claude Desktop' })
  })

  it('answers 503 without a workspace credential and 405 for unknown subpaths', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '' })))
    const { context, routes } = contextWithHost(null)
    await apply(context as never, CONFIG)
    const route = routes.find(item => item.path === MCP_KEYS_PATH)!
    const noCredential = responseRecorder()
    await route.handler({ method: 'GET', url: '/integrations/dataops/mcp-keys' }, noCredential.response)
    expect(noCredential.written[0]?.status).toBe(503)

    const { context: withCredential, routes: credRoutes } = contextWithHost()
    await apply(withCredential as never, CONFIG)
    const credRoute = credRoutes.find(item => item.path === MCP_KEYS_PATH)!
    const unknown = responseRecorder()
    await credRoute.handler({ method: 'GET', url: '/integrations/dataops/mcp-keys/k1/extra' }, unknown.response)
    expect(unknown.written[0]?.status).toBe(405)
  })
})
