/** Protocol: WBI signing, cookie jar, QR login, read endpoints, write actions, error mapping. */
import { describe, expect, it, vi } from 'vitest'
import {
  BILIBILI_API_HOST,
  BILIBILI_PASSPORT_HOST,
  BilibiliApiError,
  BilibiliClient,
  BilibiliCsrfError,
  BilibiliRiskError,
  BilibiliSessionExpiredError,
  BilibiliSignatureError,
  cleanHtmlText,
  extractWbiKey,
  normalizeImageUrl,
  parseDuration,
  parseVideoIdentifier,
  wbiMixinKey,
  wbiSignedQuery,
  type BilibiliClientOptions,
} from '../src/protocol.ts'

interface FetchCall {
  url: string
  host: string
  path: string
  method: string
  headers: Record<string, string>
  body: string
  params: URLSearchParams
}

const WBI = {
  img_url: 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
  sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
}
const IMG_KEY = '7cd084941338484aae1ad9425b84077c'
const SUB_KEY = '4932caff0ff746eab6f01bf08b70ac45'

function jsonResponse(value: unknown, status = 200, headers: Array<[string, string]> = []): Response {
  return new Response(JSON.stringify(value), { status, headers: [['content-type', 'application/json'], ...headers] })
}

function navResponse(loggedIn: boolean, data: Record<string, unknown> = {}): Response {
  if (!loggedIn) return jsonResponse({ code: -101, message: '账号未登录', data: { isLogin: false, wbi_img: WBI } })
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
      vipStatus: 1,
      vipType: 2,
      vip_label: { text: '年度大会员' },
      wallet: { bcoin_balance: 3 },
      wbi_img: WBI,
      ...data,
    },
  })
}

function fingerprintResponse(): Response {
  return jsonResponse({ code: 0, message: 'ok', data: { b_3: 'B3-VALUE', b_4: 'B4-VALUE' } })
}

function makeClient(handler: (call: FetchCall) => Response | Promise<Response>, options: BilibiliClientOptions = {}) {
  const calls: FetchCall[] = []
  const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[key.toLowerCase()] = String(value)
    const call: FetchCall = {
      url,
      host: new URL(url).host,
      path: new URL(url).pathname,
      method: init?.method ?? 'GET',
      headers,
      body: init?.body === undefined ? '' : String(init.body),
      params: new URL(url).searchParams,
    }
    calls.push(call)
    return await handler(call)
  }) as typeof fetch
  const client = new BilibiliClient({ fetch: fetchMock, requestDelayMs: 0, timeoutMs: 5000, ...options })
  return { client, calls }
}

describe('WBI signing helpers', () => {
  it('derives the documented mixin key and signed query', () => {
    expect(wbiMixinKey(IMG_KEY, SUB_KEY)).toBe('ea1db124af3c7062474693fa704f4ff8')
    expect(extractWbiKey(WBI.img_url)).toBe(IMG_KEY)
    expect(extractWbiKey(WBI.sub_url)).toBe(SUB_KEY)
    expect(extractWbiKey('')).toBe('')
    expect(wbiSignedQuery({ foo: '114', bar: '514', zab: '1919810' }, IMG_KEY, SUB_KEY, 1702204169))
      .toBe('bar=514&foo=114&wts=1702204169&zab=1919810&w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4')
  })

  it('encodes Chinese and spaces with encodeURIComponent and strips !\'()* from values', () => {
    const query = wbiSignedQuery({ foo: 'one one four', bar: '五一四', baz: '19!198(1)0*' }, IMG_KEY, SUB_KEY, 1702204169)
    expect(query.startsWith('bar=%E4%BA%94%E4%B8%80%E5%9B%9B&baz=1919810&foo=one%20one%20four&wts=1702204169&w_rid=')).toBe(true)
    expect(query).toContain('&w_rid=')
  })
})

