/**
 * Douyin connector plugin: durable web cookie-jar session, signed Douyin web
 * API client, hidden model tools for video search/comments/detail, and the
 * connect-page routes consumed by the browser section.
 * @module @sparkelf/dsh-douyin
 */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type SettingsForms from '@deepseek-ai/dsh-settings'
import { douyinSkillProvider } from './skill.ts'
import {
  defaultSessionPath,
  DouyinSessionStore,
  hasLoginCookie,
  parseCookieInput,
  type DouyinSession,
} from './session.ts'
import {
  DEFAULT_REQUEST_DELAY_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DouyinApiError,
  DouyinClient,
  DouyinVerifyError,
  parseSearchResponse,
  type DouyinPublishTimeOption,
  type DouyinSearchResult,
  type DouyinSortOption,
} from './protocol.ts'
import { runBrowserSearchCommand } from './browser-search.ts'

/** The profile entry id the settings service addresses this plugin's config by. */
export const DOUYIN_SETTINGS_NAMESPACE = 'douyin'

const MAX_BODY_BYTES = 256 * 1024
const DISABLED_MESSAGE = '抖音连接器已停用（enabled=false）；请在「连接器 → 抖音」设置中开启。'
const NOT_LOGGED_IN_MESSAGE = '抖音尚未导入登录 Cookie；请先在「连接器 → 抖音」页面导入浏览器导出的抖音 Cookie，或调用 dy_login_status 查看状态。'
const LOGIN_HINT = '在浏览器登录抖音网页版后导出 douyin.com 的 Cookie（JSON 数组 [{name,value}] 或 name=value; ... 文本），粘贴到「连接器 → 抖音」页面的「导入 Cookie」输入框，或手动写入会话文件。'
/**
 * How long a protocol-search `verify_check` keeps subsequent searches on the
 * configured browser fallback before the direct endpoint is retried.
 */
export const SEARCH_VERIFY_CHECK_TTL_MS = 10 * 60 * 1000

/**
 * Plugin row config. Every user-editable field is volatile so the settings form
 * writes it without remounting the plugin.
 */
export interface DouyinConfig {
  /** Master switch for model tools, cookie import, and outbound requests. */
  enabled: Volatile<boolean>
  /** Session file path; empty uses `$DSH_HOME/data/douyin/session.json`. Read at plugin start. */
  sessionPath: Volatile<string>
  /** Minimum interval between Douyin API requests in milliseconds. */
  requestDelayMs: Volatile<number>
  /** Per-request timeout in milliseconds. */
  requestTimeoutMs: Volatile<number>
  /**
   * Optional browser-assisted search fallback command. When non-empty and the
   * protocol search fails with `verify_check` (or no cookie session exists),
   * the Host runs this command with a JSON request on stdin and reads the raw
   * search envelope JSON from stdout. Empty disables the fallback.
   */
  searchCommand: Volatile<string>
}

/** One resolved snapshot of the config, read live per operation. */
export interface ResolvedDouyinConfig {
  enabled: boolean
  sessionPath: string
  requestDelayMs: number
  requestTimeoutMs: number
  searchCommand: string
}

/** Schema for the settings section. */
export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  sessionPath: z.string().default('').volatile(),
  requestDelayMs: z.number().step(1).min(0).max(10000).default(DEFAULT_REQUEST_DELAY_MS).volatile(),
  requestTimeoutMs: z.number().step(1).min(1000).max(120000).default(DEFAULT_REQUEST_TIMEOUT_MS).volatile(),
  searchCommand: z.string().default('').volatile(),
})

/** Cordis assembly must provide WebServer before the plugin registers its routes. */
export const inject = ['webServer']

/** Login state the connector page renders. */
export interface DouyinStatusView {
  enabled: boolean
  hasSession: boolean
  loggedIn: boolean
  userId: string
  nickname: string
  savedAt: string
  sessionPath: string
  loginHint: string
}

/** Status view extended with the result of a live verification call. */
export interface DouyinLiveStatusView extends DouyinStatusView {
  verified: boolean
  message?: string
}

