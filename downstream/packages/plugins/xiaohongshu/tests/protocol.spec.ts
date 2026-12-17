/** Xiaohongshu protocol: signing headers, cookie jar, envelope errors, QR login, normalizers. */
import { describe, expect, it } from 'vitest'
import {
  normalizeComments,
  normalizeNoteDetail,
  normalizeSearchResult,
  normalizeSelfInfo,
  normalizeUserInfo,
  normalizeUserNotes,
  parseCount,
  XhsApiError,
  XhsClient,
  XhsSessionExpiredError,
  XhsVerifyError,
} from '../src/protocol.ts'

interface CapturedCall {
  url: string
  method: string
  headers: Record<string, string>
  body: string | undefined
}

function makeFetch(handler: (call: CapturedCall) => Response | Promise<Response>): { impl: typeof fetch; calls: CapturedCall[] } {
  const calls: CapturedCall[] = []
  const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawHeaders = (init?.headers ?? {}) as Record<string, string>
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries(rawHeaders)) headers[key.toLowerCase()] = String(value)
    const call: CapturedCall = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body: init?.body === undefined ? undefined : String(init.body),
    }
    calls.push(call)
    return await handler(call)
  }
  return { impl: impl as typeof fetch, calls }
}

function jsonResponse(value: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } })
}

const COOKIES = { a1: 'a1-test', webId: 'webid-test', web_session: 'sess-test' }

describe('signing and request headers', () => {
  it('signs POST search requests with xhshow headers, cookie jar, and browser headers', async () => {
    const { impl, calls } = makeFetch(() => jsonResponse({ code: 0, success: true, data: { items: [], has_more: false } }))
    const client = new XhsClient({ cookies: COOKIES, fetch: impl, requestDelayMs: 0 })

    const result = await client.searchNotes({ keyword: '咖啡', page: 1, pageSize: 5 })

    expect(result).toEqual({ items: [], hasMore: false })
    expect(calls).toHaveLength(1)
    const call = calls[0]!
    expect(call.url).toBe('https://edith.xiaohongshu.com/api/sns/web/v1/search/notes')
    expect(call.method).toBe('POST')
    expect(call.headers['x-s']).toMatch(/^XYS_/)
    expect(call.headers['x-s-common']).toBeTruthy()
    expect(call.headers['x-t']).toMatch(/^\d+$/)
    expect(call.headers['x-b3-traceid']).toBeTruthy()
    expect(call.headers['x-xray-traceid']).toBeTruthy()
    expect(call.headers['x-rap-param']).toBeTruthy()
    expect(call.headers.cookie).toBe('a1=a1-test; webId=webid-test; web_session=sess-test')
    expect(call.headers['user-agent']).toContain('Chrome/131')
    expect(call.headers.origin).toBe('https://www.xiaohongshu.com')
    expect(call.headers.referer).toBe('https://www.xiaohongshu.com/')
    expect(call.headers.accept).toBe('application/json, text/plain, */*')
    expect(call.headers['content-type']).toBe('application/json;charset=UTF-8')
    const body = JSON.parse(call.body ?? '{}') as Record<string, unknown>
    expect(body).toMatchObject({ keyword: '咖啡', page: 1, page_size: 5, sort: 'general', note_type: 0 })
    expect(typeof body.search_id).toBe('string')
    expect(body.image_formats).toEqual(['jpg', 'webp', 'avif'])

    await client.searchNotes({ keyword: '咖啡', page: 2, pageSize: 5 })
    const second = JSON.parse(calls[1]!.body ?? '{}') as Record<string, unknown>
    expect(second.search_id).toBe(body.search_id)
    expect(second.page).toBe(2)
  })

  it('builds signed GET query URLs and uses XYW signing for user endpoints', async () => {
    const { impl, calls } = makeFetch((call) => {
      if (call.url.includes('/comment/page')) return jsonResponse({ code: 0, success: true, data: { comments: [] } })
      if (call.url.includes('/user/otherinfo')) return jsonResponse({ code: 0, success: true, data: { basic_info: { user_id: 'u1', nickname: '作者' } } })
      if (call.url.includes('/user_posted')) return jsonResponse({ code: 0, success: true, data: { notes: [] } })
      return jsonResponse({ code: 0, success: true, data: {} })
    })
    const client = new XhsClient({ cookies: COOKIES, fetch: impl, requestDelayMs: 0 })

    await client.getComments('note-1', { cursor: '', xsecToken: 'tok=en' })
    expect(calls[0]!.url).toBe('https://edith.xiaohongshu.com/api/sns/web/v2/comment/page?note_id=note-1&cursor=&top_comment_id=&image_formats=jpg,webp,avif&xsec_token=tok%3Den')
    expect(calls[0]!.method).toBe('GET')
    expect(calls[0]!.headers['x-s']).toMatch(/^XYS_/)
    expect(calls[0]!.headers.cookie).toContain('web_session=sess-test')

    await client.getUser('u1')
    expect(calls[1]!.url).toBe('https://edith.xiaohongshu.com/api/sns/web/v1/user/otherinfo?target_user_id=u1')
    expect(calls[1]!.headers['x-s']).toMatch(/^XYW_/)

    await client.getUserNotes('u1')
    expect(calls[2]!.url).toBe('https://edith.xiaohongshu.com/api/sns/web/v1/user_posted?num=30&cursor=&user_id=u1&image_scenes=FD_WM_WEBP')
    expect(calls[2]!.headers['x-s']).toMatch(/^XYW_/)
  })

  it('posts feed requests with x-rap-param and normalizes the note', async () => {
    const { impl, calls } = makeFetch(() => jsonResponse({
      code: 0,
      success: true,
      data: {
        items: [{
          id: 'note-1',
          xsec_token: 'tok-1',
          note_card: {
            title: '标题',
            desc: '正文',
            type: 'normal',
            user: { user_id: 'u-1', nickname: '作者' },
            interact_info: { liked_count: '1.2万' },
            image_list: [{ url_default: 'https://img/1.jpg' }],
          },
        }],
      },
    }))
    const client = new XhsClient({ cookies: COOKIES, fetch: impl, requestDelayMs: 0 })

    const note = await client.getNote('note-1', 'tok-1', 'pc_search')

    const call = calls[0]!
    expect(call.url).toBe('https://edith.xiaohongshu.com/api/sns/web/v1/feed')
    expect(call.headers['x-rap-param']).toBeTruthy()
    expect(JSON.parse(call.body ?? '{}')).toEqual({
      source_note_id: 'note-1',
      image_formats: ['jpg', 'webp', 'avif'],
      extra: { need_body_topic: '1' },
      xsec_source: 'pc_search',
      xsec_token: 'tok-1',
    })
    expect(note).toMatchObject({ id: 'note-1', title: '标题', desc: '正文', likedCount: 12000, images: ['https://img/1.jpg'], xsecToken: 'tok-1' })
  })

  it('reports an empty feed result with a token hint', async () => {
    const { impl } = makeFetch(() => jsonResponse({ code: 0, success: true, data: { items: [] } }))
    const client = new XhsClient({ cookies: COOKIES, fetch: impl, requestDelayMs: 0 })
    await expect(client.getNote('note-missing')).rejects.toThrow('xsec_token')
  })
})