describe('normalization helpers', () => {
  it('strips HTML tags and decodes entities in search titles', () => {
    expect(cleanHtmlText('<em class="keyword">宠物</em> &amp; 日常 &lt;1&gt; &#x4E2D;')).toBe('宠物 & 日常 <1> 中')
    expect(cleanHtmlText('  plain  ')).toBe('plain')
  })

  it('normalizes image URLs to HTTPS', () => {
    expect(normalizeImageUrl('//i0.hdslb.com/bfs/archive/a.jpg')).toBe('https://i0.hdslb.com/bfs/archive/a.jpg')
    expect(normalizeImageUrl('http://i0.hdslb.com/bfs/archive/a.jpg')).toBe('https://i0.hdslb.com/bfs/archive/a.jpg')
    expect(normalizeImageUrl('https://i0.hdslb.com/a.jpg')).toBe('https://i0.hdslb.com/a.jpg')
    expect(normalizeImageUrl(undefined)).toBe('')
  })

  it('parses durations from seconds and clock text', () => {
    expect(parseDuration(258)).toBe(258)
    expect(parseDuration('4:18')).toBe(258)
    expect(parseDuration('1:02:03')).toBe(3723)
    expect(parseDuration('58')).toBe(58)
    expect(parseDuration('')).toBe(0)
    expect(parseDuration('bad')).toBe(0)
  })

  it('parses BV, av, and numeric video identifiers and rejects garbage', () => {
    expect(parseVideoIdentifier('BV1xx411c7mD')).toEqual({ bvid: 'BV1xx411c7mD' })
    expect(parseVideoIdentifier('av170001')).toEqual({ aid: '170001' })
    expect(parseVideoIdentifier('170001')).toEqual({ aid: '170001' })
    expect(() => parseVideoIdentifier('not-a-video')).toThrow('无效的视频 ID')
    expect(() => parseVideoIdentifier('')).toThrow('无效的视频 ID')
  })
})