/** The webServer face the plugin registers its routes on. */
interface WebServerFace {
  register(route: {
    kind: 'prefix'
    path: string
    handler: (req: NodeRequest, res: NodeResponse) => void
  }): () => void
}

/** The node-style request the webServer handler receives. */
interface NodeRequest {
  method?: string
  url?: string
  headers?: Record<string, string | string[] | undefined>
  on(event: 'data', listener: (chunk: Buffer | string) => void): void
  on(event: 'end', listener: () => void): void
  on(event: 'error', listener: (error: Error) => void): void
}

/** The node-style response the webServer handler writes. */
interface NodeResponse {
  writeHead(status: number, headers?: Record<string, string>): void
  end(body?: string): void
}

/** Read one bounded JSON request body. */
function readBody(req: NodeRequest): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk) => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      size += buffer.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大。'))
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        const parsed: unknown = text === '' ? {} : JSON.parse(text)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          reject(new Error('请求体必须是 JSON 对象。'))
          return
        }
        resolve(parsed as Record<string, unknown>)
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
    req.on('error', reject)
  })
}

/** Write one JSON response with no-store caching. */
function sendJson(res: NodeResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

/** Extract a readable message from an unknown error. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Map host route failures onto HTTP status codes. */
function routeErrorStatus(error: unknown): number {
  if (error instanceof DouyinVerifyError) return 429
  if (error instanceof DouyinApiError && error.status === 429) return 429
  if (error instanceof DouyinApiError && error.status === 0) return 502
  return 400
}

/** Structural JSON value accepted by tool outputs. */
type ToolJson = null | boolean | number | string | ToolJson[] | { [key: string]: ToolJson }

/** Tool results are JSON-serializable records validated by `defineTool`. */
function jsonResult(value: object): Record<string, ToolJson> {
  return value as Record<string, ToolJson>
}

/** The uniform open-object output shape used by every connector tool. */
const OPEN_OUTPUT = {
  schema: { type: 'object', additionalProperties: true } as const,
  render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: JSON.stringify(value) }],
}

