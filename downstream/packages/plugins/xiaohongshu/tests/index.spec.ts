/** Plugin wiring: tool disclosure, QR login routes/tools, session persistence, data tools, disabled state. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as Xiaohongshu from '../src/index.ts'
import { XhsSessionStore, type XiaohongshuSession } from '../src/session.ts'

/** WebServer stub: captures the plugin's route registration. */
class WebServerStub extends Service {
  routes: Array<{ path: string; handler: (req: never, res: never) => void }> = []
  constructor(ctx: Context) {
    super(ctx, 'webServer')
  }
  register(route: { path: string; handler: (req: never, res: never) => void }) {
    this.routes.push(route)
    return () => {}
  }
}

/** Tools stub: captures definitions and their disclosure metadata. */
class ToolsStub extends Service {
  tools = new Map<string, {
    execute: (args: never) => Promise<unknown>
    description?: string
    parameters?: Record<string, unknown>
    group?: string
    disclosure?: { default: string; unlockBy?: readonly string[] }
  }>()
  constructor(ctx: Context) {
    super(ctx, 'tools')
  }
  register(definition: {
    name: string
    execute: (args: never) => Promise<unknown>
    description?: string
    parameters?: Record<string, unknown>
    group?: string
    disclosure?: { default: string; unlockBy?: readonly string[] }
  }) {
    this.tools.set(definition.name, definition)
    return () => { this.tools.delete(definition.name) }
  }
}

/** Skills stub: captures the bundled provider factory. */
class SkillsStub extends Service {
  providers: Array<() => unknown> = []
  constructor(ctx: Context) {
    super(ctx, 'skills')
  }
  registerProvider(provider: () => unknown) {
    this.providers.push(provider)
    return () => {}
  }
}

interface FetchCall {
  url: string
  path: string
  method: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

function jsonResponse(value: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } })
}

const cleanup: Array<() => void | Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  vi.restoreAllMocks()
})

const SESSION: XiaohongshuSession = {
  cookies: { a1: 'a1-seed', webId: 'webid-seed', web_session: 'web-session-seed', web_session_sec: 'sec-seed' },
  userId: 'me-1',
  nickname: '我',
  redId: 'me-red',
  savedAt: '2026-12-18T00:00:00.000Z',
}

function callRoute(
  handler: (req: never, res: never) => void,
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  return new Promise((resolve) => {
    let status = 0
    let payload = ''
    const req = {
      method,
      url,
      headers: {},
      on(event: string, listener: (chunk?: Buffer | string) => void) {
        if (event === 'data' && body !== undefined) listener(Buffer.from(JSON.stringify(body)))
        if (event === 'end') queueMicrotask(() => { listener() })
        return req
      },
    }
    const res = {
      writeHead(value: number) { status = value },
      end(chunk?: string) {
        payload = chunk ?? ''
        resolve({ status, json: payload === '' ? {} : JSON.parse(payload) as Record<string, unknown> })
      },
    }
    handler(req as never, res as never)
  })
}