describe('search signing and normalization', () => {
  it('fetches buvid cookies, signs the WBI search query, and returns compact rows', async () => {
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/nav') return navResponse(false)
      if (call.path === '/x/web-interface/wbi/search/type') {
        return jsonResponse({
          code: 0,
          data: {
            page: 2,
            pagesize: 20,
            numResults: 42,
            numPages: 3,
            result: [{
              aid: 123,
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
      throw new Error(`unexpected request ${call.path}`)
    }, { now: () => 1702204169000 })

    const result = await client.searchVideos('宠物', { page: 2, order: 'pubdate' })
    expect(calls.map(call => call.path)).toEqual([
      '/x/frontend/finger/spi',
      '/x/web-interface/nav',
      '/x/web-interface/wbi/search/type',
    ])
    const searchCall = calls[2]!
    expect(searchCall.headers.cookie).toContain('buvid3=B3-VALUE')
    expect(searchCall.headers.cookie).toContain('buvid4=B4-VALUE')
    expect(searchCall.headers.cookie).toMatch(/b_nut=\d+/)
    expect(searchCall.headers.referer).toBe('https://www.bilibili.com/')
    expect(searchCall.headers['user-agent']).toContain('Chrome/')
    expect(searchCall.host).toBe('api.bilibili.com')
    expect(searchCall.params.get('search_type')).toBe('video')
    expect(searchCall.params.get('keyword')).toBe('宠物')
    expect(searchCall.params.get('order')).toBe('pubdate')
    expect(searchCall.params.get('page')).toBe('2')
    expect(searchCall.params.get('wts')).toBe('1702204169')
    const expectedQuery = wbiSignedQuery({ search_type: 'video', keyword: '宠物', order: 'pubdate', page: '2' }, IMG_KEY, SUB_KEY, 1702204169)
    expect(searchCall.url.slice(searchCall.url.indexOf('?') + 1)).toBe(expectedQuery)
    expect(result).toEqual({
      keyword: '宠物',
      page: 2,
      pageSize: 20,
      total: 42,
      pages: 3,
      hasMore: true,
      items: [{
        bvid: 'BV1xx411c7mD',
        aid: '123',
        title: '宠物 & 日常',
        author: 'UP主',
        mid: '456',
        duration: 258,
        play: 12345,
        danmaku: 67,
        like: 89,
        favorites: 11,
        pubdate: 1700000000,
        cover: 'https://i0.hdslb.com/bfs/archive/a.jpg',
        url: 'https://www.bilibili.com/video/BV1xx411c7mD',
        description: '简介',
        typename: '动物圈',
      }],
    })
  })

  it('rejects an empty keyword and an unsupported order before any request', async () => {
    const { client, calls } = makeClient(() => { throw new Error('unexpected network call') })
    await expect(client.searchVideos('  ')).rejects.toThrow('keyword 不能为空')
    await expect(client.searchVideos('宠物', { order: 'hot' as never })).rejects.toThrow('order 仅支持')
    expect(calls).toHaveLength(0)
  })

  it('maps HTTP 412 and HTTP 429 to explicit risk errors without retrying', async () => {
    const blocked = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/nav') return navResponse(false)
      return jsonResponse({ code: -412, message: '请求被拦截' }, 412)
    })
    const blockedError = await blocked.client.searchVideos('宠物').catch((error: unknown) => error)
    expect(blockedError).toBeInstanceOf(BilibiliRiskError)
    expect((blockedError as Error).message).toContain('HTTP 412')
    expect(blocked.calls).toHaveLength(3)
    expect(blocked.calls.filter(call => call.path.endsWith('/search/type'))).toHaveLength(1)

    const limited = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/nav') return navResponse(false)
      return jsonResponse({ code: -509, message: '请求过于频繁' }, 429)
    })
    await expect(limited.client.searchVideos('宠物')).rejects.toThrow('HTTP 429')
  })

  it('refreshes WBI keys once when the search endpoint returns v_voucher', async () => {
    let navCount = 0
    let searchCount = 0
    const freshWbi = {
      img_url: 'https://i0.hdslb.com/bfs/wbi/653657f524a547ac981ded72ea172057.png',
      sub_url: 'https://i0.hdslb.com/bfs/wbi/6e4909c702f846728e64f6007736a338.png',
    }
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/nav') {
        navCount += 1
        return jsonResponse({ code: -101, message: '账号未登录', data: { isLogin: false, wbi_img: navCount === 1 ? WBI : freshWbi } })
      }
      if (call.path === '/x/web-interface/wbi/search/type') {
        searchCount += 1
        if (searchCount === 1) return jsonResponse({ code: 0, data: { v_voucher: 'voucher_abc' } })
        return jsonResponse({ code: 0, data: { page: 1, pagesize: 20, numResults: 1, numPages: 1, result: [] } })
      }
      throw new Error(`unexpected request ${call.path}`)
    }, { now: () => 1702204169000 })
    const result = await client.searchVideos('宠物')
    expect(result.items).toEqual([])
    expect(navCount).toBe(2)
    expect(searchCount).toBe(2)
    const secondSearch = calls.filter(call => call.path.endsWith('/search/type'))[1]!
    expect(secondSearch.params.get('w_rid')).toBe(
      wbiSignedQuery({ search_type: 'video', keyword: '宠物', order: 'totalrank', page: '1' }, '653657f524a547ac981ded72ea172057', '6e4909c702f846728e64f6007736a338', 1702204169).split('w_rid=')[1],
    )
  })

  it('surfaces code -352 as a signature risk error after the retry', async () => {
    let searchCount = 0
    const { client } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/nav') return navResponse(false)
      searchCount += 1
      return jsonResponse({ code: -352, message: '风控校验失败' })
    })
    await expect(client.searchVideos('宠物')).rejects.toThrow(BilibiliSignatureError)
    expect(searchCount).toBe(2)
  })
})

