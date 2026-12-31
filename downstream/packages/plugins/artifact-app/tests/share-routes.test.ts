/**
 * Share routes end-to-end against a fake DataOps upstream.
 *
 * Pins the two sign-in paths (gateway cookie SSO → silent render; no/expired
 * session → Wanxiang login redirect), the temporary-READ fallback, the read-only
 * gateway, management authorization and the audit trail. The fake upstream plays
 * the DataOps AuthGuard/PermissionGuard answers the real backend would give.
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, RENDER_PATH, SHARE_VIEW_PATH, SHARES_API_PATH, STYLES_PATH, type Config } from '../src/index.ts'

const BASE = 'http://dataops.test:3101'
const PORTAL = 'http://portal.test:9999'

const VALID_HTML = '<!doctype html><html><head><meta name="artifact-app" content="cockpit"></head><body>'
  + '<div data-slot="charts"></div><script>window.artifactApp={ready:function(){}};artifactApp.ready();</script></body></html>'

/** 浅色正文：声明 artifact-app-theme=light，壳与主题重置必须跟随。 */
const LIGHT_HTML = '<!doctype html><html data-artifact-theme="light"><head><meta name="artifact-app" content="cockpit">'
  + '<meta name="artifact-app-theme" content="light"></head><body>'
  + '<div data-slot="charts"></div><script>window.artifactApp={ready:function(){}};artifactApp.ready();</script></body></html>'

/** 托管外部 BI 纯嵌入正文：无 SDK 标记，只有全幅 iframe 与 hosted meta。 */
const HOSTED_HTML = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
  + '<meta name="artifact-app" content="cockpit"><meta name="artifact-app-hosted" content="true">'
  + '<meta name="artifact-app-ai-copilot" content="false"><title>一体化管理平台</title>'
  + '<style>html,body{margin:0;padding:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style>'
  + '</head><body><iframe src="/bi-proxy/" allow="fullscreen" title="一体化管理平台"></iframe></body></html>'

/** One recorded upstream call. */
interface UpstreamCall { url: string; method: string; authorization: string | undefined; body: string | undefined }

/** Mutable upstream behaviour switches. */
interface UpstreamState {
  callerGrant: 'read' | 'none'
  workspaceCanManage: boolean
  workspaceExpired: boolean
  appStatus: string
  appDeleted: boolean
  hosted: boolean
  light: boolean
}

let upstream: UpstreamState
let calls: UpstreamCall[]

/** The HTML the fake upstream serves for app-1, per the behaviour switches. */
const servedHtml = (): string => {
  if (upstream.hosted) return HOSTED_HTML
  if (upstream.light) return LIGHT_HTML
  return VALID_HTML
}

const reply = (status: number, value: unknown, contentType = 'application/json; charset=utf-8') => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(value),
  headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
})

const appRow = () => ({
  id: 'app-1',
  name: '销售驾驶舱',
  description: null,
  catalog: null,
  status: upstream.appStatus,
  currentVersion: 4,
  publishedVersion: 3,
  refreshIntervalSeconds: 300,
  keepConnection: false,
  templateId: null,
  canManage: upstream.workspaceCanManage,
  updatedAt: '2026-12-01T00:00:00Z',
})

