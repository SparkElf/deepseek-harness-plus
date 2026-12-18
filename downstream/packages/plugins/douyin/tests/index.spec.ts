/** Plugin wiring: tool disclosure, cookie import routes, session persistence, data tools, disabled state. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as Douyin from '../src/index.ts'
import { DouyinVerifyError } from '../src/protocol.ts'
import { DouyinSessionStore, type DouyinSession } from '../src/session.ts'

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
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
}

const cleanup: Array<() => void | Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const SESSION: DouyinSession = {
  cookies: { ttwid: 'ttwid-seed', sessionid: 'session-seed', UIFID: 'uifid-seed', s_v_web_id: 'verify_seed' },
  userId: 'me-1',
  nickname: '我',
  savedAt: '2026-12-18T00:00:00.000Z',
}

const AWEME = {
  aweme_id: '7693908395836919049',
  desc: '宠物排名从夯到拉！',
  create_time: 1791377654,
  author: { uid: 'author-1', sec_uid: 'sec-1', nickname: '笑嘻了' },
  video: { duration: 45000, cover: { url_list: ['https://img/cover.jpg'] }, play_addr: { url_list: ['https://video/play.mp4'] } },
  statistics: { digg_count: 67657, comment_count: 6179, collect_count: 1200, share_count: 300, play_count: 900000 },
  share_info: { share_url: 'https://www.iesdouyin.com/share/video/7693908395836919049/' },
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
  session?: DouyinSession
  handler: (call: FetchCall) => Response | Promise<Response>
  config?: Record<string, unknown>
}) {
  const dir = await mkdtemp(join(tmpdir(), 'douyin-index-'))
  cleanup.push(() => rm(dir, { recursive: true, force: true }))
  const sessionPath = join(dir, 'session.json')
  if (options.session !== undefined) {
    await new DouyinSessionStore({ path: () => sessionPath }).save(options.session)
  }
  const calls: FetchCall[] = []
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[key.toLowerCase()] = String(value)
    const call: FetchCall = { url: String(input), path: new URL(String(input)).pathname, method: init?.method ?? 'GET', headers }
    calls.push(call)
    return await options.handler(call)
  })
  const ctx = new Context()
  await ctx.plugin(WebServerStub)
  await ctx.plugin(ToolsStub)
  await ctx.plugin(SkillsStub)
  await ctx.plugin(Douyin, { enabled: true, sessionPath, requestDelayMs: 0, requestTimeoutMs: 5000, ...options.config })
  cleanup.push(async () => {
    fetchMock.mockRestore()
    await ctx.fiber.dispose()
  })
  const web = ctx.get('webServer') as unknown as WebServerStub
  const tools = ctx.get('tools') as unknown as ToolsStub
  const skills = ctx.get('skills') as unknown as SkillsStub
  const route = web.routes.find(candidate => candidate.path === '/api/douyin')
  if (route === undefined) throw new Error('route not registered')
  const call = (method: string, url: string, body?: unknown) => callRoute(route.handler, method, url, body)
  const tool = (name: string) => {
    const definition = tools.tools.get(name)
    if (definition === undefined) throw new Error(`tool not registered: ${name}`)
    return definition
  }
  return { ctx, calls, tools, skills, call, tool, sessionPath, dir }
}

/** Write a fallback helper that optionally logs each invocation. */
async function writeFallbackHelper(logPath?: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'douyin-helper-'))
  cleanup.push(() => rm(dir, { recursive: true, force: true }))
  const helper = join(dir, 'helper.mjs')
  const lines: string[] = []
  if (logPath !== undefined) lines.push("import { appendFileSync } from 'node:fs'")
  lines.push(
    "let raw = ''",
    "process.stdin.setEncoding('utf8')",
    "process.stdin.on('data', c => { raw += c })",
    "process.stdin.on('end', () => {",
  )
  if (logPath !== undefined) lines.push(`  appendFileSync(${JSON.stringify(logPath)}, 'x\\n')`)
  lines.push(
    '  const req = JSON.parse(raw)',
    "  process.stdout.write(JSON.stringify({ status_code: 0, cursor: 16, has_more: 1, data: [{ aweme_info: " + JSON.stringify(AWEME) + " }] }))",
    '})',
  )
  await writeFile(helper, lines.join('\n'))
  return helper
}

async function countLogLines(path: string): Promise<number> {
  try {
    return (await readFile(path, 'utf8')).split('\n').filter(line => line !== '').length
  } catch {
    return 0
  }
}