describe('QR login', () => {
  it('creates a QR code through passport and polls waiting/scanned/expired states', async () => {
    const pollCodes = [86101, 86090, 86038]
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/passport-login/web/qrcode/generate') {
        return jsonResponse({ code: 0, data: { url: 'https://passport.bilibili.com/h5-app/passport/login/scan?navhide=1&qrcode_key=abc', qrcode_key: 'abc' } })
      }
      if (call.path === '/x/passport-login/web/qrcode/poll') {
        const code = pollCodes.shift() ?? 0
        return jsonResponse({ code: 0, data: { url: '', refresh_token: '', timestamp: 0, code, message: code === 86101 ? '未扫码' : code === 86090 ? '二维码已扫码未确认' : '二维码已失效' } })
      }
      throw new Error(`unexpected request ${call.path}`)
    })
    const created = await client.qrGenerate()
    expect(created).toEqual({ url: 'https://passport.bilibili.com/h5-app/passport/login/scan?navhide=1&qrcode_key=abc', qrcodeKey: 'abc' })
    expect(calls[0]!.host).toBe('passport.bilibili.com')

    expect((await client.qrPoll('abc')).status).toBe('waiting')
    expect((await client.qrPoll('abc')).status).toBe('scanned')
    expect((await client.qrPoll('abc')).status).toBe('expired')
    await expect(client.qrPoll('   ')).rejects.toThrow('缺少二维码参数 qrcode_key')
  })

  it('extracts login cookies from the cross-domain URL and Set-Cookie headers on confirmation', async () => {
    const loginUrl = 'https://passport.biligame.com/crossDomain?DedeUserID=123456&DedeUserID__ckMd5=ckmd5&SESSDATA=sess%2Cdata&bili_jct=csrf-token&gourl=https%3A%2F%2Fpassport.bilibili.com'
    const { client } = makeClient((call) => {
      if (call.path === '/x/passport-login/web/qrcode/poll') {
        return jsonResponse(
          { code: 0, data: { url: loginUrl, refresh_token: 'refresh', timestamp: 1662363009601, code: 0, message: '' } },
          200,
          [['set-cookie', 'sid=session-id; Path=/; Domain=bilibili.com'], ['set-cookie', 'buvid3=from-header; Path=/']],
        )
      }
      throw new Error(`unexpected request ${call.path}`)
    })
    const polled = await client.qrPoll('abc')
    expect(polled).toEqual({ status: 'confirmed', message: '登录成功', refreshToken: 'refresh', timestamp: 1662363009601 })
    expect(client.cookies()).toMatchObject({
      SESSDATA: 'sess,data',
      bili_jct: 'csrf-token',
      DedeUserID: '123456',
      DedeUserID__ckMd5: 'ckmd5',
      sid: 'session-id',
      buvid3: 'from-header',
    })
    expect(client.hasLoginCookie()).toBe(true)
  })

  it('reports an unknown poll status', async () => {
    const { client } = makeClient(() => jsonResponse({ code: 0, data: { url: '', refresh_token: '', timestamp: 0, code: 99999, message: '未知状态' } }))
    await expect(client.qrPoll('abc')).rejects.toThrow('扫码状态未知')
  })
})

