/** Protocol: signing, request headers, response parsing, and error mapping. */
import { describe, expect, it, vi } from 'vitest'
import {
  DouyinApiError,
  DouyinClient,
  DouyinVerifyError,
  normalizeAweme,
  parseCommentsResponse,
  parseSearchResponse,
  parseSelfResponse,
} from '../src/protocol.ts'

const SAMPLE_AWEME = {
  aweme_id: '7693908395836919049',
  desc: '宠物排名从夯到拉！',
  create_time: 1791377654,
  author: { uid: 'author-1', sec_uid: 'sec-author-1', nickname: '笑嘻了', avatar_thumb: { url_list: ['https://img/avatar.jpg'] } },
  video: {
    duration: 45000,
    cover: { url_list: ['https://img/cover.jpg'] },
    play_addr: { url_list: ['https://video/play.mp4'] },
  },
  statistics: { digg_count: 67657, comment_count: 6179, collect_count: 1200, share_count: 300, play_count: 900000 },
  share_info: { share_url: 'https://www.iesdouyin.com/share/video/7693908395836919049/' },
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
}

describe('response parsing', () => {
  it('normalizes one aweme into a compact video row', () => {
    const video = normalizeAweme(SAMPLE_AWEME)
    expect(video).toEqual({
      id: '7693908395836919049',
      desc: '宠物排名从夯到拉！',
      createTime: 1791377654,
      durationMs: 45000,
      author: { uid: 'author-1', secUid: 'sec-author-1', nickname: '笑嘻了', avatar: 'https://img/avatar.jpg' },
      stats: { diggCount: 67657, commentCount: 6179, collectCount: 1200, shareCount: 300, playCount: 900000 },
      cover: 'https://img/cover.jpg',
      videoUrl: 'https://video/play.mp4',
      shareUrl: 'https://www.iesdouyin.com/share/video/7693908395836919049/',
    })
    expect(normalizeAweme({})).toBeUndefined()
    expect(normalizeAweme({ aweme_id: '' })).toBeUndefined()
  })

  it('parses search rows from data[].aweme_info, data[].aweme_list, and top-level aweme_list, deduping ids', () => {
    const result = parseSearchResponse({
      status_code: 0,
      cursor: 16,
      has_more: 1,
      data: [
        { type: 1, aweme_info: SAMPLE_AWEME },
        { type: 1, aweme_info: { ...SAMPLE_AWEME } },
        { type: 2, aweme_list: [{ ...SAMPLE_AWEME, aweme_id: 'second' }] },
      ],
    })
    expect(result.items.map(item => item.id)).toEqual(['7693908395836919049', 'second'])
    expect(result.cursor).toBe(16)
    expect(result.hasMore).toBe(true)

    const stringCursor = parseSearchResponse({
      status_code: 0,
      cursor: '20',
      has_more: '1',
      data: [{ type: 1, aweme_info: SAMPLE_AWEME }],
    })
    expect(stringCursor.items.map(item => item.id)).toEqual(['7693908395836919049'])
    expect(stringCursor.cursor).toBe(20)
    expect(stringCursor.hasMore).toBe(true)

    const fallback = parseSearchResponse({ aweme_list: [SAMPLE_AWEME], has_more: false })
    expect(fallback.items).toHaveLength(1)
    expect(fallback.hasMore).toBe(false)
  })

  it('parses comments and self profile envelopes', () => {
    const comments = parseCommentsResponse({
      status_code: 0,
      cursor: 20,
      has_more: 1,
      total: 6179,
      comments: [
        {
          cid: 'c-1',
          text: '狗狗太可爱了',
          create_time: 1792129241,
          digg_count: 190,
          reply_comment_total: 2,
          ip_label: '甘肃',
          user: { uid: 'u-1', sec_uid: 'sec-u-1', nickname: '车窗上的卡片', avatar_thumb: { url_list: ['https://img/u1.jpg'] } },
        },
        { cid: '', text: 'skipped' },
      ],
    })
    expect(comments).toEqual({
      cursor: 20,
      hasMore: true,
      total: 6179,
      comments: [
        {
          id: 'c-1',
          text: '狗狗太可爱了',
          createTime: 1792129241,
          diggCount: 190,
          replyCount: 2,
          ipLabel: '甘肃',
          author: { uid: 'u-1', secUid: 'sec-u-1', nickname: '车窗上的卡片', avatar: 'https://img/u1.jpg' },
        },
      ],
    })

    expect(parseSelfResponse({ status_code: 0, user: { uid: '1946573477250506', nickname: 'sparkelf', unique_id: '92640720619', sec_uid: 'MS4w' } })).toEqual({
      loggedIn: true,
      uid: '1946573477250506',
      nickname: 'sparkelf',
      uniqueId: '92640720619',
      secUid: 'MS4w',
    })
    expect(parseSelfResponse({ status_code: 0 }).loggedIn).toBe(false)
  })
})