describe('cookie jar and envelope handling', () => {
  it('merges set-cookie headers and sends them on the next request', async () => {
    let callIndex = 0
    const { impl, calls } = makeFetch(() => {
      callIndex += 1
      if (callIndex === 1) {
        const headers = new Headers({ 'content-type': 'application/json' })
        headers.append('set-cookie', 'web_session=rotated; Path=/; HttpOnly')
        headers.append('set-cookie', 'acw_tc=abc123; Path=/')
        return new Response(JSON.stringify({ code: 0, success: true, data: { user_id: 'u1', guest: false, nickname: '小红', red_id: 'red-1' } }), { status: 200, headers })
      }
      return jsonResponse({ code: 0, success: true, data: { user_id: 'u1', guest: false } })
    })
    const client = new XhsClient({ cookies: COOKIES, fetch: impl, requestDelayMs: 0 })

    const info = await client.selfInfo()
    expect(info).toEqual({ userId: 'u1', nickname: '小红', redId: 'red-1', guest: false })
    expect(calls[0]!.url).toBe('https://edith.xiaohongshu.com/api/sns/web/v2/user/me')
    expect(client.cookies().web_session).toBe('rotated')
    expect(client.cookies().acw_tc).toBe('abc123')

    await client.selfInfo()
    expect(calls[1]!.headers.cookie).toContain('web_session=rotated')
    expect(calls[1]!.headers.cookie).toContain('acw_tc=abc123')
  })

  it('maps envelope and HTTP failures to Chinese diagnostics', async () => {
    let response: () => Response = () => jsonResponse({ code: -100, success: false, msg: '登录已过期', data: {} })
    const { impl } = makeFetch(() => response())
    const client = new XhsClient({ cookies: COOKIES, fetch: impl, requestDelayMs: 0 })

    await expect(client.selfInfo()).rejects.toBeInstanceOf(XhsSessionExpiredError)
    await expect(client.selfInfo()).rejects.toThrow('登录已过期')

    response = () => jsonResponse({ code: 300012, success: false, msg: 'blocked' })
    await expect(client.selfInfo()).rejects.toThrow('IP')

    response = () => jsonResponse({ code: 999, success: false, msg: 'boom' })
    await expect(client.selfInfo()).rejects.toThrow('（code=999）：boom')

    response = () => jsonResponse({ code: 0, success: true, data: {} }, 461, { verifytype: 'captcha', verifyuuid: 'v-1' })
    const verifyError = await client.selfInfo().catch((error: unknown) => error)
    expect(verifyError).toBeInstanceOf(XhsVerifyError)
    expect((verifyError as XhsVerifyError).verifyType).toBe('captcha')
    expect((verifyError as XhsVerifyError).verifyUuid).toBe('v-1')
    expect((verifyError as XhsVerifyError).message).toContain('人机验证')

    response = () => jsonResponse({ success: false, code: 500 }, 500)
    await expect(client.selfInfo()).rejects.toThrow('HTTP 500')

    response = () => new Response('not json', { status: 200, headers: { 'content-type': 'text/plain' } })
    await expect(client.selfInfo()).rejects.toThrow('非 JSON')

    response = () => { throw new TypeError('network down') }
    const networkError = await client.selfInfo().catch((error: unknown) => error)
    expect(networkError).toBeInstanceOf(XhsApiError)
    expect((networkError as Error).message).toContain('网络错误')
  })
})