const installUpstream = (): void => {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    const authorization = headers.get('authorization') ?? undefined
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? init.body : undefined
    calls.push({ url, method, authorization, body })
    if (url.startsWith('/integrations/dataops/auth-state')) return reply(204, {})
    const path = url.slice(BASE.length)
    if (path === '/api/auth/me') {
      if (authorization === 'Bearer expired-jwt') return reply(401, { message: '会话已结束' })
      if (authorization === 'Bearer caller-jwt') return reply(200, { user: { id: 'viewer-1', username: 'viewer' } })
      if (authorization === 'Bearer granted-jwt') return reply(200, { user: { id: 'viewer-2', username: 'granted' } })
      if (upstream.workspaceExpired) return reply(401, { message: '会话已结束' })
      return reply(200, { user: { id: 'owner-1', username: 'owner', roles: [{ code: 'admin' }] } })
    }
    if (path === '/api/artifact-apps/runtime.js') {
      return { ok: true, status: 200, text: async () => '/* runtime */', headers: { get: () => 'application/javascript' } }
    }
    if (path.startsWith('/api/artifact-apps?')) {
      return reply(200, { items: [appRow()], total: 1, page: 1, pageSize: 50 })
    }
    if (path === '/api/artifact-apps/app-1') {
      if (upstream.appDeleted) return reply(404, { message: '驾驶舱不存在' })
      if (upstream.workspaceExpired && authorization === 'Bearer ws-jwt') return reply(401, { message: '会话已结束' })
      if (authorization === 'Bearer caller-jwt') {
        return upstream.callerGrant === 'read' ? reply(200, { ...appRow(), canManage: false }) : reply(403, { message: '无权查看该驾驶舱' })
      }
      if (authorization === 'Bearer granted-jwt') return reply(200, { ...appRow(), canManage: false })
      return reply(200, appRow())
    }
    if (path === '/api/artifact-apps/app-1/html?version=3') {
      return reply(200, { id: 'app-1', version: 3, html: servedHtml(), templateId: null })
    }
    if (path === '/api/artifact-apps/app-1/html') {
      return reply(200, { id: 'app-1', version: 3, html: servedHtml(), templateId: null })
    }
    if (/^\/api\/artifact-apps\/app-1\/(query|call-api)$/u.test(path)) return reply(200, { ok: true })
    if (path === '/api/artifact-assets/resolve') return reply(200, { urls: {} })
    return reply(404, { message: 'not found: ' + path })
  }))
}

/** Registered route as the fake web server received it. */
interface RegisteredRoute { kind: string; path: string; handler: (request: unknown, response: unknown) => Promise<void> }

const fakeContext = () => {
  const routes: RegisteredRoute[] = []
  const tools: Array<{ name: string; execute: (args: unknown, exec: unknown) => Promise<unknown> }> = []
  const services: Record<string, unknown> = {
    credentials: { resolve: async () => ({ value: 'ws-jwt' }) },
    webServer: { register: (route: RegisteredRoute) => { routes.push(route); return () => undefined } },
    tools: { register: (tool: { name: string; execute: (args: unknown, exec: unknown) => Promise<unknown> }) => { tools.push(tool); return () => undefined } },
    skills: { registerProvider: () => () => undefined },
    approval: { request: async () => 'allowed-once' },
  }
  const target = {
    effect: (factory: () => unknown) => { factory(); return () => undefined },
    logger: { warn: () => undefined, info: () => undefined, error: () => undefined },
  }
  const ctx = new Proxy(target, {
    get(object, property, receiver) {
      if (typeof property === 'string' && property in services) return services[property]
      return Reflect.get(object, property, receiver)
    },
  })
  return { ctx, routes, tools }
}

const CONFIG = {
  baseUrl: BASE,
  webBaseUrl: PORTAL,
  credentialRef: 'DATAOPS_ACCESS_TOKEN',
  htmlMaxBytes: 10 * 1024 * 1024,
  injectRuntime: false,
  workspaceRoot: '/workspace',
  requestTimeoutMs: 5000,
  defaultStyle: 'tech-blue',
} as unknown as Config

const fakeRequest = (options: { method?: string; url: string; headers?: Record<string, string>; body?: unknown }) => {
  const chunks = options.body === undefined ? [] : [Buffer.from(JSON.stringify(options.body))]
  return {
    method: options.method ?? 'GET',
    url: options.url,
    headers: options.headers ?? {},
    async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk },
    on: () => undefined,
  }
}

const fakeResponse = () => {
  const record = { status: 0, headers: {} as Record<string, string>, body: '' }
  return {
    record,
    response: {
      writeHead: (status: number, headers?: Record<string, string>) => { record.status = status; Object.assign(record.headers, headers ?? {}) },
      end: (body?: string) => { record.body = body ?? '' },
      setHeader: (name: string, value: string) => { record.headers[name] = value },
      write: (chunk: string) => { record.body += chunk },
    },
  }
}

let directory = ''
let routes: RegisteredRoute[]
let previousDshHome: string | undefined

const route = (path: string): RegisteredRoute => {
  const found = routes.find((candidate) => candidate.path === path)
  if (found === undefined) throw new Error('route not registered: ' + path)
  return found
}

const invoke = async (path: string, options: { method?: string; url: string; headers?: Record<string, string>; body?: unknown }) => {
  const { record, response } = fakeResponse()
  await route(path).handler(fakeRequest(options), response)
  return record
}

