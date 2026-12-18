/**
 * Xiaohongshu connector plugin: QR-code login with the Xiaohongshu app, durable
 * session storage under the DSH home, read and write model tools, and the
 * connect-page routes consumed by the browser section.
 * @module @sparkelf/dsh-xiaohongshu
 */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type SettingsForms from '@deepseek-ai/dsh-settings'
import { readFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { XhsCaptchaAssistant, createCaptchaSolveTool } from './captcha-tools.ts'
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

const IMAGE_CONTENT_TYPES: Readonly<Record<string, { contentType: 'image/jpeg' | 'image/png'; mimeType: string }>> = {
  '.jpg': { contentType: 'image/jpeg', mimeType: 'image/jpeg' },
  '.jpeg': { contentType: 'image/jpeg', mimeType: 'image/jpeg' },
  '.png': { contentType: 'image/png', mimeType: 'image/png' },
}

/** Read one local image file for publishing, with extension-based MIME detection. */
async function loadImageUpload(filePath: string): Promise<{ data: Uint8Array; contentType: 'image/jpeg' | 'image/png'; mimeType: string }> {
  const path = filePath.trim()
  if (path === '') throw new Error('图片路径不能为空。')
  const type = IMAGE_CONTENT_TYPES[extname(path).toLowerCase()]
  if (type === undefined) throw new Error(`不支持的图片格式（${path}）：仅支持 JPG、JPEG、PNG 图片。`)
  let data: Buffer
  try {
    data = await readFile(path)
  } catch (error) {
    throw new Error(`读取图片失败（${path}）：${messageOf(error)}`)
  }
  return { data: new Uint8Array(data), ...type }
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

  const captcha = new XhsCaptchaAssistant({
    client: () => client,
    dataDir: () => join(dirname(store.path()), 'captcha'),
    requireEnabled,
    warn: (message, error) => { log.warn(message, error) },
  })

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
    await captcha.reset()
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

    registrations.push(registerTool(createCaptchaSolveTool(captcha)))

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

    registrations.push(registerTool(defineTool({
      name: 'xhs_like_note',
      description: '给一篇小红书笔记点赞（需要已登录）。仅在用户明确要求给该笔记点赞时调用；不要批量点赞或替用户猜测喜好。',
      parameters: {
        note_id: { type: 'string', required: true, description: '要点赞的笔记 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.likeNote(noteId)
        return jsonResult({ ok: true, action: 'like_note', noteId: result.noteId, message: `已点赞笔记 ${result.noteId}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_unlike_note',
      description: '取消对一篇小红书笔记的点赞（需要已登录）。仅在用户明确要求取消点赞时调用。',
      parameters: {
        note_id: { type: 'string', required: true, description: '要取消点赞的笔记 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.unlikeNote(noteId)
        return jsonResult({ ok: true, action: 'unlike_note', noteId: result.noteId, message: `已取消点赞笔记 ${result.noteId}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_collect_note',
      description: '收藏一篇小红书笔记（需要已登录）。仅在用户明确要求收藏时调用；不要批量收藏。',
      parameters: {
        note_id: { type: 'string', required: true, description: '要收藏的笔记 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.collectNote(noteId)
        return jsonResult({ ok: true, action: 'collect_note', noteId: result.noteId, message: `已收藏笔记 ${result.noteId}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_uncollect_note',
      description: '取消收藏一篇小红书笔记（需要已登录）。仅在用户明确要求取消收藏时调用。',
      parameters: {
        note_id: { type: 'string', required: true, description: '要取消收藏的笔记 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.uncollectNote(noteId)
        return jsonResult({ ok: true, action: 'uncollect_note', noteId: result.noteId, message: `已取消收藏笔记 ${result.noteId}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_comment_note',
      description: '在指定小红书笔记下发表评论，或传入 target_comment_id 回复某条评论（需要已登录）。仅在用户明确给出评论内容并要求发表时调用；content 必须来自用户本人或经用户确认，不要代写、批量评论或重复发送。',
      parameters: {
        note_id: { type: 'string', required: true, description: '要评论的笔记 ID。' },
        content: { type: 'string', required: true, description: '评论内容（非空）。' },
        target_comment_id: { type: 'string', description: '可选：要回复的评论 ID；不传表示直接评论笔记。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string; content: string; target_comment_id?: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const content = typeof args.content === 'string' ? args.content.trim() : ''
        if (content === '') throw new Error('评论内容 content 不能为空。')
        const targetCommentId = typeof args.target_comment_id === 'string' ? args.target_comment_id.trim() : ''
        const active = await requireLoggedIn()
        const result = await active.commentNote(noteId, content, targetCommentId)
        return jsonResult({
          ok: true,
          action: 'comment_note',
          noteId: result.noteId,
          commentId: result.commentId,
          targetCommentId: result.targetCommentId,
          message: targetCommentId === ''
            ? `已发表评论${result.commentId === '' ? '' : `（comment_id=${result.commentId}）`}。`
            : `已回复评论 ${targetCommentId}${result.commentId === '' ? '' : `（comment_id=${result.commentId}）`}。`,
        })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_delete_comment',
      description: '删除当前小红书账号自己发表的某条评论（需要已登录）。不可恢复；仅在用户明确要求删除并确认 note_id 与 comment_id 后调用。',
      parameters: {
        note_id: { type: 'string', required: true, description: '评论所在笔记的 ID。' },
        comment_id: { type: 'string', required: true, description: '要删除的评论 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string; comment_id: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const commentId = typeof args.comment_id === 'string' ? args.comment_id.trim() : ''
        if (commentId === '') throw new Error('评论 ID comment_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.deleteComment(noteId, commentId)
        return jsonResult({ ok: true, action: 'delete_comment', noteId: result.noteId, commentId: result.commentId, message: `已删除评论 ${result.commentId}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_like_comment',
      description: '给指定小红书评论点赞（需要已登录）。仅在用户明确要求给该评论点赞时调用。',
      parameters: {
        note_id: { type: 'string', required: true, description: '评论所在笔记的 ID。' },
        comment_id: { type: 'string', required: true, description: '要点赞的评论 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string; comment_id: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const commentId = typeof args.comment_id === 'string' ? args.comment_id.trim() : ''
        if (commentId === '') throw new Error('评论 ID comment_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.likeComment(noteId, commentId)
        return jsonResult({ ok: true, action: 'like_comment', noteId: result.noteId, commentId: result.commentId, message: `已点赞评论 ${result.commentId}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_unlike_comment',
      description: '取消对指定小红书评论的点赞（需要已登录）。仅在用户明确要求取消点赞时调用。',
      parameters: {
        note_id: { type: 'string', required: true, description: '评论所在笔记的 ID。' },
        comment_id: { type: 'string', required: true, description: '要取消点赞的评论 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string; comment_id: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const commentId = typeof args.comment_id === 'string' ? args.comment_id.trim() : ''
        if (commentId === '') throw new Error('评论 ID comment_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.unlikeComment(noteId, commentId)
        return jsonResult({ ok: true, action: 'unlike_comment', noteId: result.noteId, commentId: result.commentId, message: `已取消点赞评论 ${result.commentId}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_follow_user',
      description: '关注一个小红书用户（需要已登录）。仅在用户明确要求关注该用户时调用；不要批量关注或替用户决定。',
      parameters: {
        user_id: { type: 'string', required: true, description: '要关注的用户 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { user_id: string }) {
        const userId = typeof args.user_id === 'string' ? args.user_id.trim() : ''
        if (userId === '') throw new Error('用户 ID user_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.followUser(userId)
        return jsonResult({ ok: true, action: 'follow_user', userId: result.userId, following: true, message: `已关注用户 ${result.userId}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_unfollow_user',
      description: '取消关注一个小红书用户（需要已登录）。仅在用户明确要求取消关注时调用。',
      parameters: {
        user_id: { type: 'string', required: true, description: '要取消关注的用户 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { user_id: string }) {
        const userId = typeof args.user_id === 'string' ? args.user_id.trim() : ''
        if (userId === '') throw new Error('用户 ID user_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.unfollowUser(userId)
        return jsonResult({ ok: true, action: 'unfollow_user', userId: result.userId, following: false, message: `已取消关注用户 ${result.userId}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_publish_note',
      description: '发布一篇小红书图文笔记（仅图片；需要已登录且账号具有发布权限）。仅在用户明确要求发布并确认标题、正文、图片与可见范围后调用；默认公开发布，private=true 时私密发布。image_paths 是本机图片文件路径（JPG/JPEG/PNG，1-18 张），工具会读取并上传。',
      parameters: {
        title: { type: 'string', required: true, description: '笔记标题（必填，最多 20 个字）。' },
        desc: { type: 'string', description: '笔记正文（可选，最多 1000 个字）。' },
        image_paths: { type: 'array', required: true, items: { type: 'string' }, description: '本机图片文件路径数组（JPG/JPEG/PNG，1-18 张）。' },
        topics: { type: 'array', items: { type: 'string' }, description: '可选：话题名称数组（最多 10 个）。' },
        private: { type: 'boolean', description: '可选：是否私密发布，默认 false（公开）。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { title: string; desc?: string; image_paths: string[]; topics?: string[]; private?: boolean }) {
        const title = typeof args.title === 'string' ? args.title.trim() : ''
        if (title === '') throw new Error('笔记标题 title 不能为空。')
        if ([...title].length > 20) throw new Error('笔记标题最多 20 个字。')
        const desc = typeof args.desc === 'string' ? args.desc : ''
        if ([...desc].length > 1000) throw new Error('笔记正文最多 1000 个字。')
        const rawPaths = Array.isArray(args.image_paths) ? args.image_paths : []
        if (rawPaths.length === 0) throw new Error('image_paths 至少需要一张本地图片。')
        if (rawPaths.length > 18) throw new Error('图文笔记最多支持 18 张图片。')
        const paths: string[] = []
        for (const raw of rawPaths) {
          if (typeof raw !== 'string' || raw.trim() === '') throw new Error('image_paths 中的每一项都必须是非空图片路径。')
          paths.push(raw.trim())
        }
        let topics: string[] | undefined
        if (args.topics !== undefined) {
          if (!Array.isArray(args.topics)) throw new Error('topics 必须是话题名称数组。')
          const cleaned: string[] = []
          for (const raw of args.topics) {
            if (typeof raw !== 'string') throw new Error('topics 中的每一项都必须是字符串话题名称。')
            const name = raw.trim().replace(/^#+/u, '')
            if (name !== '' && !cleaned.includes(name)) cleaned.push(name)
          }
          if (cleaned.length > 10) throw new Error('话题数量最多 10 个。')
          topics = cleaned
        }
        if (args.private !== undefined && typeof args.private !== 'boolean') throw new Error('private 必须是布尔值。')
        const active = await requireLoggedIn()
        const images = []
        for (const path of paths) images.push(await loadImageUpload(path))
        const result = await active.publishImageNote({
          title,
          desc,
          images,
          ...topics === undefined ? {} : { topics },
          private: args.private === true,
        })
        return jsonResult({
          ok: true,
          action: 'publish_note',
          noteId: result.noteId,
          noteUrl: result.url,
          title: result.title,
          private: result.private,
          imageCount: result.imageCount,
          fileIds: result.fileIds,
          topics: result.topicNames,
          message: result.noteId === ''
            ? '发布请求已提交，但接口未返回笔记 ID；请调用 xhs_my_notes 核对发布结果，不要重复发布。'
            : `已发布图文笔记（note_id=${result.noteId}${result.private ? '，私密' : '，公开'}）。`,
        })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_my_notes',
      description: '列出当前登录账号自己发布的笔记（需要已登录）。优先调用小红书创作者平台接口；若当前登录态没有创作者平台权限或接口变更，会回退到网页版个人主页接口（source=web）。返回笔记 id、标题、类型、状态、点赞/评论/收藏/观看等数据（回退时部分字段可能缺失）以及 hasMore。',
      parameters: {
        page: { type: 'number', description: '页码，从 0 开始（默认 0）。' },
        tab: { type: 'number', description: '创作者平台列表 tab，默认 0。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { page?: number; tab?: number }) {
        const page = args.page === undefined ? 0 : Math.floor(args.page)
        if (!Number.isFinite(page) || page < 0) throw new Error('page 必须是不小于 0 的整数。')
        const tab = args.tab === undefined ? 0 : Math.floor(args.tab)
        if (!Number.isFinite(tab) || tab < 0) throw new Error('tab 必须是不小于 0 的整数。')
        const active = await requireLoggedIn()
        const result = await active.getMyNotes({ page, tab })
        return jsonResult({
          ...result,
          message: `共返回 ${String(result.notes.length)} 条笔记（来源：${result.source === 'creator' ? '创作者平台' : '网页版个人主页回退'}）。`,
        })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'xhs_delete_note',
      description: '删除当前登录账号的一篇小红书笔记（不可恢复，需要已登录且有创作者平台权限）。仅在用户明确指定 note_id 并再次确认“确认删除”后调用；删除前先用 xhs_my_notes 核对笔记归属。若接口不可用或删除未被确认，工具会明确报错而不会声称已删除。',
      parameters: {
        note_id: { type: 'string', required: true, description: '要删除的笔记 ID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { note_id: string }) {
        const noteId = typeof args.note_id === 'string' ? args.note_id.trim() : ''
        if (noteId === '') throw new Error('笔记 ID note_id 不能为空。')
        const active = await requireLoggedIn()
        const result = await active.deleteNote(noteId)
        return jsonResult({ ok: true, action: 'delete_note', noteId: result.noteId, deleted: true, message: `已删除笔记 ${result.noteId}。` })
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