describe('registration', () => {
  it('registers all dy tools with the hidden douyin group and the skill carrier', async () => {
    const h = await boot({ handler: () => jsonResponse({ status_code: 0 }) })
    expect([...h.tools.tools.keys()].sort()).toEqual(['dy_get_comments', 'dy_get_video', 'dy_login_status', 'dy_search_videos'])
    for (const definition of h.tools.tools.values()) {
      expect(definition.group).toBe('douyin')
      expect(definition.disclosure).toEqual({ default: 'hidden', unlockBy: ['skill:douyin'] })
    }
    expect(h.skills.providers).toHaveLength(1)
    const provider = h.skills.providers[0]!() as { list: () => Promise<Array<{ name: string; metadata?: { sections?: unknown } }>> }
    const [candidate] = await provider.list()
    expect(candidate?.name).toBe('douyin')
    expect(candidate?.metadata?.sections).toEqual([{ ref: 'references/tools.md', tools: ['douyin'] }])
  })

  it('starts without a session: status route and status tool report the empty state', async () => {
    const h = await boot({ handler: () => { throw new Error('unexpected network call') } })
    const status = await h.call('GET', '/api/douyin/status')
    expect(status.status).toBe(200)
    expect(status.json).toMatchObject({ enabled: true, hasSession: false, loggedIn: false, userId: '', sessionPath: h.sessionPath })
    const result = await h.tool('dy_login_status').execute({} as never) as Record<string, unknown>
    expect(result).toMatchObject({ enabled: true, hasSession: false, loggedIn: false, verified: false })
    await expect(h.tool('dy_search_videos').execute({ keyword: '宠物' } as never)).rejects.toThrow('尚未导入登录 Cookie')
  })
})

describe('cookie import and status', () => {
  it('imports operator cookies, saves with 0600, verifies the identity, and clears on logout', async () => {
    const h = await boot({
      handler: (call) => {
        if (call.path === '/aweme/v1/web/user/profile/self/') {
          return jsonResponse({ status_code: 0, user: { uid: 'me-1', nickname: '我', unique_id: 'dy-1', sec_uid: 'sec' } })
        }
        return jsonResponse({ status_code: 0 })
      },
    })
    const imported = await h.call('POST', '/api/douyin/login/import', { cookies: 'ttwid=t1; sessionid=s1; UIFID=u1; s_v_web_id=v1' })
    expect(imported.status).toBe(200)
    expect(imported.json).toMatchObject({ hasSession: true, loggedIn: true, verified: true, userId: 'me-1', nickname: '我' })

    const fileInfo = await stat(h.sessionPath)
    expect(fileInfo.mode & 0o777).toBe(0o600)
    const saved = JSON.parse(await readFile(h.sessionPath, 'utf8')) as { cookies: Record<string, string>; userId: string; nickname: string }
    expect(saved.cookies.sessionid).toBe('s1')
    expect(saved.userId).toBe('me-1')
    expect(saved.nickname).toBe('我')

    const profileCall = h.calls.find(call => call.path.endsWith('/user/profile/self/'))!
    expect(profileCall.headers.cookie).toContain('sessionid=s1')
    expect(new URL(profileCall.url).searchParams.get('a_bogus')).toBeTruthy()

    const live = await h.tool('dy_login_status').execute({} as never) as Record<string, unknown>
    expect(live).toMatchObject({ hasSession: true, loggedIn: true, verified: true, userId: 'me-1' })

    const loggedOut = await h.call('POST', '/api/douyin/logout', {})
    expect(loggedOut.status).toBe(200)
    expect(loggedOut.json).toMatchObject({ hasSession: false, loggedIn: false, userId: '' })
    await expect(stat(h.sessionPath)).rejects.toThrow()
  })

  it('rejects cookie input without ttwid or sessionid, and blocks import while disabled', async () => {
    const h = await boot({ handler: () => { throw new Error('unexpected network call') } })
    const bad = await h.call('POST', '/api/douyin/login/import', { cookies: 'foo=bar' })
    expect(bad.status).toBe(400)
    expect(String(bad.json.error)).toContain('ttwid 或 sessionid')

    await h.call('POST', '/api/douyin/config', { enabled: false })
    const disabled = await h.call('POST', '/api/douyin/login/import', { cookies: 'ttwid=t1; sessionid=s1' })
    expect(disabled.status).toBe(400)
    expect(String(disabled.json.error)).toContain('已停用')
    await expect(h.tool('dy_search_videos').execute({ keyword: '宠物' } as never)).rejects.toThrow('已停用')
  })

  it('reports a live verification failure without clearing the session', async () => {
    const h = await boot({
      session: SESSION,
      handler: () => jsonResponse({ status_code: 0, aweme_list: null, data: [], search_nil_info: { search_nil_type: 'verify_check' } }),
    })
    const result = await h.tool('dy_login_status').execute({} as never) as Record<string, unknown>
    expect(result).toMatchObject({ hasSession: true, verified: false })
    expect(String(result.message)).toContain('verify_check')
  })
})