describe('video, comments, user and favorites reads', () => {
  it('normalizes video detail and accepts BV/av/aid identifiers', async () => {
    const viewData = {
      bvid: 'BV1xx411c7mD',
      aid: 170001,
      title: '测试视频',
      desc: '视频简介',
      pic: 'http://i0.hdslb.com/bfs/archive/cover.jpg',
      duration: 258,
      pubdate: 1700000000,
      ctime: 1700000001,
      owner: { mid: 456, name: 'UP主', face: '//i0.hdslb.com/bfs/face/up.jpg' },
      stat: { view: 1000, danmaku: 20, reply: 10, favorite: 5, coin: 8, share: 3, like: 99 },
      cid: 900001,
      videos: 2,
      tname: '动物圈',
      pages: [{ cid: 900001, page: 1, part: 'P1', duration: 100 }, { cid: 900002, page: 2, part: 'P2', duration: 158 }],
    }
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/view') return jsonResponse({ code: 0, data: viewData })
      throw new Error(`unexpected request ${call.path}`)
    })
    const detail = await client.getVideo('BV1xx411c7mD')
    expect(calls.find(call => call.path === '/x/web-interface/view')!.params.get('bvid')).toBe('BV1xx411c7mD')
    expect(detail).toEqual({
      bvid: 'BV1xx411c7mD',
      aid: '170001',
      title: '测试视频',
      desc: '视频简介',
      cover: 'https://i0.hdslb.com/bfs/archive/cover.jpg',
      duration: 258,
      pubdate: 1700000000,
      ctime: 1700000001,
      owner: { mid: '456', name: 'UP主', face: 'https://i0.hdslb.com/bfs/face/up.jpg' },
      stats: { view: 1000, danmaku: 20, reply: 10, favorite: 5, coin: 8, share: 3, like: 99 },
      cid: '900001',
      videos: 2,
      tname: '动物圈',
      pages: [{ cid: '900001', page: 1, part: 'P1', duration: 100 }, { cid: '900002', page: 2, part: 'P2', duration: 158 }],
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
    })
    await expect(client.getVideo('bad-id')).rejects.toThrow('无效的视频 ID')
    expect(BILIBILI_API_HOST).toBe('https://api.bilibili.com')
    expect(BILIBILI_PASSPORT_HOST).toBe('https://passport.bilibili.com')
  })

  it('reads comments for a BV id, resolving aid through view', async () => {
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/nav') return navResponse(false)
      if (call.path === '/x/web-interface/view') return jsonResponse({ code: 0, data: { aid: 170001, bvid: 'BV1xx411c7mD' } })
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
              replies: [{
                rpid: 112,
                rpid_str: '112',
                member: { mid: '10', uname: '回复者', avatar: '' },
                content: { message: '回复' },
                like: 1,
                ctime: 1700000002,
              }],
            }],
          },
        })
      }
      throw new Error(`unexpected request ${call.path}`)
    })
    const result = await client.getComments('BV1xx411c7mD', { page: 1, sort: 'like' })
    const replyCall = calls.find(call => call.path === '/x/v2/reply')!
    expect(replyCall.params.get('type')).toBe('1')
    expect(replyCall.params.get('oid')).toBe('170001')
    expect(replyCall.params.get('sort')).toBe('1')
    expect(replyCall.params.get('pn')).toBe('1')
    expect(replyCall.params.get('ps')).toBe('20')
    expect(replyCall.params.get('nohot')).toBe('1')
    expect(result.aid).toBe('170001')
    expect(result.bvid).toBe('BV1xx411c7mD')
    expect(result.total).toBe(45)
    expect(result.totalAll).toBe(60)
    expect(result.hasMore).toBe(true)
    expect(result.comments).toEqual([{
      rpid: '111',
      author: { mid: '9', uname: '评论者', face: 'https://i1.hdslb.com/bfs/face/c.jpg' },
      message: '好视频',
      like: 5,
      ctime: 1700000001,
      replyCount: 2,
      root: '0',
      parent: '0',
      location: 'IP属地：北京',
      subReplies: [{ rpid: '112', author: { mid: '10', uname: '回复者', face: '' }, message: '回复', like: 1, ctime: 1700000002 }],
    }])
    await expect(client.getComments('170001', { sort: 'hot' as never })).rejects.toThrow('sort 仅支持')
  })

  it('reads a user profile with relation stats and a page of space videos', async () => {
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/nav') return navResponse(false)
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
      throw new Error(`unexpected request ${call.path}`)
    })
    const user = await client.getUser('12345')
    expect(user).toEqual({
      mid: '12345',
      name: 'UP主',
      sex: '保密',
      face: 'https://i0.hdslb.com/bfs/face/u.jpg',
      sign: '签名',
      level: 6,
      birthday: '01-01',
      official: { role: 0, title: '知名UP主', desc: '认证', type: 0 },
      vip: { status: 1, type: 2, label: '年度大会员' },
      following: 10,
      follower: 20,
      url: 'https://space.bilibili.com/12345',
    })
    const accCall = calls.find(call => call.path === '/x/space/wbi/acc/info')!
    expect(accCall.params.get('mid')).toBe('12345')
    expect(accCall.params.get('w_rid')).toBeTruthy()
    expect(calls.find(call => call.path === '/x/relation/stat')!.params.get('vmid')).toBe('12345')

    const videos = await client.getUserVideos('12345', { page: 1 })
    expect(videos).toEqual({
      mid: '12345',
      page: 1,
      pageSize: 30,
      total: 1,
      hasMore: false,
      items: [{
        bvid: 'BV1xx411c7mD',
        aid: '170001',
        title: '投稿标题',
        desc: '投稿简介',
        cover: 'https://i0.hdslb.com/bfs/archive/v.jpg',
        author: 'UP主',
        duration: 754,
        play: 100,
        danmaku: 5,
        comment: 3,
        favorites: 2,
        pubdate: 1700000000,
        url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      }],
    })
    await expect(client.getUser('abc')).rejects.toThrow('用户 mid 必须是数字 UID')
  })

  it('reads nav self info and treats code -101 as logged out', async () => {
    const loggedIn = makeClient(() => navResponse(true))
    const info = await loggedIn.client.nav()
    expect(info).toEqual({
      loggedIn: true,
      mid: '123456',
      uname: '测试账号',
      face: 'https://i0.hdslb.com/bfs/face/me.jpg',
      coins: 42.5,
      bcoinBalance: 3,
      level: 5,
      moral: 70,
      vipStatus: 1,
      vipType: 2,
      vipLabel: '年度大会员',
    })
    const loggedOut = makeClient(() => navResponse(false))
    expect((await loggedOut.client.nav()).loggedIn).toBe(false)
  })

  it('lists favorite folders and reads folder contents with session cookies', async () => {
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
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
    }, { cookies: { SESSDATA: 'sess', bili_jct: 'csrf', DedeUserID: '123' } })
    const folders = await client.getMyFavoriteFolders()
    expect(folders).toEqual({
      mid: '123',
      count: 2,
      folders: [
        { mediaId: '1001', fid: '100', mid: '123', title: '默认收藏夹', mediaCount: 5, attr: 0, isDefault: true, isPrivate: false },
        { mediaId: '1002', fid: '100', mid: '123', title: '学习', mediaCount: 1, attr: 22, isDefault: false, isPrivate: false },
      ],
    })
    expect(calls.find(call => call.path === '/x/v3/fav/folder/created/list-all')!.params.get('up_mid')).toBe('123')

    const contents = await client.getFavoriteContents('1001', 1)
    expect(contents).toEqual({
      mediaId: '1001',
      title: '默认收藏夹',
      page: 1,
      pageSize: 20,
      total: 5,
      hasMore: true,
      items: [{
        aid: '170001',
        bvid: 'BV1xx411c7mD',
        title: '收藏的视频',
        desc: '简介',
        cover: 'https://i0.hdslb.com/bfs/archive/f.jpg',
        author: 'UP',
        authorMid: '9',
        duration: 100,
        play: 10,
        danmaku: 2,
        favorites: 3,
        pubdate: 1700000000,
        favTime: 1700000100,
        available: true,
        url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      }],
    })
  })
})

