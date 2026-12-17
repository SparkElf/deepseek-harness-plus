/**
 * Xiaohongshu connector plugin: QR-code login with the Xiaohongshu app, durable
 * session storage under the DSH home, read-only model tools, and the connect-page
 * routes consumed by the browser section.
 * @module @sparkelf/dsh-xiaohongshu
 */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type SettingsForms from '@deepseek-ai/dsh-settings'
import { xiaohongshuSkillProvider } from './skill.ts'
import { defaultSessionPath, XhsSessionStore, type XiaohongshuSession } from './session.ts'
import {
  DEFAULT_REQUEST_DELAY_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  XhsApiError,
  XhsClient,
  XhsSessionExpiredError,
  XhsVerifyError,
} from './protocol.ts'

/** The profile entry id the settings service addresses this plugin's config by. */
export const XIAOHONGSHU_SETTINGS_NAMESPACE = 'xiaohongshu'

const MAX_BODY_BYTES = 32 * 1024
const QR_EXPIRES_IN_SECONDS = 240
const DISABLED_MESSAGE = '小红书连接器已停用（enabled=false）；请在「连接器 → 小红书」设置中开启。'
const NOT_LOGGED_IN_MESSAGE = '小红书未登录或登录已过期；请先在「连接器 → 小红书」页面点击「扫码登录」，或调用 xhs_login_qr_create 获取登录二维码。'

/**
 * Plugin row config. Every user-editable field is volatile so the settings form
 * writes it without remounting the plugin.
 */
export interface XiaohongshuConfig {
  /** Master switch for model tools, QR login, and outbound requests. */
  enabled: Volatile<boolean>
  /** Session file path; empty uses `$DSH_HOME/data/xiaohongshu/session.json`. Read at plugin start. */
  sessionPath: Volatile<string>
  /** Minimum interval between Xiaohongshu API requests in milliseconds. */
  requestDelayMs: Volatile<number>
  /** Per-request timeout in milliseconds. */
  requestTimeoutMs: Volatile<number>
}

/** One resolved snapshot of the config, read live per operation. */
export interface ResolvedXiaohongshuConfig {
  enabled: boolean
  sessionPath: string
  requestDelayMs: number
  requestTimeoutMs: number
}

/** Schema for the settings section. */
export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  sessionPath: z.string().default('').volatile(),
  requestDelayMs: z.number().step(1).min(0).max(10000).default(DEFAULT_REQUEST_DELAY_MS).volatile(),
  requestTimeoutMs: z.number().step(1).min(1000).max(120000).default(DEFAULT_REQUEST_TIMEOUT_MS).volatile(),
})

/** Cordis assembly must provide WebServer before the plugin registers its routes. */
export const inject = ['webServer']

/** Login and pending-QR state the connector page renders. */
export interface XhsStatusView {
  enabled: boolean
  loggedIn: boolean
  userId: string
  nickname: string
  redId: string
  savedAt: string
  sessionPath: string
  pendingQr: boolean
}

/** One QR creation result returned to the model tool and the connect page. */
export interface XhsQrCreateView {
  qrUrl: string
  qrId: string
  code: string
  expiresInSeconds: number
  instructions: string
}