async function boot(options: {
  session?: XiaohongshuSession
  handler: (call: FetchCall) => Response | Promise<Response>
  config?: Record<string, unknown>
}) {
  const dir = await mkdtemp(join(tmpdir(), 'xhs-index-'))
  cleanup.push(() => rm(dir, { recursive: true, force: true }))
  const sessionPath = join(dir, 'session.json')
  if (options.session !== undefined) {
    await new XhsSessionStore({ path: () => sessionPath }).save(options.session)
  }
  const calls: FetchCall[] = []
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[key.toLowerCase()] = String(value)
    const bodyText = init?.body === undefined ? '' : String(init.body)
    const call: FetchCall = {
      url: String(input),
      path: new URL(String(input)).pathname,
      method: init?.method ?? 'GET',
      headers,
      body: bodyText === '' ? {} : JSON.parse(bodyText) as Record<string, unknown>,
    }
    calls.push(call)
    return await options.handler(call)
  })
  const ctx = new Context()
  await ctx.plugin(WebServerStub)
  await ctx.plugin(ToolsStub)
  await ctx.plugin(SkillsStub)
  await ctx.plugin(Xiaohongshu, { enabled: true, sessionPath, requestDelayMs: 0, requestTimeoutMs: 5000, ...options.config })
  cleanup.push(async () => {
    fetchMock.mockRestore()
    await ctx.fiber.dispose()
  })
  const web = ctx.get('webServer') as unknown as WebServerStub
  const tools = ctx.get('tools') as unknown as ToolsStub
  const skills = ctx.get('skills') as unknown as SkillsStub
  const route = web.routes.find(candidate => candidate.path === '/api/xiaohongshu')
  if (route === undefined) throw new Error('route not registered')
  const call = (method: string, url: string, body?: unknown) => callRoute(route.handler, method, url, body)
  const tool = (name: string) => {
    const definition = tools.tools.get(name)
    if (definition === undefined) throw new Error(`tool not registered: ${name}`)
    return definition
  }
  return { ctx, calls, tools, skills, call, tool, sessionPath, dir }
}

/** The login handler shared by the QR login tests. */
function loginHandler(state: { pollStage: number; codeStatus?: number }) {
  return (call: FetchCall): Response => {
    if (call.path === '/api/sns/web/v1/login/activate') {
      return jsonResponse({ code: 0, success: true, data: { user_id: 'guest', session: 'guest-session', secure_session: 'guest-sec' } })
    }
    if (call.path === '/api/sns/web/v1/login/qrcode/create') {
      return jsonResponse({
        code: 0,
        success: true,
        data: {
          url: 'https://www.xiaohongshu.com/mobile/login?qrId=qr-1&xhs_code=code-1',
          qr_id: 'qr-1',
          code: 'code-1',
          multi_flag: 0,
        },
      })
    }
    if (call.path === '/api/qrcode/userinfo') {
      state.pollStage += 1
      const status = state.codeStatus ?? (state.pollStage === 1 ? 1 : 2)
      return jsonResponse({ code: 0, success: true, data: { codeStatus: status, userId: 'real-user' } })
    }
    if (call.path === '/api/sns/web/v1/login/qrcode/status') {
      return jsonResponse({
        code: 0,
        success: true,
        data: { login_info: { user_id: 'real-user', session: 'real-session', secure_session: 'real-sec' } },
      })
    }
    if (call.path === '/api/sns/web/v2/user/me') {
      const loggedIn = (call.headers.cookie ?? '').includes('web_session=real-session') || (call.headers.cookie ?? '').includes('web_session=web-session-seed')
      return jsonResponse({
        code: 0,
        success: true,
        data: loggedIn
          ? { user_id: 'real-user', guest: false, nickname: '小红', red_id: 'red-1' }
          : { user_id: 'guest', guest: true },
      })
    }
    return jsonResponse({ code: 0, success: true, data: {} })
  }
}