describe('QR-code login flow', () => {
  function loginFetch() {
    let userinfoCalls = 0
    let statusCalls = 0
    return makeFetch((call) => {
      if (call.url.endsWith('/api/sns/web/v1/login/activate')) {
        return jsonResponse({ code: 0, success: true, data: { user_id: 'guest-user', session: 'guest-session', secure_session: 'guest-sec' } })
      }
      if (call.url.endsWith('/api/sns/web/v1/login/qrcode/create')) {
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
      if (call.url.endsWith('/api/qrcode/userinfo')) {
        userinfoCalls += 1
        if (userinfoCalls === 1) return jsonResponse({ code: 0, success: true, data: { codeStatus: 0 } })
        if (userinfoCalls === 2) return jsonResponse({ code: 0, success: true, data: { codeStatus: 1, userId: 'real-user' } })
        return jsonResponse({ code: 0, success: true, data: { codeStatus: 2, userId: 'real-user' } })
      }
      if (call.url.includes('/api/sns/web/v1/login/qrcode/status')) {
        statusCalls += 1
        if (statusCalls === 1) {
          return jsonResponse({
            code: 0,
            success: true,
            data: { login_info: { user_id: 'guest-user', session: 'guest-session', secure_session: 'guest-sec' } },
          })
        }
        return jsonResponse({
          code: 0,
          success: true,
          data: { login_info: { user_id: 'real-user', session: 'real-session', secure_session: 'real-sec' } },
        })
      }
      if (call.url.endsWith('/api/sns/web/v2/user/me')) {
        const loggedIn = (call.headers.cookie ?? '').includes('web_session=real-session')
        return jsonResponse({
          code: 0,
          success: true,
          data: loggedIn
            ? { user_id: 'real-user', guest: false, nickname: '小红', red_id: 'red-1' }
            : { user_id: 'guest-user', guest: true },
        })
      }
      return jsonResponse({ code: 0, success: true, data: {} })
    })
  }

  it('runs activate → qrCreate → qrPoll → completeLogin with recorded response shapes', async () => {
    const { impl, calls } = loginFetch()
    const client = new XhsClient({ fetch: impl, requestDelayMs: 0, sleep: async () => {} })

    const activated = await client.activate()
    expect(activated.session).toBe('guest-session')
    expect(client.cookies().web_session).toBe('guest-session')
    expect(client.cookies().web_session_sec).toBe('guest-sec')

    const qr = await client.qrCreate()
    expect(qr).toEqual({
      url: 'https://www.xiaohongshu.com/mobile/login?qrId=qr-1&xhs_code=code-1',
      qr_id: 'qr-1',
      code: 'code-1',
      multi_flag: 0,
    })

    expect((await client.qrPoll('qr-1', 'code-1')).codeStatus).toBe(0)
    expect((await client.qrPoll('qr-1', 'code-1')).codeStatus).toBe(1)
    const confirmed = await client.qrPoll('qr-1', 'code-1')
    expect(confirmed.codeStatus).toBe(2)
    expect(confirmed.userId).toBe('real-user')

    const completion = await client.completeLogin('qr-1', 'code-1', confirmed.userId)
    expect(completion.userId).toBe('real-user')
    expect(completion.nickname).toBe('小红')
    expect(completion.redId).toBe('red-1')
    expect(client.cookies().web_session).toBe('real-session')
    expect(client.cookies().web_session_sec).toBe('real-sec')

    const activateCall = calls.find(call => call.url.endsWith('/login/activate'))!
    expect(activateCall.method).toBe('POST')
    expect(activateCall.body).toBe('{}')
    expect(activateCall.headers['x-s']).toMatch(/^XYS_/)
    const createCall = calls.find(call => call.url.endsWith('/login/qrcode/create'))!
    expect(JSON.parse(createCall.body ?? '{}')).toEqual({ qr_type: 1 })
    const userinfoCall = calls.find(call => call.url.endsWith('/api/qrcode/userinfo'))!
    expect(userinfoCall.headers['service-tag']).toBe('webcn')
    expect(JSON.parse(userinfoCall.body ?? '{}')).toEqual({ qrId: 'qr-1', code: 'code-1' })
    const statusCalls = calls.filter(call => call.url.includes('/login/qrcode/status'))
    expect(statusCalls).toHaveLength(2)
    expect(statusCalls[0]!.method).toBe('GET')
    expect(statusCalls[0]!.url).toBe('https://edith.xiaohongshu.com/api/sns/web/v1/login/qrcode/status?qr_id=qr-1&code=code-1')
  })

  it('rejects an incomplete QR creation payload', async () => {
    const { impl } = makeFetch(() => jsonResponse({ code: 0, success: true, data: { url: 'https://example/only-url' } }))
    const client = new XhsClient({ fetch: impl, requestDelayMs: 0 })
    await expect(client.qrCreate()).rejects.toThrow('二维码生成失败')
  })

  it('fails completion when the confirmed user never becomes the session user', async () => {
    const { impl } = makeFetch((call) => {
      if (call.url.includes('/login/qrcode/status')) {
        return jsonResponse({ code: 0, success: true, data: { login_info: { user_id: 'guest-user', session: 'guest-session' } } })
      }
      return jsonResponse({ code: 0, success: true, data: { user_id: 'guest-user', guest: true } })
    })
    const client = new XhsClient({ fetch: impl, requestDelayMs: 0, sleep: async () => {} })
    await expect(client.completeLogin('qr-1', 'code-1', 'real-user', 2, 0)).rejects.toThrow('未能取得登录会话')
  })
})

describe('response normalizers', () => {
  it('parses Chinese count notation', () => {
    expect(parseCount('1.2万')).toBe(12000)
    expect(parseCount('3亿')).toBe(300000000)
    expect(parseCount('1,234')).toBe(1234)
    expect(parseCount('7')).toBe(7)
    expect(parseCount(undefined)).toBe(0)
  })

  it('normalizes search results and skips non-note entries', () => {
    const result = normalizeSearchResult({
      items: [
        {
          id: 'note-1',
          model_type: 'note',
          xsec_token: 'tok-1',
          note_card: {
            type: 'normal',
            display_title: '标题',
            user: { user_id: 'u-1', nickname: '作者' },
            interact_info: { liked_count: '1.2万', collected_count: '34', comment_count: '5', share_count: '6' },
            image_list: [{ url_default: 'https://img/1.jpg' }],
          },
        },
        { id: 'ad-1', model_type: 'rec_query' },
        {
          id: 'note-2',
          note_card: { title: '第二条', type: 'video', user: { id: 'u-2', nick_name: '作者二' }, interact_info: { liked_count: 10 } },
        },
      ],
      has_more: true,
    })
    expect(result.hasMore).toBe(true)
    expect(result.items).toHaveLength(2)
    expect(result.items[0]).toEqual({
      id: 'note-1',
      title: '标题',
      desc: '',
      type: 'normal',
      author: { userId: 'u-1', nickname: '作者' },
      likedCount: 12000,
      collectedCount: 34,
      commentCount: 5,
      shareCount: 6,
      cover: 'https://img/1.jpg',
      xsecToken: 'tok-1',
    })
    expect(result.items[1]).toMatchObject({ id: 'note-2', title: '第二条', type: 'video', author: { userId: 'u-2', nickname: '作者二' } })
  })

  it('normalizes note detail, comments, user info, user notes, and self info', () => {
    const note = normalizeNoteDetail({
      items: [{
        id: 'note-1',
        xsec_token: 'tok-1',
        note_card: {
          title: '标题',
          desc: '正文',
          type: 'normal',
          user: { user_id: 'u-1', nickname: '作者' },
          interact_info: { liked_count: '10' },
          tag_list: [{ name: '咖啡' }, { name: '' }],
          image_list: [{ url_default: 'https://img/1.jpg' }, { url: 'https://img/2.jpg' }],
          video: { media: { stream: { h264: [{ master_url: 'https://video/1.mp4' }] } } },
        },
      }],
    }, 'fallback')
    expect(note).toMatchObject({
      id: 'note-1',
      title: '标题',
      desc: '正文',
      tags: ['咖啡'],
      images: ['https://img/1.jpg', 'https://img/2.jpg'],
      videoUrl: 'https://video/1.mp4',
    })

    const comments = normalizeComments({
      comments: [{
        id: 'c1',
        content: '好喝',
        like_count: '12',
        sub_comment_count: 1,
        create_time: 1700000000000,
        ip_location: '上海',
        user_info: { user_id: 'u-3', nickname: '评论者' },
        sub_comments: [{ id: 'c1-1', content: '同感', like_count: '2', user_info: { nickname: '回复者' } }],
      }],
      cursor: 'next',
      has_more: false,
      total: '1',
    })
    expect(comments.cursor).toBe('next')
    expect(comments.hasMore).toBe(false)
    expect(comments.total).toBe(1)
    expect(comments.comments[0]).toEqual({
      id: 'c1',
      content: '好喝',
      likeCount: 12,
      subCommentCount: 1,
      createTime: 1700000000000,
      ipLocation: '上海',
      author: { userId: 'u-3', nickname: '评论者' },
      subComments: [{ id: 'c1-1', content: '同感', likeCount: 2, author: { userId: '', nickname: '回复者' } }],
    })

    const user = normalizeUserInfo({
      basic_info: { user_id: 'u-1', nickname: '作者', red_id: 'red1', desc: '简介', ip_location: '北京' },
      interactions: [{ type: 'fans', count: '1.5万' }, { type: 'follows', count: '20' }],
    })
    expect(user).toEqual({
      userId: 'u-1',
      nickname: '作者',
      redId: 'red1',
      desc: '简介',
      ipLocation: '北京',
      stats: { fans: 15000, follows: 20 },
    })

    const notes = normalizeUserNotes({
      notes: [{ note_id: 'n1', display_title: '标题', type: 'video', interact_info: { liked_count: '99' }, image_list: [{ url_default: 'https://img/c.jpg' }], xsec_token: 'tok' }],
      cursor: 'c2',
      has_more: true,
    })
    expect(notes).toEqual({
      notes: [{ id: 'n1', title: '标题', type: 'video', likedCount: 99, cover: 'https://img/c.jpg', xsecToken: 'tok' }],
      cursor: 'c2',
      hasMore: true,
    })

    expect(normalizeSelfInfo({ user_id: 'u-1', guest: false, nickname: '作者', red_id: 'red1' })).toEqual({ userId: 'u-1', nickname: '作者', redId: 'red1', guest: false })
    expect(normalizeSelfInfo({ user_id: 'g-1', guest: true })).toEqual({ userId: 'g-1', nickname: '', redId: '', guest: true })
  })
})

describe('request throttling', () => {
  it('waits requestDelayMs between consecutive requests', async () => {
    let now = 1000
    const sleeps: number[] = []
    const { impl } = makeFetch(() => jsonResponse({ code: 0, success: true, data: { user_id: 'u1', guest: false } }))
    const client = new XhsClient({
      cookies: COOKIES,
      fetch: impl,
      requestDelayMs: 500,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms)
        now += ms
      },
    })
    await client.selfInfo()
    await client.selfInfo()
    expect(sleeps).toEqual([500])
  })
})