describe('write endpoints', () => {
  const SESSION = { SESSDATA: 'sess', bili_jct: 'csrf-token', DedeUserID: '123' }

  function bodyOf(call: FetchCall): Record<string, string> {
    const parsed: Record<string, string> = {}
    for (const [key, value] of new URLSearchParams(call.body)) parsed[key] = value
    return parsed
  }

  it('likes and unlikes a video with like=1/2 and csrf', async () => {
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/archive/like') return jsonResponse({ code: 0, message: '0' })
      throw new Error(`unexpected request ${call.path}`)
    }, { cookies: SESSION })
    expect(await client.likeVideo('BV1xx411c7mD', true)).toEqual({ aid: '', bvid: 'BV1xx411c7mD', liked: true })
    expect(await client.likeVideo('170001', false)).toEqual({ aid: '170001', bvid: '', liked: false })
    const posts = calls.filter(call => call.path === '/x/web-interface/archive/like')
    expect(posts).toHaveLength(2)
    expect(posts[0]!.method).toBe('POST')
    expect(posts[0]!.headers['content-type']).toBe('application/x-www-form-urlencoded')
    expect(posts[0]!.headers.origin).toBe('https://www.bilibili.com')
    expect(posts[0]!.headers.cookie).toContain('bili_jct=csrf-token')
    expect(bodyOf(posts[0]!)).toEqual({ like: '1', csrf: 'csrf-token', bvid: 'BV1xx411c7mD' })
    expect(bodyOf(posts[1]!)).toEqual({ like: '2', csrf: 'csrf-token', aid: '170001' })
  })

  it('coins a video and validates count and error codes', async () => {
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/coin/add') return jsonResponse({ code: 0, data: { like: true } })
      throw new Error(`unexpected request ${call.path}`)
    }, { cookies: SESSION })
    expect(await client.coinVideo('170001', 2, true)).toEqual({ multiply: 2, selectLike: true, likeResult: true })
    expect(bodyOf(calls.find(call => call.path === '/x/web-interface/coin/add')!)).toEqual({
      multiply: '2', select_like: '1', csrf: 'csrf-token', aid: '170001',
    })
    await expect(client.coinVideo('170001', 3)).rejects.toThrow('投币数量 count 仅支持 1 或 2')

    const noCoin = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      return jsonResponse({ code: 34002, message: '不能给自己投币' })
    }, { cookies: SESSION })
    await expect(noCoin.client.coinVideo('170001', 1, false)).rejects.toThrow('不能给自己投币')
  })

  it('favorites into the default folder, explicit folder, and finds the folder on removal', async () => {
    const folders = {
      code: 0,
      data: {
        count: 2,
        list: [
          { id: 1001, fid: 100, mid: 123, attr: 0, title: '默认收藏夹', media_count: 5 },
          { id: 1002, fid: 100, mid: 123, attr: 22, title: '学习', media_count: 1 },
        ],
      },
    }
    let removeIds: Record<string, unknown[]> = { '1001': [], '1002': [{ id: 170001, bvid: 'BV1xx411c7mD' }] }
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/view') return jsonResponse({ code: 0, data: { aid: 170001, bvid: 'BV1xx411c7mD' } })
      if (call.path === '/x/v3/fav/folder/created/list-all') return jsonResponse(folders)
      if (call.path === '/x/v3/fav/resource/ids') return jsonResponse({ code: 0, data: removeIds[call.params.get('media_id') ?? ''] ?? [] })
      if (call.path === '/x/v3/fav/resource/deal') return jsonResponse({ code: 0, data: { prompt: false } })
      throw new Error(`unexpected request ${call.path}`)
    }, { cookies: SESSION })

    const added = await client.favoriteVideo('170001', true)
    expect(added).toEqual({ aid: '170001', bvid: '', mediaId: '1001', mediaTitle: '默认收藏夹', added: true, prompt: false })
    const dealCalls = () => calls.filter(call => call.path === '/x/v3/fav/resource/deal')
    expect(bodyOf(dealCalls()[0]!)).toEqual({
      rid: '170001', type: '2', add_media_ids: '1001', del_media_ids: '', csrf: 'csrf-token', platform: 'web',
    })

    const explicit = await client.favoriteVideo('BV1xx411c7mD', true, '1002')
    expect(explicit).toMatchObject({ aid: '170001', bvid: 'BV1xx411c7mD', mediaId: '1002', mediaTitle: '学习', added: true })
    expect(bodyOf(dealCalls()[1]!).add_media_ids).toBe('1002')

    const removed = await client.favoriteVideo('170001', false)
    expect(removed).toMatchObject({ mediaId: '1002', mediaTitle: '学习', added: false })
    expect(bodyOf(dealCalls()[2]!)).toEqual({
      rid: '170001', type: '2', add_media_ids: '', del_media_ids: '1002', csrf: 'csrf-token', platform: 'web',
    })
    const idCalls = calls.filter(call => call.path === '/x/v3/fav/resource/ids')
    expect(idCalls.map(call => call.params.get('media_id'))).toEqual(['1001', '1002'])

    removeIds = { '1001': [], '1002': [] }
    await expect(client.favoriteVideo('170001', false)).rejects.toThrow('不在当前账号的任何收藏夹中')
    await expect(client.favoriteVideo('170001', true, '9999')).rejects.toThrow('不在当前账号的收藏夹列表中')
  })

  it('follows and unfollows a user with act=1/2 and re_src=11', async () => {
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/relation/modify') return jsonResponse({ code: 0, message: '0' })
      throw new Error(`unexpected request ${call.path}`)
    }, { cookies: SESSION })
    expect(await client.followUser('456', true)).toEqual({ mid: '456', following: true })
    expect(await client.followUser('456', false)).toEqual({ mid: '456', following: false })
    const posts = calls.filter(call => call.path === '/x/relation/modify')
    expect(bodyOf(posts[0]!)).toEqual({ fid: '456', act: '1', re_src: '11', csrf: 'csrf-token' })
    expect(bodyOf(posts[1]!)).toEqual({ fid: '456', act: '2', re_src: '11', csrf: 'csrf-token' })
    await expect(client.followUser('abc')).rejects.toThrow('用户 mid 必须是数字 UID')
  })

  it('posts comments, replies with root/parent defaults, deletes, and likes comments', async () => {
    const { client, calls } = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      if (call.path === '/x/web-interface/view') return jsonResponse({ code: 0, data: { aid: 170001, bvid: 'BV1xx411c7mD' } })
      if (call.path === '/x/v2/reply/add') return jsonResponse({ code: 0, data: { rpid: 9999, rpid_str: '9999' } })
      if (call.path === '/x/v2/reply/del') return jsonResponse({ code: 0, message: '0' })
      if (call.path === '/x/v2/reply/action') return jsonResponse({ code: 0, message: '0' })
      throw new Error(`unexpected request ${call.path}`)
    }, { cookies: SESSION })

    expect(await client.commentVideo('170001', '  测试评论  ')).toEqual({ aid: '170001', bvid: '', rpid: '9999', root: '0', parent: '0' })
    const firstAdd = calls.find(call => call.path === '/x/v2/reply/add')!
    expect(bodyOf(firstAdd)).toEqual({ type: '1', oid: '170001', message: '测试评论', plat: '1', csrf: 'csrf-token' })

    const reply = await client.commentVideo('BV1xx411c7mD', '回复', '111', '112')
    expect(reply).toEqual({ aid: '170001', bvid: 'BV1xx411c7mD', rpid: '9999', root: '111', parent: '112' })
    const adds = calls.filter(call => call.path === '/x/v2/reply/add')
    expect(bodyOf(adds[1]!)).toMatchObject({ oid: '170001', root: '111', parent: '112', message: '回复' })

    await client.commentVideo('170001', '回复顶层', undefined, '111')
    const allAdds = calls.filter(call => call.path === '/x/v2/reply/add')
    expect(bodyOf(allAdds[2]!)).toMatchObject({ root: '111', parent: '111' })

    await expect(client.commentVideo('170001', '   ')).rejects.toThrow('评论内容 message 不能为空')
    await expect(client.commentVideo('170001', 'x'.repeat(1001))).rejects.toThrow('评论内容最多 1000 个字符')
    await expect(client.commentVideo('170001', 'ok', 'abc')).rejects.toThrow('根评论 root 必须是数字')

    expect(await client.deleteComment('170001', '9999')).toEqual({ aid: '170001', bvid: '', rpid: '9999' })
    const delCall = calls.find(call => call.path === '/x/v2/reply/del')!
    expect(bodyOf(delCall)).toEqual({ type: '1', oid: '170001', rpid: '9999', csrf: 'csrf-token' })

    expect(await client.likeComment('170001', '9999', true)).toEqual({ aid: '170001', bvid: '', rpid: '9999', liked: true })
    expect(await client.likeComment('170001', '9999', false)).toEqual({ aid: '170001', bvid: '', rpid: '9999', liked: false })
    const actions = calls.filter(call => call.path === '/x/v2/reply/action')
    expect(bodyOf(actions[0]!)).toEqual({ type: '1', oid: '170001', rpid: '9999', action: '1', csrf: 'csrf-token' })
    expect(bodyOf(actions[1]!)).toEqual({ type: '1', oid: '170001', rpid: '9999', action: '0', csrf: 'csrf-token' })
  })

  it('reports missing CSRF cookies and code -111 explicitly', async () => {
    const missing = makeClient(() => { throw new Error('unexpected network call') }, { cookies: { SESSDATA: 'sess' } })
    await expect(missing.client.likeVideo('170001', true)).rejects.toThrow(BilibiliCsrfError)
    await expect(missing.client.likeVideo('170001', true)).rejects.toThrow('缺少 bili_jct')
    expect(missing.calls).toHaveLength(0)

    const rejected = makeClient((call) => {
      if (call.path === '/x/frontend/finger/spi') return fingerprintResponse()
      return jsonResponse({ code: -111, message: 'csrf 校验失败' })
    }, { cookies: SESSION })
    await expect(rejected.client.likeVideo('170001', true)).rejects.toThrow('CSRF 校验失败')
  })
})