describe('registration', () => {
  it('registers all xhs tools with the hidden xiaohongshu group and the skill carrier', async () => {
    const h = await boot({ handler: () => jsonResponse({ code: 0, success: true, data: {} }) })
    expect([...h.tools.tools.keys()].sort()).toEqual([
      'xhs_get_comments',
      'xhs_get_note',
      'xhs_get_user',
      'xhs_list_user_notes',
      'xhs_login_qr_create',
      'xhs_login_qr_poll',
      'xhs_login_status',
      'xhs_search_notes',
      'xhs_self_info',
    ])
    for (const definition of h.tools.tools.values()) {
      expect(definition.group).toBe('xiaohongshu')
      expect(definition.disclosure).toEqual({ default: 'hidden', unlockBy: ['skill:xiaohongshu'] })
    }
    expect(h.skills.providers).toHaveLength(1)
    const provider = h.skills.providers[0]!() as { list: () => Promise<Array<{ name: string; metadata?: { sections?: unknown } }>> }
    const [candidate] = await provider.list()
    expect(candidate?.name).toBe('xiaohongshu')
    expect(candidate?.metadata?.sections).toEqual([{ ref: 'references/tools.md', tools: ['xiaohongshu'] }])
  })

  it('starts logged out: status route and status tool report the empty state', async () => {
    const h = await boot({ handler: () => { throw new Error('unexpected network call') } })
    const status = await h.call('GET', '/api/xiaohongshu/status')
    expect(status.status).toBe(200)
    expect(status.json).toMatchObject({ enabled: true, loggedIn: false, userId: '', pendingQr: false, sessionPath: h.sessionPath })
    const result = await h.tool('xhs_login_status').execute({} as never) as Record<string, unknown>
    expect(result).toMatchObject({ enabled: true, loggedIn: false, verified: false })
  })
})

describe('QR login through model tools', () => {
  it('creates a QR, polls scanned/confirmed, saves the session with 0600, and logs out', async () => {
    const state = { pollStage: 0 }
    const h = await boot({ handler: loginHandler(state) })

    const created = await h.tool('xhs_login_qr_create').execute({} as never) as Record<string, unknown>
    expect(created.qrUrl).toBe('https://www.xiaohongshu.com/mobile/login?qrId=qr-1&xhs_code=code-1')
    expect(created.qrId).toBe('qr-1')
    expect(created.code).toBe('code-1')
    expect(String(created.instructions)).toContain('xhs_login_qr_poll')

    const activateCall = h.calls.find(call => call.path.endsWith('/login/activate'))!
    expect(activateCall.method).toBe('POST')
    expect(activateCall.body).toEqual({})
    expect(activateCall.headers.cookie).toContain('a1=')
    expect(activateCall.headers.cookie).toContain('webId=')
    expect(activateCall.headers['x-s']).toMatch(/^XYS_/)
    const createCall = h.calls.find(call => call.path.endsWith('/login/qrcode/create'))!
    expect(createCall.body).toEqual({ qr_type: 1 })

    const scanned = await h.tool('xhs_login_qr_poll').execute({ qr_id: 'qr-1', code: 'code-1' } as never) as Record<string, unknown>
    expect(scanned).toMatchObject({ status: 'scanned', message: '已扫码，请在手机上确认登录。' })

    const confirmed = await h.tool('xhs_login_qr_poll').execute({ qr_id: 'qr-1', code: 'code-1' } as never) as Record<string, unknown>
    expect(confirmed).toMatchObject({
      status: 'confirmed',
      user: { userId: 'real-user', nickname: '小红', redId: 'red-1' },
    })

    const fileInfo = await stat(h.sessionPath)
    expect(fileInfo.mode & 0o777).toBe(0o600)
    const saved = JSON.parse(await readFile(h.sessionPath, 'utf8')) as { cookies: Record<string, string>; userId: string }
    expect(saved.cookies.web_session).toBe('real-session')
    expect(saved.userId).toBe('real-user')

    const status = await h.call('GET', '/api/xiaohongshu/status')
    expect(status.json).toMatchObject({ loggedIn: true, userId: 'real-user', nickname: '小红', redId: 'red-1', pendingQr: false })

    const live = await h.tool('xhs_login_status').execute({} as never) as Record<string, unknown>
    expect(live).toMatchObject({ loggedIn: true, verified: true, userId: 'real-user' })

    await expect(h.tool('xhs_login_qr_create').execute({} as never)).rejects.toThrow('当前已登录')

    const loggedOut = await h.call('POST', '/api/xiaohongshu/logout', {})
    expect(loggedOut.status).toBe(200)
    expect(loggedOut.json).toMatchObject({ loggedIn: false, userId: '' })
    await expect(stat(h.sessionPath)).rejects.toThrow()
  })

  it('reports an expired QR and keeps the logged-out state', async () => {
    const state = { pollStage: 0, codeStatus: 3 }
    const h = await boot({ handler: loginHandler(state) })
    await h.tool('xhs_login_qr_create').execute({} as never)
    const polled = await h.tool('xhs_login_qr_poll').execute({ qr_id: 'qr-1', code: 'code-1' } as never) as Record<string, unknown>
    expect(polled).toMatchObject({ status: 'expired' })
    const status = await h.call('GET', '/api/xiaohongshu/status')
    expect(status.json).toMatchObject({ loggedIn: false, pendingQr: false })
  })
})