/** Create one share through the management API and return its token. */
const createShare = async (body: Record<string, unknown> = {}): Promise<{ token: string; url: string; id: string }> => {
  const record = await invoke(SHARES_API_PATH, { method: 'POST', url: SHARES_API_PATH, body: { cockpitId: 'app-1', ...body } })
  if (record.status !== 200) throw new Error('create failed: ' + record.body)
  const payload = JSON.parse(record.body) as { token: string; url: string; share: { id: string } }
  return { token: payload.token, url: payload.url, id: payload.share.id }
}

const entry = (token: string, authorization?: string) => invoke(SHARE_VIEW_PATH, {
  url: SHARE_VIEW_PATH + '/' + token,
  ...(authorization === undefined ? {} : { headers: { authorization } }),
})

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'artifact-share-routes-'))
  previousDshHome = process.env.DSH_HOME
  process.env.DSH_HOME = directory
  upstream = { callerGrant: 'none', workspaceCanManage: true, workspaceExpired: false, appStatus: 'PUBLISHED', appDeleted: false, hosted: false, light: false }
  installUpstream()
  const fake = fakeContext()
  apply(fake.ctx as never, CONFIG)
  routes = fake.routes
})

afterEach(async () => {
  vi.unstubAllGlobals()
  if (previousDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousDshHome
  await rm(directory, { recursive: true, force: true })
})

describe('share management API', () => {
  it('creates a share with a portal-origin URL and audits it', async () => {
    const created = await createShare({ expiresInSeconds: 7 * 86_400, maxUses: 10, label: '周会' })
    expect(created.url).toBe(PORTAL + SHARE_VIEW_PATH + '/' + created.token)
    const listed = await invoke(SHARES_API_PATH, { url: SHARES_API_PATH + '?cockpitId=app-1' })
    expect(listed.status).toBe(200)
    const payload = JSON.parse(listed.body) as { items: Array<{ id: string; status: string; label: string; maxUses: number; url: string }>; audit: Array<{ event: string; actor: string }> }
    expect(payload.items).toHaveLength(1)
    expect(payload.items[0]).toMatchObject({ id: created.id, status: 'active', label: '周会', maxUses: 10 })
    expect(payload.items[0]!.url).toBe(created.url)
    expect(payload.audit.some((event) => event.event === 'create' && event.actor === 'owner-1')).toBe(true)
  })

  it('refuses management without DataOps MANAGE', async () => {
    upstream.workspaceCanManage = false
    const created = await invoke(SHARES_API_PATH, { method: 'POST', url: SHARES_API_PATH, body: { cockpitId: 'app-1' } })
    expect(created.status).toBe(403)
    const listed = await invoke(SHARES_API_PATH, { url: SHARES_API_PATH + '?cockpitId=app-1' })
    expect(listed.status).toBe(403)
  })

  it('refuses to share an unpublished cockpit', async () => {
    upstream.appStatus = 'DRAFT'
    const created = await invoke(SHARES_API_PATH, { method: 'POST', url: SHARES_API_PATH, body: { cockpitId: 'app-1' } })
    expect(created.status).toBe(409)
  })

  it('validates the create body', async () => {
    const missing = await invoke(SHARES_API_PATH, { method: 'POST', url: SHARES_API_PATH, body: {} })
    expect(missing.status).toBe(400)
    const badLimit = await invoke(SHARES_API_PATH, { method: 'POST', url: SHARES_API_PATH, body: { cockpitId: 'app-1', maxUses: -3 } })
    expect(badLimit.status).toBe(400)
  })

  it('edits expiry and use ceiling, then revokes', async () => {
    const created = await createShare()
    const expiresAt = Date.now() + 3_600_000
    const patched = await invoke(SHARES_API_PATH, { method: 'PATCH', url: SHARES_API_PATH + '/' + created.id, body: { expiresAt, maxUses: 2 } })
    expect(patched.status).toBe(200)
    const patchedShare = (JSON.parse(patched.body) as { share: { expiresAt: number; maxUses: number; token: string } }).share
    expect(patchedShare.expiresAt).toBe(expiresAt)
    expect(patchedShare.maxUses).toBe(2)
    expect(patchedShare.token).not.toBe(created.token)
    const revoked = await invoke(SHARES_API_PATH, { method: 'DELETE', url: SHARES_API_PATH + '/' + created.id })
    expect(revoked.status).toBe(200)
    const listed = await invoke(SHARES_API_PATH, { url: SHARES_API_PATH + '?cockpitId=app-1' })
    const item = (JSON.parse(listed.body) as { items: Array<{ status: string; url: null }> }).items[0]!
    expect(item.status).toBe('revoked')
    expect(item.url).toBeNull()
  })

  it('answers 404 for unknown shares and 401 when the workspace session ended', async () => {
    const missing = await invoke(SHARES_API_PATH, { method: 'DELETE', url: SHARES_API_PATH + '/nope' })
    expect(missing.status).toBe(404)
    upstream.workspaceExpired = true
    const expired = await invoke(SHARES_API_PATH, { method: 'POST', url: SHARES_API_PATH, body: { cockpitId: 'app-1' } })
    expect(expired.status).toBe(401)
    // The existing auth-state seam is reused: the 401 was reported to dataops-managed.
    expect(calls.some((call) => call.url.startsWith('/integrations/dataops/auth-state'))).toBe(true)
  })
})

describe('share viewer sign-in paths', () => {
  it('redirects a request without a DataOps session to Wanxiang login', async () => {
    const created = await createShare()
    const record = await entry(created.token)
    expect(record.status).toBe(302)
    expect(record.headers.location).toBe(PORTAL + '/?returnUrl=' + encodeURIComponent(SHARE_VIEW_PATH + '/' + created.token))
    // No use was counted and no cockpit content was fetched.
    expect(calls.some((call) => call.url.includes('/html'))).toBe(false)
  })

  it('redirects an expired caller session to Wanxiang login', async () => {
    const created = await createShare()
    const record = await entry(created.token, 'Bearer expired-jwt')
    expect(record.status).toBe(302)
    expect(record.headers.location?.startsWith(PORTAL + '/?returnUrl=')).toBe(true)
  })

  it('renders silently for a signed-in caller without a grant (temporary READ)', async () => {
    const created = await createShare()
    const record = await entry(created.token, 'Bearer caller-jwt')
    expect(record.status).toBe(200)
    expect(record.body).toContain('只读分享')
    // iframe src 是相对路径：viewer 文档目录是 .../share/，相对 src 让 iframe 继承
    // 门户 per-tab 挂载前缀（/dsh/t/<token>/），根绝对路径会丢失路由令牌。
    expect(record.body).toContain('src="' + created.token + '/render"')
    // 正文内嵌的 BI 登录表单要能提交：sandbox 传播到嵌套 iframe，必须带 allow-forms。
    expect(record.body).toContain('sandbox="allow-scripts allow-same-origin allow-forms"')
    // The temporary viewer's iframe holds the share token placeholder, never the issuer JWT.
    expect(record.body).toContain('"token":"' + created.token + '"')
    expect(record.body).not.toContain('ws-jwt')
    expect(record.body).not.toContain('caller-jwt')
    // 分享页会从自身路径派生门户 per-tab 挂载前缀并拼到 gateway 基址上。
    expect(record.body).toContain('"gatewayBaseUrl":"/dsh-artifact-app/share/' + created.token + '/gateway/api/artifact-apps"')
    expect(record.body).toContain('config.gatewayBaseUrl=mount+config.gatewayBaseUrl')
    const listed = await invoke(SHARES_API_PATH, { url: SHARES_API_PATH + '?cockpitId=app-1' })
    const payload = JSON.parse(listed.body) as { items: Array<{ usedCount: number }>; audit: Array<{ event: string; detail: string; actor: string }> }
    expect(payload.items[0]!.usedCount).toBe(1)
    expect(payload.audit.some((event) => event.event === 'open' && event.detail === 'via=share' && event.actor === 'viewer-1')).toBe(true)
  })

  it('renders for a granted caller and injects the caller\'s own JWT', async () => {
    upstream.callerGrant = 'read'
    const created = await createShare()
    const record = await entry(created.token, 'Bearer caller-jwt')
    expect(record.status).toBe(200)
    expect(record.body).toContain('"token":"caller-jwt"')
    const listed = await invoke(SHARES_API_PATH, { url: SHARES_API_PATH + '?cockpitId=app-1' })
    const payload = JSON.parse(listed.body) as { audit: Array<{ event: string; detail: string }> }
    expect(payload.audit.some((event) => event.event === 'open' && event.detail === 'via=grant')).toBe(true)
  })
})

describe('share viewer denials', () => {
  it('refuses revoked, expired and exhausted links with 410', async () => {
    const revoked = await createShare()
    await invoke(SHARES_API_PATH, { method: 'DELETE', url: SHARES_API_PATH + '/' + revoked.id })
    expect((await entry(revoked.token, 'Bearer caller-jwt')).status).toBe(410)

    const expired = await createShare()
    await invoke(SHARES_API_PATH, { method: 'PATCH', url: SHARES_API_PATH + '/' + expired.id, body: { expiresAt: Date.now() - 1000 } })
    expect((await entry(expired.token, 'Bearer caller-jwt')).status).toBe(410)

    const limited = await createShare({ maxUses: 1 })
    expect((await entry(limited.token, 'Bearer caller-jwt')).status).toBe(200)
    const second = await entry(limited.token, 'Bearer caller-jwt')
    expect(second.status).toBe(410)
    expect(second.body).toContain('次数已用完')
  })

  it('refuses tampered and unknown tokens', async () => {
    const created = await createShare()
    const parts = created.token.split('.')
    const flipped = Buffer.from(parts[2]!, 'base64url')
    flipped[0] ^= 0xff
    const tampered = parts[0] + '.' + parts[1] + '.' + flipped.toString('base64url')
    expect((await entry(tampered, 'Bearer caller-jwt')).status).toBe(403)
    expect((await entry('s1.eyJ2IjoxfQ.aaaa', 'Bearer caller-jwt')).status).toBe(403)
  })

  it('refuses a deleted cockpit with 410', async () => {
    const created = await createShare()
    upstream.appDeleted = true
    const record = await entry(created.token, 'Bearer caller-jwt')
    expect(record.status).toBe(410)
    expect(record.body).toContain('已删除')
    const render = await invoke(SHARE_VIEW_PATH, { url: SHARE_VIEW_PATH + '/' + created.token + '/render' })
    expect(render.status).toBe(410)
  })
})

describe('share render and read-only gateway', () => {
  it('serves the published snapshot with the runtime and CSP, without counting a use', async () => {
    const created = await createShare()
    const record = await invoke(SHARE_VIEW_PATH, { url: SHARE_VIEW_PATH + '/' + created.token + '/render' })
    expect(record.status).toBe(200)
    expect(record.body).toContain('data-slot="charts"')
    expect(record.body).toContain('/* runtime */')
    expect(record.headers['content-security-policy']).toContain("connect-src 'self'")
    // 同源子 iframe（/bi-proxy/ 大屏代理）必须放行；缺失会回落 default-src 'none' 拦死主展示区。
    expect(record.headers['content-security-policy']).toContain("frame-src 'self'")
    expect(record.headers['content-security-policy']).toContain('sandbox allow-scripts allow-same-origin allow-forms')
    // The published version is pinned and fetched with the workspace credential.
    const htmlCall = calls.find((call) => call.url.includes('/html'))
    expect(htmlCall?.url).toBe(BASE + '/api/artifact-apps/app-1/html?version=3')
    expect(htmlCall?.authorization).toBe('Bearer ws-jwt')
    const listed = await invoke(SHARES_API_PATH, { url: SHARES_API_PATH + '?cockpitId=app-1' })
    expect((JSON.parse(listed.body) as { items: Array<{ usedCount: number }> }).items[0]!.usedCount).toBe(0)
  })

  it('proxies query with the workspace credential when the placeholder is the share token', async () => {
    const created = await createShare()
    const record = await invoke(SHARE_VIEW_PATH, {
      method: 'POST',
      url: SHARE_VIEW_PATH + '/' + created.token + '/gateway/api/artifact-apps/app-1/query',
      headers: { 'x-dataops-token': created.token },
      body: { operationRef: 'resource.query', args: {}, __dataopsToken: created.token },
    })
    expect(record.status).toBe(200)
    const forwarded = calls.find((call) => call.url.endsWith('/app-1/query'))
    expect(forwarded?.authorization).toBe('Bearer ws-jwt')
    expect(forwarded?.body).not.toContain('__dataopsToken')
  })

  it('forwards a granted caller\'s own JWT', async () => {
    const created = await createShare()
    const record = await invoke(SHARE_VIEW_PATH, {
      method: 'POST',
      url: SHARE_VIEW_PATH + '/' + created.token + '/gateway/api/artifact-apps/app-1/call-api',
      headers: { 'x-dataops-token': 'caller-jwt' },
      body: { operationRef: 'x', args: {} },
    })
    expect(record.status).toBe(200)
    expect(calls.find((call) => call.url.endsWith('/app-1/call-api'))?.authorization).toBe('Bearer caller-jwt')
  })

  it('blocks everything except query/call-api and other cockpits', async () => {
    const created = await createShare()
    const base = SHARE_VIEW_PATH + '/' + created.token + '/gateway/api/artifact-apps/'
    for (const path of ['app-1/export', 'app-1/html', 'app-1/grants', 'app-2/query']) {
      const record = await invoke(SHARE_VIEW_PATH, { method: 'POST', url: base + path, body: {} })
      expect(record.status).toBe(403)
    }
    const revoked = await invoke(SHARES_API_PATH, { method: 'DELETE', url: SHARES_API_PATH + '/' + created.id })
    expect(revoked.status).toBe(200)
    const afterRevoke = await invoke(SHARE_VIEW_PATH, { method: 'POST', url: base + 'app-1/query', body: {} })
    expect(afterRevoke.status).toBe(410)
  })
})

describe('style library routes', () => {
  it('lists the bundled styles with the configured default', async () => {
    const record = await invoke(STYLES_PATH, { url: STYLES_PATH })
    expect(record.status).toBe(200)
    const payload = JSON.parse(record.body) as { items: Array<{ id: string; license: string }>; defaultStyle: string }
    expect(payload.defaultStyle).toBe('tech-blue')
    expect(payload.items.map((item) => item.id)).toEqual(['elegant-white', 'fusion', 'red-gold', 'tech-blue'])
    for (const item of payload.items) expect(item.license).not.toBe('')
  })

  it('refuses non-GET style list requests', async () => {
    const record = await invoke(STYLES_PATH, { method: 'POST', url: STYLES_PATH })
    expect(record.status).toBe(405)
  })

  it('renders a bundled style with its declared theme reset and the runtime, without DataOps HTML reads', async () => {
    const record = await invoke(RENDER_PATH, { url: RENDER_PATH + '/style/elegant-white' })
    expect(record.status).toBe(200)
    expect(record.body).toContain('城市运行数据驾驶舱')
    expect(record.body).toContain(':root{color-scheme:light}')
    expect(record.body).toContain('/* runtime */')
    expect(record.headers['content-security-policy']).toContain("connect-src 'self'")
    expect(calls.some((call) => call.url.includes('/api/artifact-apps/app-1/html'))).toBe(false)
  })

  it('renders the dark style with the historical dark reset', async () => {
    const record = await invoke(RENDER_PATH, { url: RENDER_PATH + '/style/tech-blue' })
    expect(record.status).toBe(200)
    expect(record.body).toContain(':root{color-scheme:dark}')
    expect(record.body).toContain('background:#060a14')
  })

  it('fails an unknown style id without reading outside the library', async () => {
    const record = await invoke(RENDER_PATH, { url: RENDER_PATH + '/style/no-such-style' })
    expect(record.status).toBe(502)
    const traversal = await invoke(RENDER_PATH, { url: RENDER_PATH + '/style/..%2F..%2Fetc' })
    expect(traversal.status).toBe(400)
  })
})

describe('share shell follows the document theme', () => {
  it('keeps the dark shell for undeclared documents', async () => {
    const created = await createShare()
    const record = await entry(created.token, 'Bearer caller-jwt')
    expect(record.status).toBe(200)
    expect(record.body).toContain('"theme":"dark"')
    expect(record.body).toContain('background:#060a14')
  })

  it('serves a light shell and light config for a light document', async () => {
    upstream.light = true
    const created = await createShare()
    const record = await entry(created.token, 'Bearer caller-jwt')
    expect(record.status).toBe(200)
    expect(record.body).toContain('"theme":"light"')
    expect(record.body).toContain('background:#f5f7fb')
    expect(record.body).not.toContain('background:#060a14')
    const rendered = await invoke(SHARE_VIEW_PATH, { url: SHARE_VIEW_PATH + '/' + created.token + '/render' })
    expect(rendered.status).toBe(200)
    expect(rendered.body).toContain(':root{color-scheme:light}')
    expect(rendered.body).not.toContain('color-scheme:dark')
  })
})

describe('existing surfaces stay intact', () => {
  it('keeps the original routes registered alongside the share routes', () => {
    for (const path of [
      '/dsh-artifact-app/config',
      '/dsh-artifact-app/token',
      '/dsh-artifact-app/apps',
      '/dsh-artifact-app/templates',
      '/dsh-artifact-app/styles',
      '/dsh-artifact-app/preview',
      '/dsh-artifact-app/render',
      '/dsh-artifact-app/gateway',
      '/dsh-artifact-app/open/events',
      SHARES_API_PATH,
      SHARE_VIEW_PATH,
    ]) {
      expect(routes.some((candidate) => candidate.path === path)).toBe(true)
    }
  })

  it('still proxies the app list with canManage for the sidebar', async () => {
    const record = await invoke('/dsh-artifact-app/apps', { url: '/dsh-artifact-app/apps?pageSize=50' })
    expect(record.status).toBe(200)
    const payload = JSON.parse(record.body) as { items: Array<{ id: string; canManage: boolean }> }
    expect(payload.items[0]).toMatchObject({ id: 'app-1', canManage: true })
  })
})

describe('hosted external BI fidelity (托管无壳 / 非托管壳保留)', () => {
  it('hosted entry is a pure full-viewport iframe: no brand bar, no badge, no copilot, no scripts', async () => {
    upstream.hosted = true
    const created = await createShare()
    const record = await entry(created.token, 'Bearer caller-jwt')
    expect(record.status).toBe(200)
    expect(record.body).toContain('<iframe id="cockpit-frame" src="' + created.token + '/render"')
    expect(record.body).toContain('sandbox="allow-scripts allow-same-origin allow-forms"')
    // 壳私货一律不得出现：品牌顶栏、只读分享 badge、copilot 挂载、任何脚本。
    expect(record.body).not.toContain('只读分享')
    expect(record.body).not.toContain('class="bar"')
    expect(record.body).not.toContain('copilot.js')
    expect(record.body).not.toContain('__dshCockpitCopilot')
    expect(record.body).not.toContain('<script')
    // 凭据不进托管入口页。
    expect(record.body).not.toContain('ws-jwt')
    expect(record.body).not.toContain('caller-jwt')
    expect(record.body).not.toContain(created.token + '"')
  })

  it('hosted render passes the published bytes through untouched: no theme reset, no SDK/ECharts injection', async () => {
    upstream.hosted = true
    const created = await createShare()
    const record = await invoke(SHARE_VIEW_PATH, { url: SHARE_VIEW_PATH + '/' + created.token + '/render' })
    expect(record.status).toBe(200)
    expect(record.body).toBe(HOSTED_HTML)
    expect(record.body).not.toContain('dsh-artifact-app-theme')
    expect(record.body).not.toContain('/* runtime */')
    expect(record.headers['content-security-policy']).toContain("frame-src 'self'")
    expect(record.headers['content-security-policy']).toContain('sandbox allow-scripts allow-same-origin allow-forms')
  })

  it('hosted in-app render route also passes through untouched', async () => {
    upstream.hosted = true
    const record = await invoke('/dsh-artifact-app/render', { url: '/dsh-artifact-app/render/app-1' })
    expect(record.status).toBe(200)
    expect(record.body).toBe(HOSTED_HTML)
  })

  it('non-hosted cockpit keeps the share shell and runtime injection (regression)', async () => {
    const created = await createShare()
    const record = await entry(created.token, 'Bearer caller-jwt')
    expect(record.status).toBe(200)
    expect(record.body).toContain('只读分享')
    expect(record.body).toContain('class="bar"')
    expect(record.body).toContain('copilot.js')
    const render = await invoke(SHARE_VIEW_PATH, { url: SHARE_VIEW_PATH + '/' + created.token + '/render' })
    expect(render.body).toContain('dsh-artifact-app-theme')
    expect(render.body).toContain('/* runtime */')
  })
})