/** One QR poll result. */
export interface XhsQrPollView {
  status: 'waiting' | 'scanned' | 'confirmed' | 'expired'
  message: string
  user?: { userId: string; nickname: string; redId: string }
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
  if (error instanceof XhsVerifyError) return 429
  if (error instanceof XhsSessionExpiredError) return 401
  if (error instanceof XhsApiError) {
    if (error.status === 429 || error.status === 461 || error.status === 471) return 429
    if (error.status === 0) return 502
    if (error.status === 401) return 401
  }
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

/** Register the Xiaohongshu connector plugin. */
export function apply(ctx: Context, config: XiaohongshuConfig): void {
  const overrides: Partial<ResolvedXiaohongshuConfig> = {}
  const resolved = (): ResolvedXiaohongshuConfig => ({
    enabled: config.enabled.get(),
    sessionPath: config.sessionPath.get(),
    requestDelayMs: config.requestDelayMs.get(),
    requestTimeoutMs: config.requestTimeoutMs.get(),
  })
  const current = (): ResolvedXiaohongshuConfig => ({ ...resolved(), ...overrides })
  const log = ctx.logger
  const store = new XhsSessionStore({
    path: () => {
      const configured = current().sessionPath.trim()
      return configured === '' ? defaultSessionPath() : configured
    },
  })

  const state = {
    loggedIn: false,
    userId: '',
    nickname: '',
    redId: '',
    savedAt: '',
    pendingQr: undefined as { qrId: string; code: string; url: string; createdAt: number } | undefined,
  }

  const createClient = (session?: XiaohongshuSession): XhsClient => new XhsClient({
    ...session === undefined ? {} : { cookies: session.cookies, userId: session.userId },
    requestDelayMs: current().requestDelayMs,
    timeoutMs: current().requestTimeoutMs,
  })
  let client = createClient()
  let ready: Promise<void> | undefined
  let disposed = false

  const clearState = async (clearFile: boolean): Promise<void> => {
    if (clearFile) await store.clear().catch(error => { log.warn('xiaohongshu: session clear failed', error) })
    state.loggedIn = false
    state.userId = ''
    state.nickname = ''
    state.redId = ''
    state.savedAt = ''
    state.pendingQr = undefined
    client = createClient()
  }

  const loadSession = async (): Promise<void> => {
    let session: XiaohongshuSession | undefined
    try {
      session = await store.load()
    } catch (error) {
      log.warn('xiaohongshu: session load failed', error)
    }
    if (disposed) return
    if (session !== undefined && session.userId !== '') {
      client = createClient(session)
      state.loggedIn = true
      state.userId = session.userId
      state.nickname = session.nickname
      state.redId = session.redId
      state.savedAt = session.savedAt
    }
  }
  const ensureReady = (): Promise<void> => {
    ready ??= loadSession()
    return ready
  }
  void ensureReady()

  const persistConfig = async (patch: Partial<ResolvedXiaohongshuConfig>): Promise<void> => {
    Object.assign(overrides, patch)
    const settings = ctx.get('settings') as SettingsForms | undefined
    if (settings !== undefined) {
      try {
        await settings.mutate(XIAOHONGSHU_SETTINGS_NAMESPACE, Object.entries(patch).map(([key, value]) => ({ op: 'set' as const, path: [key], value })))
      } catch (error) {
        log.warn('xiaohongshu: settings write failed; runtime value applied', error)
      }
    }
  }

  ctx.on('app-boot/config-reload', () => {
    const assembled = resolved()
    for (const [key, value] of Object.entries(overrides)) {
      if (assembled[key as keyof ResolvedXiaohongshuConfig] === value) delete overrides[key as keyof ResolvedXiaohongshuConfig]
    }
    client.setRequestDelayMs(current().requestDelayMs)
    client.setTimeoutMs(current().requestTimeoutMs)
  })

  const statusView = (): XhsStatusView => ({
    enabled: current().enabled,
    loggedIn: state.loggedIn,
    userId: state.userId,
    nickname: state.nickname,
    redId: state.redId,
    savedAt: state.savedAt,
    sessionPath: store.path(),
    pendingQr: state.pendingQr !== undefined,
  })

  const requireEnabled = (): void => {
    if (!current().enabled) throw new Error(DISABLED_MESSAGE)
  }

  const requireLoggedIn = async (): Promise<XhsClient> => {
    await ensureReady()
    requireEnabled()
    if (!state.loggedIn) throw new Error(NOT_LOGGED_IN_MESSAGE)
    return client
  }

  /** Create a fresh guest identity and QR code for the next login attempt. */
  const createQr = async (): Promise<XhsQrCreateView> => {
    await ensureReady()
    requireEnabled()
    if (state.loggedIn) throw new Error('当前已登录小红书；如需切换账号请先退出登录。')
    client.resetGuest()
    await client.activate()
    const data = await client.qrCreate()
    state.pendingQr = { qrId: data.qr_id, code: data.code, url: data.url, createdAt: Date.now() }
    return {
      qrUrl: data.url,
      qrId: data.qr_id,
      code: data.code,
      expiresInSeconds: QR_EXPIRES_IN_SECONDS,
      instructions: `请用小红书 App 扫描二维码（或打开链接 ${data.url}）并在手机上确认登录；随后每 2 秒调用 xhs_login_qr_poll 并传入 qr_id="${data.qr_id}"、code="${data.code}" 查询状态，status=confirmed 表示登录成功；二维码约 ${String(QR_EXPIRES_IN_SECONDS / 60)} 分钟内有效。`,
    }
  }

  /** Poll one QR code and persist the session once login is confirmed. */
  const pollQr = async (qrId: string, code: string): Promise<XhsQrPollView> => {
    await ensureReady()
    requireEnabled()
    if (state.loggedIn) {
      return { status: 'confirmed', message: '登录成功。', user: { userId: state.userId, nickname: state.nickname, redId: state.redId } }
    }
    if (qrId.trim() === '' || code.trim() === '') throw new Error('缺少二维码参数 qr_id 或 code。')
    const data = await client.qrPoll(qrId, code)
    if (data.codeStatus === 0) return { status: 'waiting', message: '等待扫码。' }
    if (data.codeStatus === 1) return { status: 'scanned', message: '已扫码，请在手机上确认登录。' }
    if (data.codeStatus === 3) {
      state.pendingQr = undefined
      return { status: 'expired', message: '二维码已过期，请重新生成。' }
    }
    if (data.codeStatus !== 2) {
      throw new Error(`小红书扫码状态未知（codeStatus=${String(data.codeStatus)}），请重新生成二维码。`)
    }
    const completion = await client.completeLogin(qrId, code, data.userId)
    const session: XiaohongshuSession = {
      cookies: client.cookies(),
      userId: completion.userId,
      nickname: completion.nickname,
      redId: completion.redId,
      savedAt: new Date().toISOString(),
    }
    try {
      await store.save(session)
    } catch (error) {
      throw new Error(`扫码登录成功，但保存会话失败：${messageOf(error)}`)
    }
    state.loggedIn = true
    state.userId = session.userId
    state.nickname = session.nickname
    state.redId = session.redId
    state.savedAt = session.savedAt
    state.pendingQr = undefined
    return { status: 'confirmed', message: '登录成功。', user: { userId: session.userId, nickname: session.nickname, redId: session.redId } }
  }

  /** Clear the stored login and return to a fresh guest identity. */
  const logout = async (): Promise<XhsStatusView> => {
    await ensureReady()
    await store.clear()
    state.loggedIn = false
    state.userId = ''
    state.nickname = ''
    state.redId = ''
    state.savedAt = ''
    state.pendingQr = undefined
    client = createClient()
    return statusView()
  }

  /** Verify the stored session live through `v2/user/me`; expired sessions are cleared. */
  const liveLoginStatus = async (): Promise<XhsStatusView & { verified: boolean; message?: string }> => {
    await ensureReady()
    const base = statusView()
    if (!state.loggedIn) return { ...base, verified: false }
    try {
      const info = await client.selfInfo()
      if (info.guest) {
        await clearState(true)
        return { ...statusView(), verified: true, message: '小红书登录已过期，请重新扫码登录。' }
      }
      state.userId = info.userId === '' ? state.userId : info.userId
      state.nickname = info.nickname === '' ? state.nickname : info.nickname
      state.redId = info.redId === '' ? state.redId : info.redId
      return { ...statusView(), verified: true }
    } catch (error) {
      if (error instanceof XhsSessionExpiredError) {
        await clearState(true)
        return { ...statusView(), verified: true, message: '小红书登录已过期，请重新扫码登录。' }
      }
      return { ...base, verified: false, message: `状态校验失败：${messageOf(error)}` }
    }
  }

  // ---- bundled skill registration ----
  ctx.inject(['skills'], (scope) => {
    const skills = (scope as unknown as { skills?: { registerProvider: (provider: () => unknown) => unknown } }).skills
    if (skills !== undefined) skills.registerProvider(() => xiaohongshuSkillProvider() as never)
  })

  // ---- model-facing tools ----
  ctx.inject(['tools'], (scope) => {
    const XHS_TOOL_DISCLOSURE = {
      group: 'xiaohongshu',
      disclosure: { default: 'hidden', unlockBy: ['skill:xiaohongshu'] },
    } as const
    const registerTool = (tool: ReturnType<typeof defineTool>): () => void => scope.tools.register({ ...tool, ...XHS_TOOL_DISCLOSURE })
    const registrations: Array<() => void> = []

    registrations.push(registerTool(defineTool({
      name: 'xhs_login_status',
      description: 'Read the Xiaohongshu connector login status (enabled flag, logged-in account nickname/user id, session file path). When a session exists it is verified live against the Xiaohongshu API; an expired session is cleared and reported as not logged in. Works even while disabled.',
      parameters: {},
      output: OPEN_OUTPUT,
      async execute() {
        return jsonResult(await liveLoginStatus())
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_login_qr_create',
      description: 'Start a Xiaohongshu QR-code login: creates a fresh guest identity, requests a login QR code, and returns its URL plus qr_id/code and instructions. Show the URL as a QR code (or give it to the user) and ask them to scan it with the Xiaohongshu mobile app, then poll with xhs_login_qr_poll. Refused while a session is already logged in.',
      parameters: {},
      output: OPEN_OUTPUT,
      async execute() {
        return jsonResult(await createQr())
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_login_qr_poll',
      description: 'Poll the status of a Xiaohongshu login QR code created by xhs_login_qr_create. Returns status waiting (not scanned), scanned (waiting for confirmation on the phone), confirmed (login completed and the session was saved), or expired. Pass the qr_id and code returned by xhs_login_qr_create. Poll about every 2 seconds; stop on confirmed or expired.',
      parameters: {
        qr_id: { type: 'string', required: true, description: 'The qr_id returned by xhs_login_qr_create.' },
        code: { type: 'string', required: true, description: 'The code returned by xhs_login_qr_create.' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { qr_id: string; code: string }) {
        return jsonResult(await pollQr(args.qr_id, args.code))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_search_notes',
      description: 'Search public Xiaohongshu notes by keyword through the logged-in account. Returns compact note rows (id, title, desc, author, engagement counts, cover, xsec_token). Pass a returned xsec_token to xhs_get_note or xhs_get_comments. Requires a logged-in session; requests are rate limited by the connector.',
      parameters: {
        keyword: { type: 'string', required: true, description: 'Search keyword.' },
        page: { type: 'number', description: 'Result page, starting at 1 (default 1).' },
        page_size: { type: 'number', description: 'Results per page, 1-50 (default 20).' },
        sort: { type: 'string', description: 'Sort order: general (default), time_descending, or popularity_descending.' },
        note_type: { type: 'number', description: 'Note type filter: 0 all (default), 1 video, 2 image/text.' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { keyword: string; page?: number; page_size?: number; sort?: string; note_type?: number }) {
        const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : ''
        if (keyword === '') throw new Error('搜索关键词 keyword 不能为空。')
        const sort = args.sort ?? 'general'
        if (!['general', 'time_descending', 'popularity_descending'].includes(sort)) {
          throw new Error('sort 仅支持 general、time_descending、popularity_descending。')
        }
        const noteType = args.note_type ?? 0
        if (![0, 1, 2].includes(noteType)) throw new Error('note_type 仅支持 0（全部）、1（视频）、2（图文）。')
        const page = Number.isFinite(args.page) ? Math.max(1, Math.floor(args.page ?? 1)) : 1
        const pageSize = Number.isFinite(args.page_size) ? Math.min(50, Math.max(1, Math.floor(args.page_size ?? 20))) : 20
        const active = await requireLoggedIn()
        const result = await active.searchNotes({ keyword, page, pageSize, sort, noteType })
        return jsonResult({ keyword, page, ...result })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_get_note',
      description: 'Read one Xiaohongshu note\'s full detail (title, desc, author, engagement counts, tags, image URLs, video URL) through the logged-in account. Pass the xsec_token from a search result or xhs_list_user_notes result when available; without it the feed endpoint may return no items. Requires a logged-in session.',
      parameters: {
        note_id: { type: 'string', required: true, description: 'The note id (from xhs_search_notes or xhs_list_user_notes).' },
        xsec_token: { type: 'string', description: 'The xsec_token returned alongside the note (strongly recommended).' },
        xsec_source: { type: 'string', description: 'Source of xsec_token: pc_feed (default), pc_search, pc_user, etc.' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string; xsec_token?: string; xsec_source?: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const active = await requireLoggedIn()
        return jsonResult(await active.getNote(noteId, args.xsec_token ?? '', args.xsec_source ?? 'pc_feed'))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_get_comments',
      description: 'Read one page of comments for a Xiaohongshu note through the logged-in account. Returns top-level comments with author, content, likes, time, IP location, and preview sub-comments, plus cursor and hasMore for paging. Pass the note\'s xsec_token (from xhs_search_notes / xhs_list_user_notes). Requires a logged-in session.',
      parameters: {
        note_id: { type: 'string', required: true, description: 'The note id.' },
        xsec_token: { type: 'string', description: 'The xsec_token returned alongside the note (usually required by the server).' },
        cursor: { type: 'string', description: 'Paging cursor from the previous result; empty for the first page.' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string; xsec_token?: string; cursor?: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const active = await requireLoggedIn()
        return jsonResult(await active.getComments(noteId, { cursor: args.cursor ?? '', xsecToken: args.xsec_token ?? '' }))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_get_user',
      description: 'Read a Xiaohongshu user\'s public profile (user id, nickname, red id / 小红书号, bio, IP location, interaction statistics) through the logged-in account. Requires a logged-in session.',
      parameters: {
        user_id: { type: 'string', required: true, description: 'The target user id (from a note author or xhs_self_info).' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { user_id: string }) {
        const userId = typeof args.user_id === 'string' ? args.user_id.trim() : ''
        if (userId === '') throw new Error('用户 ID user_id 不能为空。')
        const active = await requireLoggedIn()
        return jsonResult(await active.getUser(userId))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_list_user_notes',
      description: 'List one page of notes posted by a Xiaohongshu user through the logged-in account. Returns note id, title, type, like count, cover URL, and xsec_token (pass that token to xhs_get_note / xhs_get_comments), plus cursor and hasMore for paging. Requires a logged-in session.',
      parameters: {
        user_id: { type: 'string', required: true, description: 'The target user id.' },
        cursor: { type: 'string', description: 'Paging cursor from the previous result; empty for the first page.' },
        num: { type: 'number', description: 'Notes per page, 1-30 (default 30).' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { user_id: string; cursor?: string; num?: number }) {
        const userId = typeof args.user_id === 'string' ? args.user_id.trim() : ''
        if (userId === '') throw new Error('用户 ID user_id 不能为空。')
        const count = Number.isFinite(args.num) ? Math.min(30, Math.max(1, Math.floor(args.num ?? 30))) : 30
        const active = await requireLoggedIn()
        return jsonResult(await active.getUserNotes(userId, { cursor: args.cursor ?? '', num: count }))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_self_info',
      description: 'Read the currently logged-in Xiaohongshu account\'s own profile (user id, nickname, red id) from the signed API. Reports an expired or missing login instead of returning guest data. Requires a logged-in session.',
      parameters: {},
      output: OPEN_OUTPUT,
      async execute() {
        const active = await requireLoggedIn()
        const info = await active.selfInfo()
        if (info.guest || info.userId === '') {
          await clearState(true)
          throw new Error(NOT_LOGGED_IN_MESSAGE)
        }
        state.userId = info.userId
        state.nickname = info.nickname === '' ? state.nickname : info.nickname
        state.redId = info.redId === '' ? state.redId : info.redId
        return jsonResult({ ...info, loggedIn: true })
      },
    })))

    scope.effect(() => () => {
      for (const withdraw of registrations.splice(0).reverse()) withdraw()
    }, 'dsh-xiaohongshu: tools')
  })

  // ---- connect-page routes (authenticated by the webServer default admission) ----
  ctx.effect(() => {
    const web = (ctx as Context & { webServer: WebServerFace }).webServer
    const dispose = web.register({
      kind: 'prefix',
      path: '/api/xiaohongshu',
      handler: (req, res) => {
        void (async () => {
          const url = new URL(String(req.url ?? ''), 'http://placeholder')
          const route = url.pathname
          const method = req.method ?? 'GET'
          if (method === 'GET' && route === '/api/xiaohongshu/status') {
            await ensureReady()
            sendJson(res, 200, statusView())
            return
          }
          if (method === 'POST' && route === '/api/xiaohongshu/config') {
            const body = await readBody(req)
            const patch: Partial<ResolvedXiaohongshuConfig> = {}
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
            await persistConfig(patch)
            client.setRequestDelayMs(current().requestDelayMs)
            client.setTimeoutMs(current().requestTimeoutMs)
            sendJson(res, 200, statusView())
            return
          }
          if (method === 'POST' && route === '/api/xiaohongshu/login/qr') {
            await readBody(req)
            sendJson(res, 200, await createQr())
            return
          }
          if (method === 'POST' && route === '/api/xiaohongshu/login/qr/poll') {
            const body = await readBody(req)
            const pending = state.pendingQr
            const qrId = typeof body.qrId === 'string' && body.qrId !== '' ? body.qrId : pending?.qrId ?? ''
            const code = typeof body.code === 'string' && body.code !== '' ? body.code : pending?.code ?? ''
            if (qrId === '' || code === '') throw new Error('缺少二维码参数 qr_id 或 code。')
            sendJson(res, 200, await pollQr(qrId, code))
            return
          }
          if (method === 'POST' && route === '/api/xiaohongshu/logout') {
            await readBody(req)
            sendJson(res, 200, await logout())
            return
          }
          sendJson(res, 404, { error: '未知的小红书连接器路由。' })
        })().catch((error: unknown) => {
          sendJson(res, routeErrorStatus(error), { error: messageOf(error) })
        })
      },
    })
    return dispose
  }, 'dsh-xiaohongshu: connect-page routes')

  // ---- lifecycle ----
  ctx.effect(() => () => {
    disposed = true
  }, 'dsh-xiaohongshu: lifecycle')
}