describe('connect-page routes', () => {
  it('runs QR creation and polling through the HTTP routes using the pending QR', async () => {
    const state = { pollStage: 0, codeStatus: 2 }
    const h = await boot({ handler: loginHandler(state) })
    const created = await h.call('POST', '/api/xiaohongshu/login/qr', {})
    expect(created.status).toBe(200)
    expect(created.json).toMatchObject({ qrUrl: 'https://www.xiaohongshu.com/mobile/login?qrId=qr-1&xhs_code=code-1', qrId: 'qr-1', code: 'code-1' })
    const polled = await h.call('POST', '/api/xiaohongshu/login/qr/poll', {})
    expect(polled.status).toBe(200)
    expect(polled.json).toMatchObject({ status: 'confirmed', user: { userId: 'real-user', nickname: '小红' } })
    const status = await h.call('GET', '/api/xiaohongshu/status')
    expect(status.json).toMatchObject({ loggedIn: true, userId: 'real-user' })
  })

  it('returns 404 for unknown routes', async () => {
    const h = await boot({ handler: () => jsonResponse({ code: 0, success: true, data: {} }) })
    const response = await h.call('GET', '/api/xiaohongshu/nope')
    expect(response.status).toBe(404)
    expect(String(response.json.error)).toContain('未知')
  })
})