describe('web requests', () => {
  it('requests general search with web params, headers, and cookies without a_bogus, and parses rows', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = []
    const fetchMock: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> })
      return jsonResponse({ status_code: 0, cursor: '10', has_more: 1, data: [{ type: 1, aweme_info: SAMPLE_AWEME }] })
    }
    const client = new DouyinClient({
      cookies: { ttwid: 'ttwid-seed', sessionid: 'sid-seed', UIFID: 'uifid-seed', s_v_web_id: 'verify_seed' },
      webId: 'webid-seed',
      msToken: 'mstoken-seed',
      requestDelayMs: 0,
      fetch: fetchMock,
    })
    const result = await client.searchVideos('宠物', { count: 12, offset: 0, sort: 'latest', publishTime: 'week' })
    expect(result.items.map(item => item.id)).toEqual(['7693908395836919049'])
    expect(result.cursor).toBe(10)
    expect(result.hasMore).toBe(true)

    expect(calls).toHaveLength(1)
    const url = new URL(calls[0]!.url)
    expect(url.pathname).toBe('/aweme/v1/web/general/search/single/')
    const params = url.searchParams
    expect(params.get('keyword')).toBe('宠物')
    expect(params.get('search_channel')).toBe('aweme_general')
    expect(params.get('search_source')).toBe('tab_search')
    expect(params.get('query_correct_type')).toBe('1')
    expect(params.get('type')).toBe('video')
    expect(params.get('list_type')).toBe('multi')
    expect(params.get('need_filter_settings')).toBe('1')
    expect(params.get('enable_history')).toBe('1')
    expect(params.get('from_group_id')).toBe('')
    expect(params.get('disable_rs')).toBe('0')
    expect(params.get('offset')).toBe('0')
    expect(params.get('count')).toBe('12')
    expect(params.get('sort_type')).toBe('2')
    expect(params.get('publish_time')).toBe('7')
    expect(params.get('is_filter_search')).toBe('1')
    expect(params.get('webid')).toBe('webid-seed')
    expect(params.get('uifid')).toBe('uifid-seed')
    expect(params.get('msToken')).toBe('mstoken-seed')
    expect(params.get('verifyFp')).toBe('verify_seed')
    expect(params.get('fp')).toBe('verify_seed')
    expect(params.get('a_bogus')).toBeNull()
    expect(params.get('pc_client_type')).toBe('1')

    const headers = calls[0]!.headers
    expect(headers.cookie).toContain('ttwid=ttwid-seed')
    expect(headers.cookie).toContain('sessionid=sid-seed')
    expect(headers.uifid).toBe('uifid-seed')
    expect(headers['user-agent']).toContain('Chrome/158')
    expect(headers.referer).toBe('https://www.douyin.com/')
  })

  it('clamps general search count to 20 and omits filter params by default', async () => {
    const calls: string[] = []
    const client = new DouyinClient({
      cookies: { ttwid: 'ttwid-seed' },
      msToken: 'mstoken-seed',
      requestDelayMs: 0,
      fetch: async (input) => {
        calls.push(String(input))
        return jsonResponse({ status_code: 0, cursor: 10, has_more: 0, data: [] })
      },
    })
    await client.searchVideos('宠物', { count: 50 })
    const params = new URL(calls[0]!).searchParams
    expect(params.get('count')).toBe('20')
    expect(params.get('is_filter_search')).toBe('0')
    expect(params.get('sort_type')).toBeNull()
    expect(params.get('publish_time')).toBeNull()
    expect(params.get('a_bogus')).toBeNull()
  })

  it('reads comments and self profile through their endpoints', async () => {
    const paths: string[] = []
    const fetchMock: typeof fetch = async (input) => {
      const path = new URL(String(input)).pathname
      paths.push(path)
      if (path.endsWith('/comment/list/')) {
        return jsonResponse({ status_code: 0, cursor: 20, has_more: 0, total: 1, comments: [{ cid: 'c-1', text: 'hi', user: { uid: 'u1', nickname: 'n' } }] })
      }
      return jsonResponse({ status_code: 0, user: { uid: 'me-1', nickname: '我', unique_id: 'dyid', sec_uid: 'sec' } })
    }
    const client = new DouyinClient({ cookies: { sessionid: 'sid' }, msToken: 'ms', requestDelayMs: 0, fetch: fetchMock })
    const comments = await client.getComments('7693908395836919049', { cursor: 0, count: 20 })
    expect(comments.comments).toHaveLength(1)
    expect(comments.total).toBe(1)
    const info = await client.selfInfo()
    expect(info).toMatchObject({ loggedIn: true, uid: 'me-1', nickname: '我' })
    expect(paths).toEqual(['/aweme/v1/web/comment/list/', '/aweme/v1/web/user/profile/self/'])
  })

  it('throttles consecutive requests using the injected clock and sleep', async () => {
    let now = 1000
    const sleeps: number[] = []
    const client = new DouyinClient({
      cookies: { ttwid: 't' },
      msToken: 'ms',
      requestDelayMs: 1500,
      now: () => now,
      sleep: async (ms) => { sleeps.push(ms); now += ms },
      fetch: async () => jsonResponse({ status_code: 0, user: { uid: 'u1' } }),
    })
    await client.selfInfo()
    now += 400
    await client.selfInfo()
    expect(sleeps).toEqual([1100])
  })

  it('maps verify_check, Argus blocks, empty bodies, and rate limits onto explicit errors', async () => {
    const base = { cookies: { ttwid: 't' }, msToken: 'ms', requestDelayMs: 0 }
    const verify = new DouyinClient({
      ...base,
      fetch: async () => jsonResponse({ status_code: 0, aweme_list: null, data: [], search_nil_info: { search_nil_type: 'verify_check' } }),
    })
    await expect(verify.searchVideos('宠物')).rejects.toThrow(DouyinVerifyError)
    await expect(verify.searchVideos('宠物')).rejects.toThrow('verify_check')

    const argus = new DouyinClient({
      ...base,
      fetch: async () => new Response('Blocked by ArgusSecurityPlugin Signature Not Found', { status: 403 }),
    })
    await expect(argus.getVideo('7693908395836919049')).rejects.toThrow(DouyinVerifyError)

    const empty = new DouyinClient({ ...base, fetch: async () => new Response('', { status: 200 }) })
    await expect(empty.getVideo('7693908395836919049')).rejects.toThrow(DouyinApiError)

    const limited = new DouyinClient({ ...base, fetch: async () => new Response('rate limited', { status: 429 }) })
    await expect(limited.searchVideos('宠物')).rejects.toThrow('HTTP 429')

    const login = new DouyinClient({ ...base, fetch: async () => jsonResponse({ status_code: 8, status_msg: '请先登录' }) })
    await expect(login.selfInfo()).rejects.toThrow('登录态无效或已过期')

    const network = new DouyinClient({ ...base, fetch: vi.fn().mockRejectedValue(new Error('boom')) })
    await expect(network.selfInfo()).rejects.toThrow('网络错误或超时')
  })

  it('rejects empty keywords before sending any request', async () => {
    const fetchMock = vi.fn()
    const client = new DouyinClient({ cookies: { ttwid: 't' }, msToken: 'ms', requestDelayMs: 0, fetch: fetchMock as unknown as typeof fetch })
    await expect(client.searchVideos('  ')).rejects.toThrow('keyword 不能为空')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
