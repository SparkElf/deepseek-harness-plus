/** Plugin wiring: tool disclosure, QR login routes/tools, session persistence, data tools, disabled state. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as Xiaohongshu from '../src/index.ts'
import { decryptCaptchaValue, encryptCaptchaValue, CAPTCHA_INFO_KEY } from '../src/captcha.ts'
import { XhsVerifyError } from '../src/protocol.ts'
import { XhsSessionStore, type XiaohongshuSession } from '../src/session.ts'
import { encodePng, makeSyntheticCaptcha, makeSyntheticCaptchaPngs } from './png-fixture.ts'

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
  bodyBytes?: Uint8Array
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
    const rawBody = init?.body
    let body: Record<string, unknown> = {}
    let bodyBytes: Uint8Array | undefined
    if (typeof rawBody === 'string') {
      body = rawBody === '' ? {} : JSON.parse(rawBody) as Record<string, unknown>
    } else if (rawBody instanceof Uint8Array) {
      bodyBytes = new Uint8Array(rawBody)
    } else if (rawBody instanceof ArrayBuffer) {
      bodyBytes = new Uint8Array(rawBody)
    }
    const call: FetchCall = {
      url: String(input),
      path: new URL(String(input)).pathname,
      method: init?.method ?? 'GET',
      headers,
      body,
      ...bodyBytes === undefined ? {} : { bodyBytes },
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
      'xhs_captcha_solve',
      'xhs_collect_note',
      'xhs_comment_note',
      'xhs_delete_comment',
      'xhs_delete_note',
      'xhs_follow_user',
      'xhs_get_comments',
      'xhs_get_note',
      'xhs_get_user',
      'xhs_like_comment',
      'xhs_like_note',
      'xhs_list_user_notes',
      'xhs_login_qr_create',
      'xhs_login_qr_poll',
      'xhs_login_status',
      'xhs_my_notes',
      'xhs_publish_note',
      'xhs_search_notes',
      'xhs_self_info',
      'xhs_uncollect_note',
      'xhs_unfollow_user',
      'xhs_unlike_comment',
      'xhs_unlike_note',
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

describe('write tools after login', () => {
  const success = () => jsonResponse({ code: 0, success: true, data: {} })
  const handler = (call: FetchCall): Response => {
    if (call.path === '/api/sns/web/v1/comment/post') {
      return jsonResponse({ code: 0, success: true, data: { comment_id: 'c-new' } })
    }
    if (call.path === '/api/galaxy/v2/creator/note/user/posted') {
      return jsonResponse({
        code: 0,
        success: true,
        data: {
          notes: [{
            note_id: 'my-note-1',
            title: '我的笔记',
            type: 'normal',
            status: 0,
            liked_count: '9',
            comment_count: '2',
            collected_count: '3',
            view_count: '100',
            image_list: [{ url_default: 'https://img/my.jpg' }],
            xsec_token: 'my-tok',
          }],
          has_more: true,
        },
      })
    }
    if (call.path === '/api/galaxy/creator/note/delete') return success()
    if (call.path === '/api/media/v1/upload/web/permit') {
      return jsonResponse({
        code: 0,
        success: true,
        data: { uploadTempPermits: [{ fileIds: ['f1', 'f2'], token: 'upload-token', uploadAddr: 'ros-upload.xiaohongshu.com' }] },
      })
    }
    if (call.path === '/web_api/sns/v2/note') {
      return jsonResponse({ code: 0, success: true, data: { id: 'new-note-1' } })
    }
    if (call.path === '/web_api/sns/v1/search/topic') {
      return jsonResponse({ code: 0, success: true, data: { topic_info_dtos: [{ id: 'topic-1', name: '咖啡' }] } })
    }
    if (call.url.startsWith('https://ros-upload.xiaohongshu.com/')) return new Response('', { status: 200 })
    return success()
  }

  it('posts note, comment, and user write actions with signed bodies and clear results', async () => {
    const h = await boot({ session: SESSION, handler })
    const cases: Array<[string, Record<string, unknown>, string, Record<string, unknown>, Record<string, unknown>]> = [
      ['xhs_like_note', { note_id: 'note-1' }, '/api/sns/web/v1/note/like', { note_oid: 'note-1' }, { ok: true, action: 'like_note', noteId: 'note-1' }],
      ['xhs_unlike_note', { note_id: 'note-1' }, '/api/sns/web/v1/note/dislike', { note_oid: 'note-1' }, { ok: true, action: 'unlike_note', noteId: 'note-1' }],
      ['xhs_collect_note', { note_id: 'note-1' }, '/api/sns/web/v1/note/collect', { note_id: 'note-1' }, { ok: true, action: 'collect_note', noteId: 'note-1' }],
      ['xhs_uncollect_note', { note_id: 'note-1' }, '/api/sns/web/v1/note/uncollect', { note_ids: 'note-1' }, { ok: true, action: 'uncollect_note', noteId: 'note-1' }],
      ['xhs_like_comment', { note_id: 'note-1', comment_id: 'c1' }, '/api/sns/web/v1/comment/like', { note_id: 'note-1', comment_id: 'c1' }, { ok: true, action: 'like_comment', noteId: 'note-1', commentId: 'c1' }],
      ['xhs_unlike_comment', { note_id: 'note-1', comment_id: 'c1' }, '/api/sns/web/v1/comment/dislike', { note_id: 'note-1', comment_id: 'c1' }, { ok: true, action: 'unlike_comment', noteId: 'note-1', commentId: 'c1' }],
      ['xhs_delete_comment', { note_id: 'note-1', comment_id: 'c1' }, '/api/sns/web/v1/comment/delete', { note_id: 'note-1', comment_id: 'c1' }, { ok: true, action: 'delete_comment', noteId: 'note-1', commentId: 'c1' }],
      ['xhs_follow_user', { user_id: 'u-1' }, '/api/sns/web/v1/user/follow', { target_user_id: 'u-1' }, { ok: true, action: 'follow_user', userId: 'u-1', following: true }],
      ['xhs_unfollow_user', { user_id: 'u-1' }, '/api/sns/web/v1/user/unfollow', { target_user_id: 'u-1' }, { ok: true, action: 'unfollow_user', userId: 'u-1', following: false }],
    ]
    for (const [name, args, path, body, expected] of cases) {
      const result = await h.tool(name).execute(args as never) as Record<string, unknown>
      expect(result).toMatchObject(expected)
      const matching = h.calls.filter(call => call.path === path && call.method === 'POST')
      expect(matching.length).toBeGreaterThan(0)
      const call = matching[matching.length - 1]!
      expect(call.body).toEqual(body)
      expect(call.headers['x-s']).toMatch(/^XYS_/)
      expect(call.headers.cookie).toContain('web_session=web-session-seed')
    }
    const comment = await h.tool('xhs_comment_note').execute({ note_id: 'note-1', content: '好喝', target_comment_id: 'c1' } as never) as Record<string, unknown>
    expect(comment).toMatchObject({ ok: true, action: 'comment_note', noteId: 'note-1', commentId: 'c-new', targetCommentId: 'c1' })
    const commentCall = h.calls.find(call => call.path === '/api/sns/web/v1/comment/post')!
    expect(commentCall.body).toEqual({ note_id: 'note-1', content: '好喝', at_users: [], target_comment_id: 'c1' })
  })

  it('lists own notes via the creator platform and deletes with the creator signature', async () => {
    const h = await boot({ session: SESSION, handler })
    const my = await h.tool('xhs_my_notes').execute({ page: 1 } as never) as Record<string, unknown>
    expect(my).toMatchObject({ page: 1, source: 'creator', hasMore: true })
    expect((my.notes as Array<Record<string, unknown>>)[0]).toMatchObject({
      id: 'my-note-1',
      title: '我的笔记',
      type: 'normal',
      status: '0',
      likedCount: 9,
      commentCount: 2,
      collectedCount: 3,
      viewCount: 100,
      cover: 'https://img/my.jpg',
      xsecToken: 'my-tok',
    })
    const listCall = h.calls.find(call => call.path === '/api/galaxy/v2/creator/note/user/posted')!
    expect(listCall.method).toBe('GET')
    expect(listCall.url).toContain('tab=0&page=1')
    expect(listCall.headers['x-s']).toMatch(/^XYW_/)
    expect(listCall.headers.origin).toBe('https://creator.xiaohongshu.com')
    expect(listCall.headers.referer).toBe('https://creator.xiaohongshu.com/')

    const deleted = await h.tool('xhs_delete_note').execute({ note_id: 'my-note-1' } as never) as Record<string, unknown>
    expect(deleted).toMatchObject({ ok: true, action: 'delete_note', noteId: 'my-note-1', deleted: true })
    const deleteCall = h.calls.find(call => call.path === '/api/galaxy/creator/note/delete')!
    expect(deleteCall.method).toBe('POST')
    expect(deleteCall.body).toEqual({ note_id: 'my-note-1' })
    expect(deleteCall.headers['x-s']).toMatch(/^XYW_/)
    expect(deleteCall.headers.origin).toBe('https://creator.xiaohongshu.com')
  })

  it('falls back to the web profile endpoint when the creator API rejects the session', async () => {
    const h = await boot({
      session: SESSION,
      handler: (call) => {
        if (call.path.startsWith('/api/galaxy/')) return jsonResponse({ code: -101, success: false, msg: '请先登录' }, 401)
        if (call.path === '/api/sns/web/v2/user/me') {
          return jsonResponse({ code: 0, success: true, data: { user_id: 'me-1', guest: false, nickname: '我', red_id: 'me-red' } })
        }
        if (call.path === '/api/sns/web/v1/user_posted') {
          return jsonResponse({
            code: 0,
            success: true,
            data: { notes: [{ note_id: 'web-1', display_title: '网页笔记', type: 'normal', liked_count: '5', xsec_token: 'web-tok' }], has_more: false },
          })
        }
        return jsonResponse({ code: 0, success: true, data: {} })
      },
    })
    const my = await h.tool('xhs_my_notes').execute({} as never) as Record<string, unknown>
    expect(my).toMatchObject({ source: 'web', page: 0, hasMore: false })
    expect((my.notes as Array<Record<string, unknown>>)[0]).toMatchObject({ id: 'web-1', title: '网页笔记', likedCount: 5, xsecToken: 'web-tok' })
    expect(h.calls.some(call => call.path === '/api/galaxy/creator/note/user/posted')).toBe(false)
    expect(h.calls.some(call => call.path === '/api/sns/web/v1/user_posted')).toBe(true)
  })

  it('publishes an image note through permit, COS upload, topic lookup, and note create', async () => {
    const h = await boot({ session: SESSION, handler })
    const jpg = join(h.dir, 'cover.jpg')
    const png = join(h.dir, 'second.png')
    const jpgBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0x01])
    const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47])
    await writeFile(jpg, jpgBytes)
    await writeFile(png, pngBytes)
    const result = await h.tool('xhs_publish_note').execute({
      title: '咖啡测评',
      desc: '好喝',
      image_paths: [jpg, png],
      topics: ['#咖啡'],
      private: true,
    } as never) as Record<string, unknown>
    expect(result).toMatchObject({
      ok: true,
      action: 'publish_note',
      noteId: 'new-note-1',
      noteUrl: 'https://www.xiaohongshu.com/explore/new-note-1',
      title: '咖啡测评',
      private: true,
      imageCount: 2,
      fileIds: ['f1', 'f2'],
      topics: ['咖啡'],
    })
    const permitCall = h.calls.find(call => call.path === '/api/media/v1/upload/web/permit')!
    expect(permitCall.method).toBe('GET')
    expect(permitCall.url).toContain('biz_name=spectrum')
    expect(permitCall.url).toContain('scene=image')
    expect(permitCall.url).toContain('file_count=2')
    expect(permitCall.url).toContain('version=1')
    expect(permitCall.url).toContain('source=web')
    expect(permitCall.headers['x-s']).toMatch(/^XYW_/)
    const uploads = h.calls.filter(call => call.method === 'PUT')
    expect(uploads.map(call => call.url)).toEqual(['https://ros-upload.xiaohongshu.com/f1', 'https://ros-upload.xiaohongshu.com/f2'])
    expect(uploads[0]!.headers['x-cos-security-token']).toBe('upload-token')
    expect(uploads[0]!.headers['content-type']).toBe('image/jpeg')
    expect(Array.from(uploads[0]!.bodyBytes ?? [])).toEqual(Array.from(jpgBytes))
    expect(uploads[1]!.headers['content-type']).toBe('image/png')
    const topicCall = h.calls.find(call => call.path === '/web_api/sns/v1/search/topic')!
    expect(topicCall.body).toMatchObject({ keyword: '咖啡' })
    const createCall = h.calls.find(call => call.path === '/web_api/sns/v2/note')!
    expect(createCall.method).toBe('POST')
    expect(createCall.headers.origin).toBe('https://creator.xiaohongshu.com')
    expect(createCall.headers.referer).toBe('https://creator.xiaohongshu.com/')
    expect(createCall.headers['x-s']).toMatch(/^XYS_/)
    const body = createCall.body as unknown as { common: Record<string, unknown>; image_info: { images: unknown[] } }
    expect(body.common).toMatchObject({
      type: 'normal',
      title: '咖啡测评',
      desc: '好喝',
      note_id: '',
      ats: [],
      hash_tag: [{ id: 'topic-1', name: '咖啡', type: 'topic' }],
      post_loc: {},
      privacy_info: { op_type: 1, type: 1 },
    })
    expect(JSON.parse(String(body.common.business_binds))).toEqual({ version: 1, noteId: 0, noteOrderBind: {}, notePostTiming: { postTime: null }, noteCollectionBind: { id: '' } })
    expect(body.image_info.images).toEqual([
      { file_id: 'f1', metadata: { source: -1 }, stickers: { version: 2, floating: [] }, extra_info_json: '{"mimeType":"image/jpeg"}' },
      { file_id: 'f2', metadata: { source: -1 }, stickers: { version: 2, floating: [] }, extra_info_json: '{"mimeType":"image/png"}' },
    ])
  })

  it('validates write tool arguments before any API call or file read', async () => {
    const h = await boot({ session: SESSION, handler })
    await expect(h.tool('xhs_like_note').execute({ note_id: '  ' } as never)).rejects.toThrow('note_id')
    await expect(h.tool('xhs_comment_note').execute({ note_id: 'note-1', content: '  ' } as never)).rejects.toThrow('content')
    await expect(h.tool('xhs_delete_comment').execute({ note_id: 'note-1', comment_id: '' } as never)).rejects.toThrow('comment_id')
    await expect(h.tool('xhs_follow_user').execute({ user_id: ' ' } as never)).rejects.toThrow('user_id')
    await expect(h.tool('xhs_publish_note').execute({ title: '  ', image_paths: ['a.jpg'] } as never)).rejects.toThrow('title')
    await expect(h.tool('xhs_publish_note').execute({ title: '标'.repeat(21), image_paths: ['a.jpg'] } as never)).rejects.toThrow('20')
    await expect(h.tool('xhs_publish_note').execute({ title: '标题', image_paths: [] } as never)).rejects.toThrow('至少')
    await expect(h.tool('xhs_publish_note').execute({ title: '标题', image_paths: ['no-such.bmp'] } as never)).rejects.toThrow('不支持的图片格式')
    await expect(h.tool('xhs_publish_note').execute({ title: '标题', image_paths: ['no-such.jpg'] } as never)).rejects.toThrow('读取图片失败')
    await expect(h.tool('xhs_my_notes').execute({ page: -1 } as never)).rejects.toThrow('page')
    await expect(h.tool('xhs_delete_note').execute({ note_id: '' } as never)).rejects.toThrow('note_id')
    expect(h.calls).toHaveLength(0)
  })

  it('stops write actions on a captcha response and surfaces verifytype/verifyuuid', async () => {
    const h = await boot({
      session: SESSION,
      handler: () => jsonResponse({ code: 0, success: true, data: {} }, 461, { verifytype: 'rotate', verifyuuid: 'v-1' }),
    })
    const error = await h.tool('xhs_like_note').execute({ note_id: 'note-1' } as never).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(XhsVerifyError)
    expect((error as XhsVerifyError).verifyType).toBe('rotate')
    expect((error as XhsVerifyError).verifyUuid).toBe('v-1')
    expect((error as Error).message).toContain('人机验证')
    expect((error as Error).message).toContain('v-1')
    expect(h.calls).toHaveLength(1)
  })

  it('does not claim deletion when the creator delete endpoint is unavailable', async () => {
    const h = await boot({
      session: SESSION,
      handler: call => call.path === '/api/galaxy/creator/note/delete'
        ? jsonResponse({ code: -1, success: false, msg: 'not found' }, 404)
        : jsonResponse({ code: 0, success: true, data: {} }),
    })
    await expect(h.tool('xhs_delete_note').execute({ note_id: 'n-1' } as never)).rejects.toThrow('未被确认删除')
  })
})

describe('captcha solving through model tools', () => {
  it('captures a 471 challenge, downloads images, submits the angle, and lets the next request pass', async () => {
    const { backgroundPng, captchaPng } = makeSyntheticCaptchaPngs(73)
    const encryptedInfo = encryptCaptchaValue(JSON.stringify({
      backgroundUrl: 'https://picasso-static.xiaohongshu.com/bg_test.png',
      captchaUrl: 'https://picasso-static.xiaohongshu.com/center_test.png',
    }), CAPTCHA_INFO_KEY)
    let solved = false
    let searchCalls = 0
    let checkBody: Record<string, unknown> | undefined
    const h = await boot({
      session: SESSION,
      handler: (call) => {
        if (call.path === '/api/sns/web/v1/search/notes') {
          searchCalls += 1
          if (!solved) return jsonResponse({ code: 0, success: true, data: {} }, 471, { verifytype: '124', verifyuuid: 'uuid-1' })
          return jsonResponse({ code: 0, success: true, data: { items: [], has_more: false } })
        }
        if (call.path === '/api/redcaptcha/v2/captcha/register') {
          return jsonResponse({ code: 0, success: true, data: { rid: 'rid-1', captchaInfo: encryptedInfo } })
        }
        if (call.path === '/api/redcaptcha/v2/captcha/check') {
          checkBody = call.body
          solved = true
          return jsonResponse({ code: 0, success: true, data: { result: { success: true } } })
        }
        if (call.url === 'https://picasso-static.xiaohongshu.com/bg_test.png') {
          return new Response(new Uint8Array(backgroundPng), { status: 200, headers: { 'content-type': 'image/png' } })
        }
        if (call.url === 'https://picasso-static.xiaohongshu.com/center_test.png') {
          return new Response(new Uint8Array(captchaPng), { status: 200, headers: { 'content-type': 'image/png' } })
        }
        return jsonResponse({ code: 0, success: true, data: {} })
      },
    })

    await expect(h.tool('xhs_search_notes').execute({ keyword: '咖啡' } as never)).rejects.toThrow('人机验证')
    expect(h.calls.filter(call => call.path === '/api/redcaptcha/v2/captcha/register')).toHaveLength(0)

    const started = await h.tool('xhs_captcha_solve').execute({} as never) as Record<string, unknown>
    expect(started.rid).toBe('rid-1')
    expect(String(started.backgroundPath)).toContain('background-rid-1.png')
    expect(String(started.captchaPath)).toContain('captcha-rid-1.png')
    expect(typeof started.suggestedAngle).toBe('number')
    const suggested = Number(started.suggestedAngle)
    expect(Math.min(Math.abs(suggested - 73), 360 - Math.abs(suggested - 73))).toBeLessThanOrEqual(2)
    expect(String(started.instructions)).toContain('read_image')
    await stat(String(started.backgroundPath))
    await stat(String(started.captchaPath))

    const registerCall = h.calls.find(call => call.path === '/api/redcaptcha/v2/captcha/register')!
    expect(registerCall.method).toBe('POST')
    expect(registerCall.headers['x-s']).toMatch(/^XYS_/)
    expect(registerCall.body).toEqual({
      captchaVersion: '2.0.0',
      secretId: '000',
      sourceSite: '',
      verifyBiz: 471,
      verifyType: '124',
      verifyUuid: 'uuid-1',
    })

    const submitted = await h.tool('xhs_captcha_solve').execute({ angle: 90 } as never) as Record<string, unknown>
    expect(submitted).toMatchObject({ success: true, rid: 'rid-1', angle: 90, mouseEnd: 72 })
    expect(checkBody).toBeDefined()
    const check = checkBody!
    expect(check).toMatchObject({
      captchaVersion: '2.0.0',
      checkCount: 2,
      rid: 'rid-1',
      sourceSite: '',
      verifyBiz: 471,
      verifyType: '124',
      verifyUuid: 'uuid-1',
    })
    const fields = JSON.parse(String(check.captchaInfo)) as Record<string, string>
    expect(decryptCaptchaValue(fields.mouseEnd ?? '', 'WquqhEkd')).toBe('72')
    expect(decryptCaptchaValue(fields.width ?? '', 'WquqhEkd')).toBe('286')
    expect(Number(decryptCaptchaValue(fields.time ?? '', 'vPMvCY4K'))).toBeGreaterThan(0)
    const track = JSON.parse(decryptCaptchaValue(fields.track ?? '', 'PYrm8rMk')) as number[][]
    expect(track[track.length - 1]?.[0]).toBe(72)
    await expect(stat(String(started.backgroundPath))).rejects.toThrow()

    const after = await h.tool('xhs_search_notes').execute({ keyword: '咖啡' } as never) as Record<string, unknown>
    expect(after).toMatchObject({ keyword: '咖啡', items: [], hasMore: false })
    expect(searchCalls).toBe(2)
  })

  it('reports missing challenges, failed checks, and the disabled state clearly', async () => {
    const png = encodePng(makeSyntheticCaptcha(0))
    const h = await boot({
      session: SESSION,
      handler: (call) => {
        if (call.path === '/api/sns/web/v1/search/notes') {
          return jsonResponse({ code: 0, success: true, data: {} }, 471, { verifytype: '124', verifyuuid: 'uuid-2' })
        }
        if (call.path === '/api/redcaptcha/v2/captcha/register') {
          return jsonResponse({
            code: 0,
            success: true,
            data: {
              rid: 'rid-2',
              captchaInfo: encryptCaptchaValue(JSON.stringify({
                backgroundUrl: 'https://picasso-static.xiaohongshu.com/bg2.png',
                captchaUrl: 'https://picasso-static.xiaohongshu.com/center2.png',
              }), CAPTCHA_INFO_KEY),
            },
          })
        }
        if (call.path === '/api/redcaptcha/v2/captcha/check') {
          return jsonResponse({ code: 0, success: true, data: { result: { success: false, code: 421, message: 'fail to pass ps' } } })
        }
        if (call.url.endsWith('bg2.png') || call.url.endsWith('center2.png')) {
          return new Response(new Uint8Array(png), { status: 200, headers: { 'content-type': 'image/png' } })
        }
        return jsonResponse({ code: 0, success: true, data: {} })
      },
    })
    await expect(h.tool('xhs_captcha_solve').execute({} as never)).rejects.toThrow('没有待处理')
    await expect(h.tool('xhs_captcha_solve').execute({ angle: 10 } as never)).rejects.toThrow('没有待提交')
    await expect(h.tool('xhs_search_notes').execute({ keyword: '咖啡' } as never)).rejects.toThrow('人机验证')
    const started = await h.tool('xhs_captcha_solve').execute({} as never) as Record<string, unknown>
    expect(started.rid).toBe('rid-2')
    await expect(h.tool('xhs_captcha_solve').execute({ angle: 10 } as never)).rejects.toThrow('code=421')
    const disabled = await h.call('POST', '/api/xiaohongshu/config', { enabled: false })
    expect(disabled.status).toBe(200)
    await expect(h.tool('xhs_captcha_solve').execute({ angle: 10 } as never)).rejects.toThrow('已停用')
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
    await expect(h.tool('xhs_like_note').execute({ note_id: 'note-1' } as never)).rejects.toThrow('已停用')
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