describe('transport behavior', () => {
  it('throttles consecutive requests by requestDelayMs', async () => {
    let now = 1_000_000
    const sleeps: number[] = []
    const client = new BilibiliClient({
      requestDelayMs: 1000,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms)
        now += ms
      },
      fetch: (async () => navResponse(true)) as typeof fetch,
    })
    await client.nav()
    now += 250
    await client.nav()
    expect(sleeps).toEqual([750])
  })

  it('maps network and envelope auth failures', async () => {
    const offline = new BilibiliClient({
      requestDelayMs: 0,
      fetch: (async () => { throw new Error('socket hang up') }) as typeof fetch,
    })
    await expect(offline.nav()).rejects.toThrow('哔哩哔哩请求失败')
    await expect(offline.nav()).rejects.toBeInstanceOf(BilibiliApiError)

    const expired = makeClient(() => jsonResponse({ code: -101, message: '账号未登录' }), { cookies: { SESSDATA: 'sess' } })
    await expect(expired.client.getComments('170001')).rejects.toThrow(BilibiliSessionExpiredError)
    const risk = makeClient(() => jsonResponse({ code: -412, message: '请求被拦截' }))
    await expect(risk.client.getComments('170001')).rejects.toThrow(BilibiliRiskError)
    vi.restoreAllMocks()
  })
})