describe('data tools', () => {
  it('searches videos with the imported session and returns compact rows', async () => {
    const h = await boot({
      session: SESSION,
      handler: (call) => {
        if (call.path === '/aweme/v1/web/general/search/single/') {
          return jsonResponse({ status_code: 0, cursor: '10', has_more: 1, data: [{ type: 1, aweme_info: AWEME }] })
        }
        return jsonResponse({ status_code: 0 })
      },
    })
    const result = await h.tool('dy_search_videos').execute({ keyword: '宠物', count: 12, offset: 0, sort: 'most_liked', publish_time: 'week' } as never) as {
      keyword: string
      offset: number
      cursor: number
      hasMore: boolean
      items: Array<{ id: string; desc: string; author: { nickname: string }; stats: { diggCount: number }; cover: string; videoUrl: string }>
    }
    expect(result.keyword).toBe('宠物')
    expect(result.hasMore).toBe(true)
    expect(result.cursor).toBe(10)
    expect(result.items).toEqual([
      expect.objectContaining({
        id: '7693908395836919049',
        desc: '宠物排名从夯到拉！',
        author: expect.objectContaining({ nickname: '笑嘻了' }),
        stats: expect.objectContaining({ diggCount: 67657 }),
        cover: 'https://img/cover.jpg',
        videoUrl: 'https://video/play.mp4',
      }),
    ])
    const searchCall = h.calls.find(call => call.path.endsWith('/general/search/single/'))!
    const searchUrl = new URL(searchCall.url)
    expect(searchUrl.pathname).toBe('/aweme/v1/web/general/search/single/')
    const params = searchUrl.searchParams
    expect(params.get('keyword')).toBe('宠物')
    expect(params.get('search_channel')).toBe('aweme_general')
    expect(params.get('search_source')).toBe('tab_search')
    expect(params.get('type')).toBe('video')
    expect(params.get('list_type')).toBe('multi')
    expect(params.get('count')).toBe('12')
    expect(params.get('sort_type')).toBe('1')
    expect(params.get('publish_time')).toBe('7')
    expect(params.get('a_bogus')).toBeNull()
    expect(searchCall.headers.cookie).toContain('ttwid=ttwid-seed')
  })

  it('surfaces verify_check from search as an explicit error', async () => {
    const h = await boot({
      session: SESSION,
      handler: () => jsonResponse({ status_code: 0, aweme_list: null, data: [], search_nil_info: { search_nil_type: 'verify_check' } }),
    })
    await expect(h.tool('dy_search_videos').execute({ keyword: '宠物' } as never)).rejects.toThrow(DouyinVerifyError)
    await expect(h.tool('dy_search_videos').execute({ keyword: '宠物' } as never)).rejects.toThrow('verify_check')
    expect(h.calls.filter(call => call.path.endsWith('/general/search/single/'))).toHaveLength(2)
    expect(() => h.tool('dy_search_videos').parameters).not.toThrow()
    await expect(h.tool('dy_search_videos').execute({ keyword: '', sort: 'general' } as never)).rejects.toThrow('keyword 不能为空')
  })

  it('falls back to the configured browser-assisted search command after verify_check', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'douyin-helper-'))
    cleanup.push(() => rm(dir, { recursive: true, force: true }))
    const helper = join(dir, 'helper.mjs')
    const { writeFile } = await import('node:fs/promises')
    await writeFile(helper, [
      "let raw = ''",
      "process.stdin.setEncoding('utf8')",
      "process.stdin.on('data', c => { raw += c })",
      "process.stdin.on('end', () => {",
      "  const req = JSON.parse(raw)",
      "  if (req.keyword !== '宠物' || req.count !== 12) { process.exit(2) }",
      "  process.stdout.write(JSON.stringify({ status_code: 0, cursor: 16, has_more: 1, data: [{ aweme_info: " + JSON.stringify(AWEME) + " }] }))",
      '})',
    ].join('\n'))
    const h = await boot({
      session: SESSION,
      config: { searchCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(helper)}` },
      handler: () => jsonResponse({ status_code: 0, aweme_list: null, data: [], search_nil_info: { search_nil_type: 'verify_check' } }),
    })
    const result = await h.tool('dy_search_videos').execute({ keyword: '宠物', count: 12 } as never) as {
      source: string
      items: Array<{ id: string; desc: string }>
      hasMore: boolean
    }
    expect(result.source).toBe('browser-fallback')
    expect(result.hasMore).toBe(true)
    expect(result.items[0]).toMatchObject({ id: '7693908395836919049', desc: '宠物排名从夯到拉！' })
  })

  it('uses the fallback without a cookie session when a search command is configured, and reports helper failures', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'douyin-helper-'))
    cleanup.push(() => rm(dir, { recursive: true, force: true }))
    const helper = join(dir, 'helper.mjs')
    const { writeFile } = await import('node:fs/promises')
    await writeFile(helper, "process.stdin.resume(); process.stdin.on('end', () => process.stdout.write(JSON.stringify({ status_code: 0, cursor: 16, has_more: 0, data: [{ aweme_info: " + JSON.stringify(AWEME) + " }] })))")
    const h = await boot({
      config: { searchCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(helper)}` },
      handler: () => { throw new Error('unexpected network call') },
    })
    const result = await h.tool('dy_search_videos').execute({ keyword: '宠物' } as never) as { source: string; items: unknown[] }
    expect(result.source).toBe('browser-fallback')
    expect(result.items).toHaveLength(1)
    expect(h.calls).toHaveLength(0)

    const bad = await boot({
      session: SESSION,
      config: { searchCommand: `${JSON.stringify(process.execPath)} -e "process.exit(3)"` },
      handler: () => jsonResponse({ status_code: 0, aweme_list: null, data: [], search_nil_info: { search_nil_type: 'verify_check' } }),
    })
    await expect(bad.tool('dy_search_videos').execute({ keyword: '宠物' } as never)).rejects.toThrow('浏览器辅助搜索命令失败')
  })

  it('stores searchCommand through the config route', async () => {
    const h = await boot({ handler: () => jsonResponse({ status_code: 0 }) })
    const saved = await h.call('POST', '/api/douyin/config', { searchCommand: '  node helper.mjs  ' })
    expect(saved.status).toBe(200)
    const rejected = await h.call('POST', '/api/douyin/config', { searchCommand: 42 })
    expect(rejected.status).toBe(400)
    expect(String(rejected.json.error)).toContain('searchCommand 必须是字符串')
  })

  it('reads comments and video detail through their signed endpoints', async () => {
    const h = await boot({
      session: SESSION,
      handler: (call) => {
        if (call.path.endsWith('/comment/list/')) {
          return jsonResponse({
            status_code: 0,
            cursor: 20,
            has_more: 0,
            total: 1,
            comments: [{ cid: 'c-1', text: '太可爱了', digg_count: 10, reply_comment_total: 1, ip_label: '北京', create_time: 1792129241, user: { uid: 'u1', sec_uid: 's1', nickname: '用户' } }],
          })
        }
        if (call.path.endsWith('/aweme/detail/')) {
          return jsonResponse({ status_code: 0, aweme_detail: AWEME })
        }
        return jsonResponse({ status_code: 0 })
      },
    })
    const comments = await h.tool('dy_get_comments').execute({ aweme_id: '7693908395836919049', cursor: 0, count: 20 } as never) as {
      awemeId: string
      total: number
      hasMore: boolean
      comments: Array<{ id: string; text: string }>
    }
    expect(comments.awemeId).toBe('7693908395836919049')
    expect(comments.comments[0]).toMatchObject({ id: 'c-1', text: '太可爱了' })
    expect(comments.total).toBe(1)

    const detail = await h.tool('dy_get_video').execute({ aweme_id: '7693908395836919049' } as never) as { video: { id: string; desc: string } }
    expect(detail.video).toMatchObject({ id: '7693908395836919049', desc: '宠物排名从夯到拉！' })

    const commentCall = h.calls.find(call => call.path.endsWith('/comment/list/'))!
    expect(new URL(commentCall.url).searchParams.get('aweme_id')).toBe('7693908395836919049')
    expect(new URL(commentCall.url).searchParams.get('a_bogus')).toBeTruthy()
  })
})