describe('read tools after login', () => {
  const handler = (call: FetchCall): Response => {
    if (call.path === '/api/sns/web/v1/search/notes') {
      return jsonResponse({
        code: 0,
        success: true,
        data: {
          items: [{
            id: 'note-1',
            xsec_token: 'tok-1',
            note_card: {
              title: '咖啡测评',
              desc: '好喝',
              type: 'normal',
              user: { user_id: 'u-1', nickname: '作者' },
              interact_info: { liked_count: '12', collected_count: '3', comment_count: '2', share_count: '1' },
              image_list: [{ url_default: 'https://img/1.jpg' }],
            },
          }],
          has_more: true,
        },
      })
    }
    if (call.path === '/api/sns/web/v1/feed') {
      return jsonResponse({
        code: 0,
        success: true,
        data: {
          items: [{
            id: 'note-1',
            xsec_token: 'tok-1',
            note_card: {
              title: '咖啡测评',
              desc: '好喝',
              type: 'normal',
              user: { user_id: 'u-1', nickname: '作者' },
              interact_info: { liked_count: '12' },
              tag_list: [{ name: '咖啡' }],
              image_list: [{ url_default: 'https://img/1.jpg' }],
            },
          }],
        },
      })
    }
    if (call.path === '/api/sns/web/v2/comment/page') {
      return jsonResponse({
        code: 0,
        success: true,
        data: {
          comments: [{ id: 'c1', content: '好喝', like_count: '5', user_info: { user_id: 'u-2', nickname: '评论者' } }],
          cursor: 'next-cursor',
          has_more: true,
          total: '1',
        },
      })
    }
    if (call.path === '/api/sns/web/v1/user/otherinfo') {
      return jsonResponse({
        code: 0,
        success: true,
        data: { basic_info: { user_id: 'u-1', nickname: '作者', red_id: 'red-1' }, interactions: [{ type: 'fans', count: '3' }] },
      })
    }
    if (call.path === '/api/sns/web/v1/user_posted') {
      return jsonResponse({
        code: 0,
        success: true,
        data: {
          notes: [{ note_id: 'n-1', display_title: '咖啡测评', type: 'normal', interact_info: { liked_count: '9' }, xsec_token: 'tok-2' }],
          cursor: '',
          has_more: false,
        },
      })
    }
    if (call.path === '/api/sns/web/v2/user/me') {
      return jsonResponse({ code: 0, success: true, data: { user_id: 'me-1', guest: false, nickname: '我', red_id: 'me-red' } })
    }
    return jsonResponse({ code: 0, success: true, data: {} })
  }

  it('loads a persisted session on boot and exposes normalized search, note, comment, and user results', async () => {
    const h = await boot({ session: SESSION, handler })
    const search = await h.tool('xhs_search_notes').execute({ keyword: '咖啡', page_size: 5 } as never) as Record<string, unknown>
    expect(search).toMatchObject({ keyword: '咖啡', page: 1, hasMore: true })
    expect((search.items as Array<Record<string, unknown>>)[0]).toMatchObject({ id: 'note-1', title: '咖啡测评', xsecToken: 'tok-1', likedCount: 12 })

    const note = await h.tool('xhs_get_note').execute({ note_id: 'note-1', xsec_token: 'tok-1', xsec_source: 'pc_search' } as never) as Record<string, unknown>
    expect(note).toMatchObject({ id: 'note-1', title: '咖啡测评', tags: ['咖啡'], images: ['https://img/1.jpg'] })

    const comments = await h.tool('xhs_get_comments').execute({ note_id: 'note-1', xsec_token: 'tok-1' } as never) as Record<string, unknown>
    expect(comments).toMatchObject({ cursor: 'next-cursor', hasMore: true, total: 1 })
    expect((comments.comments as Array<Record<string, unknown>>)[0]).toMatchObject({ id: 'c1', content: '好喝', author: { userId: 'u-2', nickname: '评论者' } })

    const user = await h.tool('xhs_get_user').execute({ user_id: 'u-1' } as never) as Record<string, unknown>
    expect(user).toEqual({ userId: 'u-1', nickname: '作者', redId: 'red-1', desc: '', ipLocation: '', stats: { fans: 3 } })

    const notes = await h.tool('xhs_list_user_notes').execute({ user_id: 'u-1', num: 10 } as never) as Record<string, unknown>
    expect(notes).toMatchObject({ hasMore: false, cursor: '' })
    expect((notes.notes as Array<Record<string, unknown>>)[0]).toMatchObject({ id: 'n-1', title: '咖啡测评', likedCount: 9, xsecToken: 'tok-2' })

    const self = await h.tool('xhs_self_info').execute({} as never) as Record<string, unknown>
    expect(self).toMatchObject({ userId: 'me-1', nickname: '我', redId: 'me-red', guest: false, loggedIn: true })

    for (const call of h.calls) {
      expect(call.headers.cookie).toContain('web_session=web-session-seed')
      expect(call.headers['x-s']).toBeTruthy()
      expect(call.headers['x-user-id']).toBeUndefined()
    }
    const searchCall = h.calls.find(call => call.path === '/api/sns/web/v1/search/notes')!
    expect(searchCall.method).toBe('POST')
    expect(searchCall.headers['x-rap-param']).toBeTruthy()
    expect(searchCall.body).toMatchObject({ keyword: '咖啡', page: 1, page_size: 5 })
    const commentCall = h.calls.find(call => call.path === '/api/sns/web/v2/comment/page')!
    expect(commentCall.method).toBe('GET')
    expect(commentCall.url).toContain('note_id=note-1')
    expect(commentCall.url).toContain('xsec_token=tok-1')
    const userCall = h.calls.find(call => call.path === '/api/sns/web/v1/user/otherinfo')!
    expect(userCall.headers['x-s']).toMatch(/^XYW_/)
    const notesCall = h.calls.find(call => call.path === '/api/sns/web/v1/user_posted')!
    expect(notesCall.headers['x-s']).toMatch(/^XYW_/)
  })

  it('validates tool arguments before calling the API', async () => {
    const h = await boot({ session: SESSION, handler })
    await expect(h.tool('xhs_search_notes').execute({ keyword: '   ' } as never)).rejects.toThrow('不能为空')
    await expect(h.tool('xhs_search_notes').execute({ keyword: '咖啡', sort: 'hot' } as never)).rejects.toThrow('sort')
    await expect(h.tool('xhs_search_notes').execute({ keyword: '咖啡', note_type: 9 } as never)).rejects.toThrow('note_type')
    await expect(h.tool('xhs_get_note').execute({ note_id: '' } as never)).rejects.toThrow('note_id')
    await expect(h.tool('xhs_get_user').execute({ user_id: ' ' } as never)).rejects.toThrow('user_id')
    expect(h.calls).toHaveLength(0)
  })
})

