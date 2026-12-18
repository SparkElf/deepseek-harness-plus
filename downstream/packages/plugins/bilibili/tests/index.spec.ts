/** Plugin wiring: tool disclosure, QR login routes, session persistence, tools, disabled state. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as Bilibili from '../src/index.ts'
import { BilibiliSessionStore, type BilibiliSession } from '../src/session.ts'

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
  body: string
}

const WBI = {
  img_url: 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
  sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
}

function jsonResponse(value: unknown, status = 200, headers: Array<[string, string]> = []): Response {
  return new Response(JSON.stringify(value), { status, headers: [['content-type', 'application/json'], ...headers] })
}

function spiResponse(): Response {
  return jsonResponse({ code: 0, data: { b_3: 'B3-VALUE', b_4: 'B4-VALUE' } })
}

function navOut(): Response {
  return jsonResponse({ code: -101, message: '账号未登录', data: { isLogin: false, wbi_img: WBI } })
}

function navOk(overrides: Record<string, unknown> = {}): Response {
  return jsonResponse({
    code: 0,
    message: '0',
    data: {
      isLogin: true,
      mid: 123456,
      uname: '测试账号',
      face: '//i0.hdslb.com/bfs/face/me.jpg',
      money: 42.5,
      moral: 70,
      level_info: { current_level: 5 },
      vipStatus: 0,
      vipType: 0,
      vip_label: { text: '' },
      wallet: { bcoin_balance: 0 },
      wbi_img: WBI,
      ...overrides,
    },
  })
}

function viewResponse(aid = 170001, bvid = 'BV1xx411c7mD'): Response {
  return jsonResponse({
    code: 0,
    data: {
      bvid,
      aid,
      title: '测试视频',
      desc: '视频简介',
      pic: 'http://i0.hdslb.com/bfs/archive/cover.jpg',
      duration: 258,
      pubdate: 1700000000,
      ctime: 1700000001,
      owner: { mid: 456, name: 'UP主', face: '//i0.hdslb.com/bfs/face/up.jpg' },
      stat: { view: 1000, danmaku: 20, reply: 10, favorite: 5, coin: 8, share: 3, like: 99 },
      cid: 900001,
      videos: 1,
      tname: '动物圈',
      pages: [{ cid: 900001, page: 1, part: 'P1', duration: 258 }],
    },
  })
}

const cleanup: Array<() => void | Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  vi.restoreAllMocks()
})

const SESSION: BilibiliSession = {
  cookies: {
    SESSDATA: 'sess-seed',
    bili_jct: 'csrf-seed',
    DedeUserID: '123',
    DedeUserID__ckMd5: 'ckmd5-seed',
    buvid3: 'b3-seed',
    buvid4: 'b4-seed',
    b_nut: '1700000000',
  },
  mid: '123',
  nickname: '我',
  avatar: 'https://i0.hdslb.com/bfs/face/me.jpg',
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
  session?: BilibiliSession
  handler: (call: FetchCall) => Response | Promise<Response>
  config?: Record<string, unknown>
}) {
  const dir = await mkdtemp(join(tmpdir(), 'bilibili-index-'))
  cleanup.push(() => rm(dir, { recursive: true, force: true }))
  const sessionPath = join(dir, 'session.json')
  if (options.session !== undefined) {
    await new BilibiliSessionStore({ path: () => sessionPath }).save(options.session)
  }
  const calls: FetchCall[] = []
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[key.toLowerCase()] = String(value)
    const call: FetchCall = {
      url: String(input),
      path: new URL(String(input)).pathname,
      method: init?.method ?? 'GET',
      headers,
      body: init?.body === undefined ? '' : String(init.body),
    }
    calls.push(call)
    return await options.handler(call)
  })
  const ctx = new Context()
  await ctx.plugin(WebServerStub)
  await ctx.plugin(ToolsStub)
  await ctx.plugin(SkillsStub)
  await ctx.plugin(Bilibili, { enabled: true, sessionPath, requestDelayMs: 0, requestTimeoutMs: 5000, ...options.config })
  cleanup.push(async () => {
    fetchMock.mockRestore()
    await ctx.fiber.dispose()
  })
  const web = ctx.get('webServer') as unknown as WebServerStub
  const tools = ctx.get('tools') as unknown as ToolsStub
  const skills = ctx.get('skills') as unknown as SkillsStub
  const route = web.routes.find(candidate => candidate.path === '/api/bilibili')
  if (route === undefined) throw new Error('route not registered')
  const call = (method: string, url: string, body?: unknown) => callRoute(route.handler, method, url, body)
  const tool = (name: string) => {
    const definition = tools.tools.get(name)
    if (definition === undefined) throw new Error(`tool not registered: ${name}`)
    return definition
  }
  return { ctx, calls, tools, skills, call, tool, sessionPath, dir }
}

describe('registration', () => {
  it('registers all bb tools with the hidden bilibili group and the skill carrier', async () => {
    const h = await boot({ handler: () => { throw new Error('unexpected network call') } })
    const expected = [
      'bb_coin_video', 'bb_comment_video', 'bb_delete_comment', 'bb_favorite_video', 'bb_follow_user',
      'bb_get_comments', 'bb_get_favorites', 'bb_get_user', 'bb_get_user_videos', 'bb_get_video',
      'bb_like_comment', 'bb_like_video', 'bb_list_my_favorites', 'bb_login_qr_create', 'bb_login_qr_poll',
      'bb_login_status', 'bb_logout', 'bb_search_videos', 'bb_self_info',
    ]
    expect([...h.tools.tools.keys()].sort()).toEqual(expected.sort())
    for (const definition of h.tools.tools.values()) {
      expect(definition.group).toBe('bilibili')
      expect(definition.disclosure).toEqual({ default: 'hidden', unlockBy: ['skill:bilibili'] })
      expect(typeof definition.description).toBe('string')
      expect(definition.parameters).not.toBeUndefined()
    }
    expect(h.skills.providers).toHaveLength(1)
    const provider = h.skills.providers[0]!() as { list: () => Promise<Array<{ name: string; metadata?: { sections?: unknown } }>> }
    const [candidate] = await provider.list()
    expect(candidate?.name).toBe('bilibili')
    expect(candidate?.metadata?.sections).toEqual([{ ref: 'references/tools.md', tools: ['bilibili'] }])
  })

  it('starts without a session: status route and status tool report the empty state; session tools refuse', async () => {
    const h = await boot({ handler: () => { throw new Error('unexpected network call') } })
    const status = await h.call('GET', '/api/bilibili/status')
    expect(status.status).toBe(200)
    expect(status.json).toEqual({
      enabled: true,
      loggedIn: false,
      mid: '',
      nickname: '',
      avatar: '',
      savedAt: '',
      sessionPath: h.sessionPath,
      pendingQr: false,
    })
    const result = await h.tool('bb_login_status').execute({} as never) as Record<string, unknown>
    expect(result).toMatchObject({ enabled: true, loggedIn: false, verified: false, mid: '' })
    await expect(h.tool('bb_like_video').execute({ video_id: '170001' } as never)).rejects.toThrow('未登录')
    await expect(h.tool('bb_self_info').execute({} as never)).rejects.toThrow('未登录')
    await expect(h.tool('bb_list_my_favorites').execute({} as never)).rejects.toThrow('未登录')
    await expect(h.tool('bb_get_favorites').execute({ media_id: '1001' } as never)).rejects.toThrow('未登录')
    await expect(h.tool('bb_search_videos').execute({ keyword: '  ' } as never)).rejects.toThrow('keyword 不能为空')
    await expect(h.tool('bb_search_videos').execute({ keyword: '宠物', order: 'hot' } as never)).rejects.toThrow('order 仅支持')
    await expect(h.tool('bb_get_video').execute({ video_id: 'bad' } as never)).rejects.toThrow('无效的视频 ID')
    await expect(h.tool('bb_coin_video').execute({ video_id: '170001', count: 3 } as never)).rejects.toThrow('投币数量 count 仅支持 1 或 2')
    await expect(h.tool('bb_comment_video').execute({ video_id: '170001', message: '  ' } as never)).rejects.toThrow('评论内容 message 不能为空')
  })
})

describe('QR login flow and session persistence', () => {
  it('creates a QR code, polls waiting/scanned/confirmed, saves the session with 0600, and logs out', async () => {
    let pollCount = 0
    const loginUrl = 'https://passport.biligame.com/crossDomain?DedeUserID=888&DedeUserID__ckMd5=ck-discard&SESSDATA=login-sess&bili_jct=login-csrf&gourl=https%3A%2F%2Fpassport.bilibili.com'
    const h = await boot({
      handler: (call) => {
        if (call.path === '/x/passport-login/web/qrcode/generate') {
          return jsonResponse({ code: 0, data: { url: 'https://passport.bilibili.com/h5-app/passport/login/scan?navhide=1&qrcode_key=qr-key-1', qrcode_key: 'qr-key-1' } })
        }
        if (call.path === '/x/passport-login/web/qrcode/poll') {
          pollCount += 1
          if (pollCount === 1) return jsonResponse({ code: 0, data: { url: '', refresh_token: '', timestamp: 0, code: 86101, message: '未扫码' } })
          if (pollCount === 2) return jsonResponse({ code: 0, data: { url: '', refresh_token: '', timestamp: 0, code: 86090, message: '已扫码未确认' } })
          return jsonResponse(
            { code: 0, data: { url: loginUrl, refresh_token: 'refresh', timestamp: 1700000000000, code: 0, message: '' } },
            200,
            [['set-cookie', 'sid=session-id; Path=/; Domain=bilibili.com']],
          )
        }
        if (call.path === '/x/web-interface/nav') {
          return navOk({ mid: 888, uname: '新账号', face: '//i0.hdslb.com/bfs/face/new.jpg' })
        }
        throw new Error(`unexpected request ${call.path}`)
      },
    })

    const created = await h.tool('bb_login_qr_create').execute({} as never) as { qrUrl: string; qrKey: string; expiresInSeconds: number; instructions: string }
    expect(created.qrUrl).toContain('qrcode_key=qr-key-1')
    expect(created.qrKey).toBe('qr-key-1')
    expect(created.expiresInSeconds).toBe(180)
    expect(created.instructions).toContain('qr-key-1')
    const pending = await h.call('GET', '/api/bilibili/status')
    expect(pending.json.pendingQr).toBe(true)

    const first = await h.call('POST', '/api/bilibili/login/qr/poll', {})
    expect(first.status).toBe(200)
    expect(first.json).toMatchObject({ status: 'waiting', message: '等待扫码。' })
    const second = await h.tool('bb_login_qr_poll').execute({ qr_key: 'qr-key-1' } as never) as Record<string, unknown>
    expect(second).toMatchObject({ status: 'scanned', message: '已扫码，请在手机上确认登录。' })
    const third = await h.call('POST', '/api/bilibili/login/qr/poll', {})
    expect(third.status).toBe(200)
    expect(third.json).toMatchObject({
      status: 'confirmed',
      message: '登录成功。',
      user: { mid: '888', nickname: '新账号', avatar: 'https://i0.hdslb.com/bfs/face/new.jpg' },
    })

    const fileInfo = await stat(h.sessionPath)
    expect(fileInfo.mode & 0o777).toBe(0o600)
    const saved = JSON.parse(await readFile(h.sessionPath, 'utf8')) as { cookies: Record<string, string>; mid: string; nickname: string; avatar: string; savedAt: string }
    expect(saved.cookies).toMatchObject({ SESSDATA: 'login-sess', bili_jct: 'login-csrf', DedeUserID: '888', sid: 'session-id' })
    expect(saved.mid).toBe('888')
    expect(saved.nickname).toBe('新账号')
    expect(saved.avatar).toBe('https://i0.hdslb.com/bfs/face/new.jpg')
    expect(saved.savedAt).not.toBe('')

    const navCall = h.calls.find(call => call.path === '/x/web-interface/nav')!
    expect(navCall.headers.cookie).toContain('SESSDATA=login-sess')
    expect(navCall.headers.cookie).toContain('bili_jct=login-csrf')

    const status = await h.call('GET', '/api/bilibili/status')
    expect(status.json).toMatchObject({ loggedIn: true, mid: '888', nickname: '新账号', pendingQr: false })

    const loggedOut = await h.tool('bb_logout').execute({} as never) as Record<string, unknown>
    expect(loggedOut).toMatchObject({ loggedIn: false, mid: '', nickname: '' })
    await expect(stat(h.sessionPath)).rejects.toThrow()
    const after = await h.call('GET', '/api/bilibili/status')
    expect(after.json).toMatchObject({ loggedIn: false, mid: '' })
  })

  it('refuses QR creation while already logged in and rejects unknown QR keys', async () => {
    const h = await boot({
      session: SESSION,
      handler: (call) => {
        if (call.path === '/x/passport-login/web/qrcode/poll') return jsonResponse({ code: 0, data: { code: 99999, message: '未知' } })
        throw new Error(`unexpected request ${call.path}`)
      },
    })
    await expect(h.tool('bb_login_qr_create').execute({} as never)).rejects.toThrow('请先退出登录')
    // Polling a confirmed-already state returns confirmed without a network call.
    const confirmed = await h.tool('bb_login_qr_poll').execute({ qr_key: 'whatever' } as never) as Record<string, unknown>
    expect(confirmed).toMatchObject({ status: 'confirmed', user: { mid: '123', nickname: '我' } })
    await expect(h.tool('bb_login_qr_poll').execute({ qr_key: '' } as never)).rejects.toThrow('缺少二维码参数 qr_key')

    const h2 = await boot({
      handler: (call) => {
        if (call.path === '/x/passport-login/web/qrcode/generate') return jsonResponse({ code: 0, data: { url: 'u', qrcode_key: 'k' } })
        if (call.path === '/x/passport-login/web/qrcode/poll') return jsonResponse({ code: 0, data: { code: 99999, message: '未知状态' } })
        throw new Error(`unexpected request ${call.path}`)
      },
    })
    await h2.tool('bb_login_qr_create').execute({} as never)
    await expect(h2.tool('bb_login_qr_poll').execute({ qr_key: 'k' } as never)).rejects.toThrow('扫码状态未知')
  })
})

describe('live login status', () => {
  it('verifies the stored session through nav and refreshes the display identity', async () => {
    const h = await boot({
      session: SESSION,
      handler: (call) => {
        if (call.path === '/x/web-interface/nav') return navOk({ mid: 123, uname: '刷新昵称', face: '//i0.hdslb.com/bfs/face/new.jpg' })
        throw new Error(`unexpected request ${call.path}`)
      },
    })
    const result = await h.tool('bb_login_status').execute({} as never) as Record<string, unknown>
    expect(result).toMatchObject({
      enabled: true,
      loggedIn: true,
      mid: '123',
      nickname: '刷新昵称',
      avatar: 'https://i0.hdslb.com/bfs/face/new.jpg',
      verified: true,
    })
    expect(result.message).toBeUndefined()
  })

  it('clears an expired session reported by nav and keeps the session on transient failures', async () => {
    const expired = await boot({
      session: SESSION,
      handler: (call) => {
        if (call.path === '/x/web-interface/nav') return navOut()
        throw new Error(`unexpected request ${call.path}`)
      },
    })
    const result = await expired.tool('bb_login_status').execute({} as never) as Record<string, unknown>
    expect(result).toMatchObject({ loggedIn: false, mid: '', verified: true, message: '哔哩哔哩登录已过期，请重新扫码登录。' })
    await expect(stat(expired.sessionPath)).rejects.toThrow()

    const transient = await boot({
      session: SESSION,
      handler: () => { throw new Error('socket hang up') },
    })
    const failed = await transient.tool('bb_login_status').execute({} as never) as Record<string, unknown>
    expect(failed).toMatchObject({ loggedIn: true, verified: false })
    expect(String(failed.message)).toContain('状态校验失败')
    expect((await stat(transient.sessionPath)).isFile()).toBe(true)
  })
})

describe('read tools', () => {
  function readHandler(call: FetchCall): Response {
    if (call.path === '/x/frontend/finger/spi') return spiResponse()
    if (call.path === '/x/web-interface/nav') return navOk()
    if (call.path === '/x/web-interface/wbi/search/type') {
      return jsonResponse({
        code: 0,
        data: {
          page: 2,
          pagesize: 20,
          numResults: 42,
          numPages: 3,
          result: [{
            aid: 170001,
            bvid: 'BV1xx411c7mD',
            title: '<em class="keyword">宠物</em> &amp; 日常',
            author: 'UP主',
            mid: 456,
            duration: '4:18',
            play: 12345,
            video_review: 67,
            like: 89,
            favorites: 11,
            pubdate: 1700000000,
            pic: '//i0.hdslb.com/bfs/archive/a.jpg',
            description: '简介',
            typename: '动物圈',
          }],
        },
      })
    }
    if (call.path === '/x/web-interface/view') return viewResponse()
    if (call.path === '/x/v2/reply') {
      return jsonResponse({
        code: 0,
        data: {
          page: { num: 1, size: 20, count: 45, acount: 60 },
          replies: [{
            rpid: 111,
            rpid_str: '111',
            member: { mid: '9', uname: '评论者', avatar: '//i1.hdslb.com/bfs/face/c.jpg' },
            content: { message: '好视频' },
            like: 5,
            ctime: 1700000001,
            rcount: 2,
            root: 0,
            parent: 0,
            reply_control: { location: 'IP属地：北京' },
            replies: [],
          }],
        },
      })
    }
    if (call.path === '/x/space/wbi/acc/info') {
      return jsonResponse({
        code: 0,
        data: {
          mid: 12345,
          name: 'UP主',
          sex: '保密',
          face: '//i0.hdslb.com/bfs/face/u.jpg',
          sign: '签名',
          level: 6,
          birthday: '01-01',
          official: { role: 0, title: '知名UP主', desc: '认证', type: 0 },
          vip: { status: 1, type: 2, label: { text: '年度大会员' } },
        },
      })
    }
    if (call.path === '/x/relation/stat') return jsonResponse({ code: 0, data: { following: 10, follower: 20 } })
    if (call.path === '/x/space/wbi/arc/search') {
      return jsonResponse({
        code: 0,
        data: {
          list: {
            vlist: [{
              aid: 170001,
              bvid: 'BV1xx411c7mD',
              title: '投稿标题',
              description: '投稿简介',
              pic: '//i0.hdslb.com/bfs/archive/v.jpg',
              author: 'UP主',
              length: '12:34',
              play: 100,
              video_review: 5,
              comment: 3,
              favorites: 2,
              created: 1700000000,
            }],
          },
          page: { pn: 1, ps: 30, count: 1 },
        },
      })
    }
    if (call.path === '/x/v3/fav/folder/created/list-all') {
      return jsonResponse({
        code: 0,
        data: {
          count: 2,
          list: [
            { id: 1001, fid: 100, mid: 123, attr: 0, title: '默认收藏夹', media_count: 5 },
            { id: 1002, fid: 100, mid: 123, attr: 22, title: '学习', media_count: 1 },
          ],
        },
      })
    }
    if (call.path === '/x/v3/fav/resource/list') {
      return jsonResponse({
        code: 0,
        data: {
          info: { title: '默认收藏夹', media_count: 5 },
          medias: [{
            id: 170001,
            type: 2,
            title: '收藏的视频',
            cover: 'http://i0.hdslb.com/bfs/archive/f.jpg',
            intro: '简介',
            duration: 100,
            attr: 0,
            upper: { mid: 9, name: 'UP' },
            cnt_info: { play: 10, danmaku: 2, collect: 3 },
            pubtime: 1700000000,
            fav_time: 1700000100,
            bvid: 'BV1xx411c7mD',
          }],
          has_more: true,
        },
      })
    }
    throw new Error(`unexpected request ${call.path}`)
  }

  it('runs all read tools through mocked endpoints and returns compact results', async () => {
    const h = await boot({ session: SESSION, handler: readHandler })

    const search = await h.tool('bb_search_videos').execute({ keyword: '宠物', page: 2, order: 'pubdate' } as never) as {
      keyword: string; page: number; pages: number; hasMore: boolean; items: Array<{ bvid: string; title: string; duration: number; cover: string }>
    }
    expect(search).toMatchObject({ keyword: '宠物', page: 2, pages: 3, hasMore: true })
    expect(search.items[0]).toMatchObject({
      bvid: 'BV1xx411c7mD',
      title: '宠物 & 日常',
      duration: 258,
      cover: 'https://i0.hdslb.com/bfs/archive/a.jpg',
    })

    const video = await h.tool('bb_get_video').execute({ video_id: 'BV1xx411c7mD' } as never) as Record<string, unknown>
    expect(video).toMatchObject({ bvid: 'BV1xx411c7mD', aid: '170001', title: '测试视频' })

    const comments = await h.tool('bb_get_comments').execute({ video_id: '170001', page: 1, sort: 'like' } as never) as {
      total: number; hasMore: boolean; comments: Array<{ rpid: string; message: string }>
    }
    expect(comments.total).toBe(45)
    expect(comments.hasMore).toBe(true)
    expect(comments.comments[0]).toMatchObject({ rpid: '111', message: '好视频' })

    const user = await h.tool('bb_get_user').execute({ mid: '12345' } as never) as Record<string, unknown>
    expect(user).toMatchObject({ mid: '12345', name: 'UP主', following: 10, follower: 20 })

    const userVideos = await h.tool('bb_get_user_videos').execute({ mid: '12345', page: 1 } as never) as {
      total: number; hasMore: boolean; items: Array<{ bvid: string; duration: number }>
    }
    expect(userVideos).toMatchObject({ total: 1, hasMore: false })
    expect(userVideos.items[0]).toMatchObject({ bvid: 'BV1xx411c7mD', duration: 754 })

    const self = await h.tool('bb_self_info').execute({} as never) as Record<string, unknown>
    expect(self).toMatchObject({ loggedIn: true, mid: '123456', uname: '测试账号', coins: 42.5 })

    const folders = await h.tool('bb_list_my_favorites').execute({} as never) as {
      mid: string; count: number; folders: Array<{ mediaId: string; isDefault: boolean }>
    }
    expect(folders.mid).toBe('123')
    expect(folders.count).toBe(2)
    expect(folders.folders[0]).toMatchObject({ mediaId: '1001', isDefault: true })

    const favorites = await h.tool('bb_get_favorites').execute({ media_id: '1001', page: 1 } as never) as {
      title: string; hasMore: boolean; items: Array<{ aid: string; title: string; available: boolean }>
    }
    expect(favorites.title).toBe('默认收藏夹')
    expect(favorites.hasMore).toBe(true)
    expect(favorites.items[0]).toMatchObject({ aid: '170001', title: '收藏的视频', available: true })

    await expect(h.tool('bb_get_user').execute({ mid: 'abc' } as never)).rejects.toThrow('用户 mid 必须是数字 UID')
    await expect(h.tool('bb_get_comments').execute({ video_id: '170001', sort: 'hot' } as never)).rejects.toThrow('sort 仅支持')
    await expect(h.tool('bb_get_favorites').execute({ media_id: 'abc' } as never)).rejects.toThrow('收藏夹 media_id 必须是数字')
  })

  it('searches publicly without a session using fingerprint cookies', async () => {
    const h = await boot({
      handler: (call) => {
        if (call.path === '/x/frontend/finger/spi') return spiResponse()
        if (call.path === '/x/web-interface/nav') return navOut()
        if (call.path === '/x/web-interface/wbi/search/type') {
          return jsonResponse({ code: 0, data: { page: 1, pagesize: 20, numResults: 1, numPages: 1, result: [{ aid: 170001, bvid: 'BV1xx411c7mD', title: '公开结果', author: 'UP', duration: 10 }] } })
        }
        throw new Error(`unexpected request ${call.path}`)
      },
    })
    const result = await h.tool('bb_search_videos').execute({ keyword: '宠物' } as never) as { items: Array<{ title: string }> }
    expect(result.items[0]).toMatchObject({ title: '公开结果' })
    const searchCall = h.calls.find(call => call.path === '/x/web-interface/wbi/search/type')!
    expect(searchCall.headers.cookie).toContain('buvid3=B3-VALUE')
    expect(new URL(searchCall.url).searchParams.get('w_rid')).toBeTruthy()
  })
})

describe('write tools', () => {
  function writeHandler(call: FetchCall): Response {
    if (call.path === '/x/frontend/finger/spi') return spiResponse()
    if (call.path === '/x/web-interface/nav') return navOut()
    if (call.path === '/x/web-interface/view') return viewResponse()
    if (call.path === '/x/web-interface/archive/like') return jsonResponse({ code: 0, message: '0' })
    if (call.path === '/x/web-interface/coin/add') return jsonResponse({ code: 0, data: { like: true } })
    if (call.path === '/x/v3/fav/folder/created/list-all') {
      return jsonResponse({ code: 0, data: { count: 1, list: [{ id: 1001, fid: 100, mid: 123, attr: 0, title: '默认收藏夹', media_count: 5 }] } })
    }
    if (call.path === '/x/v3/fav/resource/ids') return jsonResponse({ code: 0, data: [{ id: 170001, bvid: 'BV1xx411c7mD' }] })
    if (call.path === '/x/v3/fav/resource/deal') return jsonResponse({ code: 0, data: { prompt: false } })
    if (call.path === '/x/relation/modify') return jsonResponse({ code: 0, message: '0' })
    if (call.path === '/x/v2/reply/add') return jsonResponse({ code: 0, data: { rpid: 9999, rpid_str: '9999' } })
    if (call.path === '/x/v2/reply/del') return jsonResponse({ code: 0, message: '0' })
    if (call.path === '/x/v2/reply/action') return jsonResponse({ code: 0, message: '0' })
    throw new Error(`unexpected request ${call.path}`)
  }

  it('runs every write tool and returns explicit action results', async () => {
    const h = await boot({ session: SESSION, handler: writeHandler })

    expect(await h.tool('bb_like_video').execute({ video_id: '170001' } as never)).toMatchObject({ ok: true, action: 'like_video', aid: '170001', liked: true })
    expect(await h.tool('bb_like_video').execute({ video_id: '170001', like: false } as never)).toMatchObject({ ok: true, action: 'unlike_video', liked: false })
    expect(await h.tool('bb_coin_video').execute({ video_id: '170001', count: 2, like: true } as never)).toMatchObject({
      ok: true, action: 'coin_video', multiply: 2, selectLike: true, likeResult: true,
    })
    expect(await h.tool('bb_favorite_video').execute({ video_id: '170001' } as never)).toMatchObject({
      ok: true, action: 'favorite_video', aid: '170001', mediaId: '1001', mediaTitle: '默认收藏夹', added: true,
    })
    expect(await h.tool('bb_favorite_video').execute({ video_id: '170001', add: false } as never)).toMatchObject({
      ok: true, action: 'unfavorite_video', mediaId: '1001', added: false,
    })
    expect(await h.tool('bb_follow_user').execute({ mid: '456' } as never)).toMatchObject({ ok: true, action: 'follow_user', mid: '456', following: true })
    expect(await h.tool('bb_follow_user').execute({ mid: '456', follow: false } as never)).toMatchObject({ ok: true, action: 'unfollow_user', following: false })
    expect(await h.tool('bb_comment_video').execute({ video_id: '170001', message: '测试评论', root: '111', parent: '112' } as never)).toMatchObject({
      ok: true, action: 'comment_video', aid: '170001', rpid: '9999', root: '111', parent: '112',
    })
    expect(await h.tool('bb_delete_comment').execute({ video_id: '170001', rpid: '9999' } as never)).toMatchObject({
      ok: true, action: 'delete_comment', aid: '170001', rpid: '9999',
    })
    expect(await h.tool('bb_like_comment').execute({ video_id: '170001', rpid: '9999' } as never)).toMatchObject({
      ok: true, action: 'like_comment', aid: '170001', rpid: '9999', liked: true,
    })
    expect(await h.tool('bb_like_comment').execute({ video_id: '170001', rpid: '9999', like: false } as never)).toMatchObject({
      ok: true, action: 'unlike_comment', liked: false,
    })

    const likePost = h.calls.find(call => call.path === '/x/web-interface/archive/like')!
    expect(new URLSearchParams(likePost.body).get('csrf')).toBe('csrf-seed')
    const commentPost = h.calls.find(call => call.path === '/x/v2/reply/add')!
    expect(new URLSearchParams(commentPost.body).get('message')).toBe('测试评论')
  })

  it('validates write-tool parameters before sending', async () => {
    const h = await boot({ session: SESSION, handler: writeHandler })
    await expect(h.tool('bb_like_video').execute({ video_id: '170001', like: 'yes' } as never)).rejects.toThrow()
    await expect(h.tool('bb_coin_video').execute({ video_id: '170001', count: 0 } as never)).rejects.toThrow('投币数量 count 仅支持 1 或 2')
    await expect(h.tool('bb_coin_video').execute({ video_id: '170001', like: 'yes' } as never)).rejects.toThrow()
    await expect(h.tool('bb_favorite_video').execute({ video_id: '170001', add: 'yes' } as never)).rejects.toThrow()
    await expect(h.tool('bb_favorite_video').execute({ video_id: '170001', media_id: 42 } as never)).rejects.toThrow()
    await expect(h.tool('bb_follow_user').execute({ mid: '456', follow: 'yes' } as never)).rejects.toThrow()
    await expect(h.tool('bb_comment_video').execute({ video_id: '170001', message: 'hi', root: 123 } as never)).rejects.toThrow()
    await expect(h.tool('bb_comment_video').execute({ video_id: '170001', message: 'x'.repeat(1001) } as never)).rejects.toThrow('评论内容最多 1000 个字符')
    await expect(h.tool('bb_delete_comment').execute({ video_id: '170001', rpid: 'abc' } as never)).rejects.toThrow('评论 ID rpid 必须是数字')
    await expect(h.tool('bb_like_comment').execute({ video_id: '170001', rpid: '9999', like: 'yes' } as never)).rejects.toThrow()
  })
})

describe('configuration and route errors', () => {
  it('persists config via the route, blocks tools and QR login while disabled, and keeps status working', async () => {
    const h = await boot({ handler: () => { throw new Error('unexpected network call') } })
    const updated = await h.call('POST', '/api/bilibili/config', { requestDelayMs: 700, requestTimeoutMs: 15000 })
    expect(updated.status).toBe(200)
    expect(updated.json).toMatchObject({ enabled: true, loggedIn: false })
    const invalid = await h.call('POST', '/api/bilibili/config', { requestDelayMs: 'fast' })
    expect(invalid.status).toBe(400)
    expect(String(invalid.json.error)).toContain('requestDelayMs 必须是数字')

    const disabled = await h.call('POST', '/api/bilibili/config', { enabled: false })
    expect(disabled.status).toBe(200)
    expect(disabled.json.enabled).toBe(false)
    const qr = await h.call('POST', '/api/bilibili/login/qr', {})
    expect(qr.status).toBe(400)
    expect(String(qr.json.error)).toContain('已停用')
    await expect(h.tool('bb_search_videos').execute({ keyword: '宠物' } as never)).rejects.toThrow('已停用')
    const status = await h.tool('bb_login_status').execute({} as never) as Record<string, unknown>
    expect(status).toMatchObject({ enabled: false, loggedIn: false, verified: false })
    const loggedOut = await h.tool('bb_logout').execute({} as never) as Record<string, unknown>
    expect(loggedOut).toMatchObject({ enabled: false, loggedIn: false })
  })

  it('maps risk, expired-session, and network errors to route status codes', async () => {
    const risky = await boot({
      handler: (call) => {
        if (call.path === '/x/passport-login/web/qrcode/generate') return jsonResponse({ code: -412, message: '请求被拦截' }, 412)
        if (call.path === '/x/passport-login/web/qrcode/poll') return jsonResponse({ code: -101, message: '账号未登录' })
        throw new Error(`unexpected request ${call.path}`)
      },
    })
    const blocked = await risky.call('POST', '/api/bilibili/login/qr', {})
    expect(blocked.status).toBe(429)
    expect(String(blocked.json.error)).toContain('HTTP 412')
    const expired = await risky.call('POST', '/api/bilibili/login/qr/poll', { qrKey: 'k' })
    expect(expired.status).toBe(401)
    expect(String(expired.json.error)).toContain('未登录')

    const offline = await boot({ handler: () => { throw new Error('socket hang up') } })
    const failed = await offline.call('POST', '/api/bilibili/login/qr', {})
    expect(failed.status).toBe(502)
    expect(String(failed.json.error)).toContain('哔哩哔哩请求失败')

    const unknown = await offline.call('GET', '/api/bilibili/unknown')
    expect(unknown.status).toBe(404)
    expect(String(unknown.json.error)).toContain('未知的哔哩哔哩连接器路由')
  })
})