describe('verify_check skip window', () => {
  const VERIFY_CHECK = { status_code: 0, aweme_list: null, data: [], search_nil_info: { search_nil_type: 'verify_check' } }
  const SEARCH_OK = { status_code: 0, cursor: 16, has_more: 1, data: [{ aweme_info: AWEME }] }

  function searchCalls(h: Awaited<ReturnType<typeof boot>>): number {
    return h.calls.filter(call => call.path.endsWith('/general/search/single/')).length
  }

  it('skips the direct protocol attempt after verify_check until the TTL expires, and direct success resets the marker', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-18T00:00:00.000Z'))
    const logDir = await mkdtemp(join(tmpdir(), 'douyin-helper-log-'))
    cleanup.push(() => rm(logDir, { recursive: true, force: true }))
    const log = join(logDir, 'calls.log')
    const helper = await writeFallbackHelper(log)
    let searchResponse: unknown = VERIFY_CHECK
    const h = await boot({
      session: SESSION,
      config: { searchCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(helper)}` },
      handler: (call) => call.path.endsWith('/general/search/single/') ? jsonResponse(searchResponse) : jsonResponse({ status_code: 0 }),
    })
    const search = async () => await h.tool('dy_search_videos').execute({ keyword: '宠物' } as never) as { source: string; items: unknown[] }

    const first = await search()
    expect(first.source).toBe('browser-fallback')
    expect(first.items).toHaveLength(1)
    expect(searchCalls(h)).toBe(1)
    expect(await countLogLines(log)).toBe(1)

    vi.setSystemTime(new Date('2026-12-18T00:09:00.000Z'))
    const second = await search()
    expect(second.source).toBe('browser-fallback')
    expect(searchCalls(h)).toBe(1)
    expect(await countLogLines(log)).toBe(2)

    searchResponse = SEARCH_OK
    vi.setSystemTime(new Date('2026-12-18T00:10:00.000Z'))
    const third = await search()
    expect(third.source).toBe('protocol')
    expect(searchCalls(h)).toBe(2)
    expect(await countLogLines(log)).toBe(2)

    const fourth = await search()
    expect(fourth.source).toBe('protocol')
    expect(searchCalls(h)).toBe(3)
  })

  it('resets the skip marker when searchCommand changes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-18T01:00:00.000Z'))
    const helperA = await writeFallbackHelper()
    const helperB = await writeFallbackHelper()
    const h = await boot({
      session: SESSION,
      config: { searchCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(helperA)}` },
      handler: (call) => call.path.endsWith('/general/search/single/') ? jsonResponse(VERIFY_CHECK) : jsonResponse({ status_code: 0 }),
    })
    const search = async () => await h.tool('dy_search_videos').execute({ keyword: '宠物' } as never) as { source: string }

    expect((await search()).source).toBe('browser-fallback')
    expect((await search()).source).toBe('browser-fallback')
    expect(searchCalls(h)).toBe(1)

    const saved = await h.call('POST', '/api/douyin/config', { searchCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(helperB)}` })
    expect(saved.status).toBe(200)
    expect((await search()).source).toBe('browser-fallback')
    expect(searchCalls(h)).toBe(2)
  })

  it('resets the skip marker when the session is cleared or re-imported', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-18T02:00:00.000Z'))
    const helper = await writeFallbackHelper()
    const h = await boot({
      session: SESSION,
      config: { searchCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(helper)}` },
      handler: (call) => {
        if (call.path.endsWith('/general/search/single/')) return jsonResponse(VERIFY_CHECK)
        if (call.path.endsWith('/user/profile/self/')) return jsonResponse({ status_code: 0, user: { uid: 'me-1', nickname: '我', unique_id: 'dy-1', sec_uid: 'sec' } })
        return jsonResponse({ status_code: 0 })
      },
    })
    const search = async () => await h.tool('dy_search_videos').execute({ keyword: '宠物' } as never) as { source: string }

    expect((await search()).source).toBe('browser-fallback')
    expect((await search()).source).toBe('browser-fallback')
    expect(searchCalls(h)).toBe(1)

    expect((await h.call('POST', '/api/douyin/logout', {})).status).toBe(200)
    expect((await h.call('POST', '/api/douyin/login/import', { cookies: 'ttwid=t2; sessionid=s2' })).status).toBe(200)
    expect((await search()).source).toBe('browser-fallback')
    expect(searchCalls(h)).toBe(2)

    expect((await search()).source).toBe('browser-fallback')
    expect(searchCalls(h)).toBe(2)
    expect((await h.call('POST', '/api/douyin/login/import', { cookies: 'ttwid=t3; sessionid=s3' })).status).toBe(200)
    expect((await search()).source).toBe('browser-fallback')
    expect(searchCalls(h)).toBe(3)
  })
})