/** Register the Douyin connector plugin. */
export function apply(ctx: Context, config: DouyinConfig): void {
  const overrides: Partial<ResolvedDouyinConfig> = {}
  const resolved = (): ResolvedDouyinConfig => ({
    enabled: config.enabled.get(),
    sessionPath: config.sessionPath.get(),
    requestDelayMs: config.requestDelayMs.get(),
    requestTimeoutMs: config.requestTimeoutMs.get(),
    searchCommand: config.searchCommand.get(),
  })
  const current = (): ResolvedDouyinConfig => ({ ...resolved(), ...overrides })
  const log = ctx.logger
  const store = new DouyinSessionStore({
    path: () => {
      const configured = current().sessionPath.trim()
      return configured === '' ? defaultSessionPath() : configured
    },
  })

  const state = {
    hasSession: false,
    loggedIn: false,
    userId: '',
    nickname: '',
    savedAt: '',
  }

  const createClient = (session?: DouyinSession): DouyinClient => new DouyinClient({
    ...session === undefined ? {} : { cookies: session.cookies },
    requestDelayMs: current().requestDelayMs,
    timeoutMs: current().requestTimeoutMs,
  })
  let client = createClient()
  let ready: Promise<void> | undefined
  let disposed = false
  let verifyCheck: { at: number; command: string } | undefined
  const resetVerifyCheck = (): void => {
    verifyCheck = undefined
  }
  const verifyCheckActive = (command: string): boolean => {
    if (verifyCheck === undefined) return false
    const expired = Date.now() - verifyCheck.at >= SEARCH_VERIFY_CHECK_TTL_MS
    if (verifyCheck.command !== command || expired) {
      verifyCheck = undefined
      return false
    }
    return true
  }

  const loadSession = async (): Promise<void> => {
    let session: DouyinSession | undefined
    try {
      session = await store.load()
    } catch (error) {
      log.warn('douyin: session load failed', error)
    }
    if (disposed) return
    if (session !== undefined) {
      client = createClient(session)
      resetVerifyCheck()
      state.hasSession = true
      state.loggedIn = hasLoginCookie(session.cookies)
      state.userId = session.userId
      state.nickname = session.nickname
      state.savedAt = session.savedAt
    }
  }
  const ensureReady = (): Promise<void> => {
    ready ??= loadSession()
    return ready
  }
  void ensureReady()

  const persistConfig = async (patch: Partial<ResolvedDouyinConfig>): Promise<void> => {
    const previousSearchCommand = current().searchCommand.trim()
    Object.assign(overrides, patch)
    if (current().searchCommand.trim() !== previousSearchCommand) resetVerifyCheck()
    const settings = ctx.get('settings') as SettingsForms | undefined
    if (settings !== undefined) {
      try {
        await settings.mutate(DOUYIN_SETTINGS_NAMESPACE, Object.entries(patch).map(([key, value]) => ({ op: 'set' as const, path: [key], value })))
      } catch (error) {
        log.warn('douyin: settings write failed; runtime value applied', error)
      }
    }
  }

  ctx.on('app-boot/config-reload', () => {
    const previousSearchCommand = current().searchCommand.trim()
    const assembled = resolved()
    for (const [key, value] of Object.entries(overrides)) {
      if (assembled[key as keyof ResolvedDouyinConfig] === value) delete overrides[key as keyof ResolvedDouyinConfig]
    }
    if (current().searchCommand.trim() !== previousSearchCommand) resetVerifyCheck()
    client.setRequestDelayMs(current().requestDelayMs)
    client.setTimeoutMs(current().requestTimeoutMs)
  })

  const statusView = (): DouyinStatusView => ({
    enabled: current().enabled,
    hasSession: state.hasSession,
    loggedIn: state.loggedIn,
    userId: state.userId,
    nickname: state.nickname,
    savedAt: state.savedAt,
    sessionPath: store.path(),
    loginHint: LOGIN_HINT,
  })

  const requireEnabled = (): void => {
    if (!current().enabled) throw new Error(DISABLED_MESSAGE)
  }

  const requireSession = async (): Promise<DouyinClient> => {
    await ensureReady()
    requireEnabled()
    if (!state.hasSession) throw new Error(NOT_LOGGED_IN_MESSAGE)
    return client
  }

  /** Run the optional browser-assisted fallback command and parse its search envelope. */
  const browserFallbackSearch = async (
    keyword: string,
    options: { count: number; offset: number; sort: DouyinSortOption; publishTime: DouyinPublishTimeOption },
  ): Promise<DouyinSearchResult> => {
    const command = current().searchCommand.trim()
    if (command === '') throw new Error('未配置浏览器辅助搜索命令（searchCommand）。')
    const timeoutMs = Math.max(current().requestTimeoutMs, 30000)
    const stdout = await runBrowserSearchCommand(command, { keyword, ...options }, timeoutMs)
    let parsed: unknown
    try {
      parsed = JSON.parse(stdout.trim()) as unknown
    } catch (error) {
      const sample = stdout.trim().slice(0, 160)
      throw new Error(`浏览器辅助搜索命令没有输出合法的 JSON（stderr/stdout 片段：${sample === '' ? '空' : sample}）。`, { cause: error })
    }
    const record = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
    const nil = record.search_nil_info
    if (typeof nil === 'object' && nil !== null && (nil as Record<string, unknown>).search_nil_type === 'verify_check') {
      throw new DouyinVerifyError('浏览器辅助搜索也收到了 verify_check：请确认已登录的抖音页面在 ego-browser 中打开并处于可搜索状态。')
    }
    return parseSearchResponse(record)
  }

  /** Verify the stored session live through the self-profile endpoint. */
  const liveLoginStatus = async (): Promise<DouyinLiveStatusView> => {
    await ensureReady()
    const base = statusView()
    if (!state.hasSession) return { ...base, verified: false, message: '尚未导入抖音登录 Cookie。' }
    try {
      const info = await client.selfInfo()
      state.loggedIn = info.loggedIn
      if (info.loggedIn) {
        state.userId = info.uid === '' ? state.userId : info.uid
        state.nickname = info.nickname === '' ? state.nickname : info.nickname
      }
      return {
        ...statusView(),
        verified: true,
        ...info.loggedIn ? {} : { message: '当前 Cookie 未包含有效登录态（可能未登录或登录已过期），请重新导入登录后的 Cookie。' },
      }
    } catch (error) {
      return { ...base, verified: false, message: `状态校验失败：${messageOf(error)}` }
    }
  }

  /** Persist imported cookies atomically and verify the identity best-effort. */
  const importCookies = async (input: string): Promise<DouyinLiveStatusView> => {
    await ensureReady()
    requireEnabled()
    const cookies = parseCookieInput(input)
    if (Object.keys(cookies).length === 0) {
      throw new Error('没有解析到任何 Cookie；请粘贴浏览器导出的 Cookie JSON 数组或 name=value; ... 文本。')
    }
    if ((cookies.ttwid ?? '') === '' && !hasLoginCookie(cookies)) {
      throw new Error('导入的 Cookie 中缺少抖音网页所需字段（ttwid 或 sessionid），请导出 douyin.com 的完整 Cookie 后重试。')
    }
    let session: DouyinSession = {
      cookies,
      userId: '',
      nickname: '',
      savedAt: new Date().toISOString(),
    }
    await store.save(session)
    client = createClient(session)
    resetVerifyCheck()
    state.hasSession = true
    state.loggedIn = hasLoginCookie(cookies)
    state.savedAt = session.savedAt
    const verified = await liveLoginStatus()
    if (verified.verified && verified.loggedIn && (verified.userId !== '' || verified.nickname !== '')) {
      session = { ...session, userId: verified.userId, nickname: verified.nickname }
      await store.save(session)
      state.userId = session.userId
      state.nickname = session.nickname
    }
    return { ...statusView(), verified: verified.verified, ...verified.message === undefined ? {} : { message: verified.message } }
  }

  /** Clear the stored login and return to an empty session. */
  const logout = async (): Promise<DouyinStatusView> => {
    await ensureReady()
    await store.clear()
    state.hasSession = false
    state.loggedIn = false
    state.userId = ''
    state.nickname = ''
    state.savedAt = ''
    client = createClient()
    resetVerifyCheck()
    return statusView()
  }

  // ---- bundled skill registration ----
  ctx.inject(['skills'], (scope) => {
    const skills = (scope as unknown as { skills?: { registerProvider: (provider: () => unknown) => unknown } }).skills
    if (skills !== undefined) skills.registerProvider(() => douyinSkillProvider() as never)
  })

  // ---- model-facing tools ----
  ctx.inject(['tools'], (scope) => {
    const DOUYIN_TOOL_DISCLOSURE = {
      group: 'douyin',
      disclosure: { default: 'hidden', unlockBy: ['skill:douyin'] },
    } as const
    const registerTool = (tool: ReturnType<typeof defineTool>): () => void => scope.tools.register({ ...tool, ...DOUYIN_TOOL_DISCLOSURE })
    const registrations: Array<() => void> = []

    registrations.push(registerTool(defineTool({
      name: 'dy_login_status',
      description: 'Read the Douyin connector login status (enabled flag, whether a cookie session is imported, logged-in flag, nickname/user id, session file path, login hint). When a session exists it is verified live against the Douyin self-profile API; a failed verification is reported in message. Works even while disabled.',
      parameters: {},
      output: OPEN_OUTPUT,
      async execute() {
        return jsonResult(await liveLoginStatus())
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'dy_search_videos',
      description: 'Search public Douyin videos by keyword through the logged-in web session. Returns compact video rows (id, desc, createTime, durationMs, author { uid, secUid, nickname, avatar }, stats { diggCount, commentCount, collectCount, shareCount, playCount }, cover, videoUrl, shareUrl) plus cursor and hasMore. Pass the returned id to dy_get_video or dy_get_comments. Requires an imported Douyin web cookie session; requests are rate limited by the connector. A verify_check response raises an explicit error instead of an empty list; when searchCommand is configured the tool retries through the browser-assisted fallback and skips the direct attempt for 10 minutes after a verify_check.',
      parameters: {
        keyword: { type: 'string', required: true, description: 'Search keyword, e.g. 宠物.' },
        count: { type: 'number', description: 'Results per page, 1-20 (default 16).' },
        offset: { type: 'number', description: 'Result offset, starting at 0 (default 0). Pass the previous cursor for the next page.' },
        sort: { type: 'string', description: 'Sort order: general (default), most_liked, or latest.' },
        publish_time: { type: 'string', description: 'Publish-time filter: all (default), day, week, or half_year.' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { keyword: string; count?: number; offset?: number; sort?: string; publish_time?: string }) {
        const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : ''
        if (keyword === '') throw new Error('搜索关键词 keyword 不能为空。')
        const sort = args.sort ?? 'general'
        if (!['general', 'most_liked', 'latest'].includes(sort)) throw new Error('sort 仅支持 general、most_liked、latest。')
        const publishTime = args.publish_time ?? 'all'
        if (!['all', 'day', 'week', 'half_year'].includes(publishTime)) throw new Error('publish_time 仅支持 all、day、week、half_year。')
        const count = Number.isFinite(args.count) ? Math.min(20, Math.max(1, Math.floor(args.count ?? 16))) : 16
        const offset = Number.isFinite(args.offset) ? Math.max(0, Math.floor(args.offset ?? 0)) : 0
        await ensureReady()
        requireEnabled()
        const options = {
          count,
          offset,
          sort: sort as DouyinSortOption,
          publishTime: publishTime as DouyinPublishTimeOption,
        }
        const searchCommand = current().searchCommand.trim()
        const hasFallback = searchCommand !== ''
        if (!state.hasSession) {
          if (!hasFallback) throw new Error(NOT_LOGGED_IN_MESSAGE)
          const fallback = await browserFallbackSearch(keyword, options)
          return jsonResult({ keyword, offset, source: 'browser-fallback', ...fallback })
        }
        if (hasFallback && verifyCheckActive(searchCommand)) {
          const fallback = await browserFallbackSearch(keyword, options)
          return jsonResult({ keyword, offset, source: 'browser-fallback', ...fallback })
        }
        try {
          const result = await client.searchVideos(keyword, options)
          resetVerifyCheck()
          return jsonResult({ keyword, offset, source: 'protocol', ...result })
        } catch (error) {
          if (!(error instanceof DouyinVerifyError) || !hasFallback) throw error
          verifyCheck = { at: Date.now(), command: searchCommand }
          const fallback = await browserFallbackSearch(keyword, options)
          return jsonResult({ keyword, offset, source: 'browser-fallback', ...fallback })
        }
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'dy_get_video',
      description: 'Read one Douyin video\'s full detail (desc, author, engagement counts, cover, video URL, duration, share link) through the logged-in web session. Pass the id from dy_search_videos. The detail endpoint can be blocked by Douyin\'s Argus signature check; in that case the tool raises an explicit error and you should use the fields already present in the search row.',
      parameters: {
        aweme_id: { type: 'string', required: true, description: 'The video id (aweme_id) from dy_search_videos.' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { aweme_id: string }) {
        const awemeId = typeof args.aweme_id === 'string' ? args.aweme_id.trim() : ''
        if (awemeId === '') throw new Error('视频 ID aweme_id 不能为空。')
        const active = await requireSession()
        const video = await active.getVideo(awemeId)
        if (video === undefined) throw new Error(`没有找到视频 ${awemeId} 的详情（接口返回了空详情）。`)
        return jsonResult({ video })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'dy_get_comments',
      description: 'Read one page of comments for a Douyin video through the logged-in web session. Returns top-level comments with author, text, likes, reply count, time, and IP location, plus cursor and hasMore for paging. Pass the video id from dy_search_videos. Requires an imported Douyin web cookie session.',
      parameters: {
        aweme_id: { type: 'string', required: true, description: 'The video id (aweme_id) from dy_search_videos.' },
        cursor: { type: 'number', description: 'Paging cursor from the previous result; 0 for the first page.' },
        count: { type: 'number', description: 'Comments per page, 1-50 (default 20).' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { aweme_id: string; cursor?: number; count?: number }) {
        const awemeId = typeof args.aweme_id === 'string' ? args.aweme_id.trim() : ''
        if (awemeId === '') throw new Error('视频 ID aweme_id 不能为空。')
        const count = Number.isFinite(args.count) ? Math.min(50, Math.max(1, Math.floor(args.count ?? 20))) : 20
        const cursor = Number.isFinite(args.cursor) ? Math.max(0, Math.floor(args.cursor ?? 0)) : 0
        const active = await requireSession()
        const result = await active.getComments(awemeId, { cursor, count })
        return jsonResult({ awemeId, ...result })
      },
    })))

    scope.effect(() => () => {
      for (const withdraw of registrations.splice(0).reverse()) withdraw()
    }, 'dsh-douyin: tools')
  })

  // ---- connect-page routes (authenticated by the webServer default admission) ----
  ctx.effect(() => {
    const web = (ctx as Context & { webServer: WebServerFace }).webServer
    const dispose = web.register({
      kind: 'prefix',
      path: '/api/douyin',
      handler: (req, res) => {
        void (async () => {
          const url = new URL(String(req.url ?? ''), 'http://placeholder')
          const route = url.pathname
          const method = req.method ?? 'GET'
          if (method === 'GET' && route === '/api/douyin/status') {
            await ensureReady()
            sendJson(res, 200, statusView())
            return
          }
          if (method === 'POST' && route === '/api/douyin/config') {
            const body = await readBody(req)
            const patch: Partial<ResolvedDouyinConfig> = {}
            if ('enabled' in body) {
              if (typeof body.enabled !== 'boolean') throw new Error('enabled 必须是布尔值。')
              patch.enabled = body.enabled
            }
            if ('requestDelayMs' in body) {
              if (typeof body.requestDelayMs !== 'number' || !Number.isFinite(body.requestDelayMs)) throw new Error('requestDelayMs 必须是数字。')
              patch.requestDelayMs = Math.min(10000, Math.max(0, Math.floor(body.requestDelayMs)))
            }
            if ('requestTimeoutMs' in body) {
              if (typeof body.requestTimeoutMs !== 'number' || !Number.isFinite(body.requestTimeoutMs)) throw new Error('requestTimeoutMs 必须是数字。')
              patch.requestTimeoutMs = Math.min(120000, Math.max(1000, Math.floor(body.requestTimeoutMs)))
            }
            if ('searchCommand' in body) {
              if (typeof body.searchCommand !== 'string') throw new Error('searchCommand 必须是字符串。')
              if (body.searchCommand.length > 2000) throw new Error('searchCommand 过长。')
              patch.searchCommand = body.searchCommand.trim()
            }
            await persistConfig(patch)
            client.setRequestDelayMs(current().requestDelayMs)
            client.setTimeoutMs(current().requestTimeoutMs)
            sendJson(res, 200, statusView())
            return
          }
          if (method === 'POST' && route === '/api/douyin/login/import') {
            const body = await readBody(req)
            let input = ''
            if (typeof body.cookies === 'string') input = body.cookies
            else if (typeof body.cookies === 'object' && body.cookies !== null && !Array.isArray(body.cookies)) {
              input = JSON.stringify(body.cookies)
            } else {
              throw new Error('cookies 必须是 Cookie 文本或 name/value 对象。')
            }
            sendJson(res, 200, await importCookies(input))
            return
          }
          if (method === 'POST' && route === '/api/douyin/logout') {
            await readBody(req)
            sendJson(res, 200, await logout())
            return
          }
          sendJson(res, 404, { error: '未知的抖音连接器路由。' })
        })().catch((error: unknown) => {
          sendJson(res, routeErrorStatus(error), { error: messageOf(error) })
        })
      },
    })
    return dispose
  }, 'dsh-douyin: connect-page routes')

  // ---- lifecycle ----
  ctx.effect(() => () => {
    disposed = true
  }, 'dsh-douyin: lifecycle')
}