describe('disabled connector and session expiry', () => {
  it('refuses data tools and QR routes while disabled, while status stays readable', async () => {
    const h = await boot({ handler: () => { throw new Error('unexpected network call') } })
    await expect(h.tool('xhs_search_notes').execute({ keyword: '咖啡' } as never)).rejects.toThrow('未登录')
    await expect(h.tool('xhs_get_user').execute({ user_id: 'u-1' } as never)).rejects.toThrow('未登录')

    const disabled = await h.call('POST', '/api/xiaohongshu/config', { enabled: false })
    expect(disabled.status).toBe(200)
    expect(disabled.json).toMatchObject({ enabled: false, loggedIn: false })
    await expect(h.tool('xhs_login_qr_create').execute({} as never)).rejects.toThrow('已停用')
    const blocked = await h.call('POST', '/api/xiaohongshu/login/qr', {})
    expect(blocked.status).toBe(400)
    expect(String(blocked.json.error)).toContain('已停用')
    const statusTool = await h.tool('xhs_login_status').execute({} as never) as Record<string, unknown>
    expect(statusTool).toMatchObject({ enabled: false, loggedIn: false })

    const invalid = await h.call('POST', '/api/xiaohongshu/config', { enabled: 'yes' })
    expect(invalid.status).toBe(400)
    expect(String(invalid.json.error)).toContain('enabled 必须是布尔值')

    const enabled = await h.call('POST', '/api/xiaohongshu/config', { enabled: true })
    expect(enabled.json).toMatchObject({ enabled: true })
  })

  it('clears an expired session when the status tool sees a guest identity', async () => {
    const h = await boot({
      session: SESSION,
      handler: (call) => {
        if (call.path === '/api/sns/web/v2/user/me') {
          return jsonResponse({ code: 0, success: true, data: { user_id: 'guest-1', guest: true } })
        }
        return jsonResponse({ code: 0, success: true, data: {} })
      },
    })
    const result = await h.tool('xhs_login_status').execute({} as never) as Record<string, unknown>
    expect(result).toMatchObject({ loggedIn: false, verified: true })
    expect(String(result.message)).toContain('过期')
    await expect(stat(h.sessionPath)).rejects.toThrow()
    const status = await h.call('GET', '/api/xiaohongshu/status')
    expect(status.json).toMatchObject({ loggedIn: false, userId: '' })
  })

  it('clears an expired session when the API answers code -100', async () => {
    const h = await boot({
      session: SESSION,
      handler: () => jsonResponse({ code: -100, success: false, msg: '登录已过期', data: {} }),
    })
    const result = await h.tool('xhs_login_status').execute({} as never) as Record<string, unknown>
    expect(result).toMatchObject({ loggedIn: false, verified: true })
    expect(String(result.message)).toContain('过期')
    await expect(stat(h.sessionPath)).rejects.toThrow()
  })
})