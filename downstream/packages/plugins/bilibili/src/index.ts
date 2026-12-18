/**
 * Bilibili connector plugin: QR-code login with the Bilibili app, durable
 * session storage under the DSH home, WBI-signed read and write model tools,
 * and the connect-page routes consumed by the browser section.
 * @module @sparkelf/dsh-bilibili
 */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type SettingsForms from '@deepseek-ai/dsh-settings'
import { bilibiliSkillProvider } from './skill.ts'
import { defaultSessionPath, BilibiliSessionStore, type BilibiliSession } from './session.ts'
import {
  BILIBILI_COMMENT_SORTS,
  BILIBILI_SEARCH_ORDERS,
  DEFAULT_REQUEST_DELAY_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  QR_EXPIRES_IN_SECONDS,
  BilibiliApiError,
  BilibiliClient,
  BilibiliRiskError,
  BilibiliSessionExpiredError,
  type BilibiliCommentSort,
  type BilibiliSearchOrder,
  type BilibiliSelfInfo,
} from './protocol.ts'

/** The profile entry id the settings service addresses this plugin's config by. */
export const BILIBILI_SETTINGS_NAMESPACE = 'bilibili'

const MAX_BODY_BYTES = 32 * 1024
const DISABLED_MESSAGE = '哔哩哔哩连接器已停用（enabled=false）；请在「连接器 → 哔哩哔哩」设置中开启。'
const NOT_LOGGED_IN_MESSAGE = '哔哩哔哩未登录或登录已过期；请先在「连接器 → 哔哩哔哩」页面点击「扫码登录」，或调用 bb_login_qr_create 获取登录二维码。'

/**
 * Plugin row config. Every user-editable field is volatile so the settings form
 * writes it without remounting the plugin.
 */
export interface BilibiliConfig {
  /** Master switch for model tools, QR login, and outbound requests. */
  enabled: Volatile<boolean>
  /** Session file path; empty uses `$DSH_HOME/data/bilibili/session.json`. Read at plugin start. */
  sessionPath: Volatile<string>
  /** Minimum interval between Bilibili API requests in milliseconds. */
  requestDelayMs: Volatile<number>
  /** Per-request timeout in milliseconds. */
  requestTimeoutMs: Volatile<number>
}

/** One resolved snapshot of the config, read live per operation. */
export interface ResolvedBilibiliConfig {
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

/** Login state the connector page renders. */
export interface BilibiliStatusView {
  enabled: boolean
  loggedIn: boolean
  mid: string
  nickname: string
  avatar: string
  savedAt: string
  sessionPath: string
  pendingQr: boolean
}

/** Status view extended with the result of a live verification call. */
export interface BilibiliLiveStatusView extends BilibiliStatusView {
  verified: boolean
  message?: string
}

/** One QR creation result returned to the model tool and the connect page. */
export interface BilibiliQrCreateView {
  qrUrl: string
  qrKey: string
  expiresInSeconds: number
  instructions: string
}

/** One QR poll result. */
export interface BilibiliQrPollView {
  status: 'waiting' | 'scanned' | 'confirmed' | 'expired'
  message: string
  user?: { mid: string; nickname: string; avatar: string }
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
  if (error instanceof BilibiliSessionExpiredError) return 401
  if (error instanceof BilibiliRiskError) return 429
  if (error instanceof BilibiliApiError) {
    if (error.status === 0) return 502
    if (error.status === 401) return 401
    if (error.status === 429 || error.status === 412) return 429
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

/** Read a required trimmed string argument. */
function requiredText(value: unknown, message: string): string {
  if (typeof value !== 'string') throw new Error(message)
  const text = value.trim()
  if (text === '') throw new Error(message)
  return text
}

/** Read an optional boolean argument with a default. */
function optionalBoolean(value: unknown, name: string, fallback: boolean): boolean {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new Error(`${name} 必须是布尔值。`)
  return value
}

/** Register the Bilibili connector plugin. */
export function apply(ctx: Context, config: BilibiliConfig): void {
  const overrides: Partial<ResolvedBilibiliConfig> = {}
  const resolved = (): ResolvedBilibiliConfig => ({
    enabled: config.enabled.get(),
    sessionPath: config.sessionPath.get(),
    requestDelayMs: config.requestDelayMs.get(),
    requestTimeoutMs: config.requestTimeoutMs.get(),
  })
  const current = (): ResolvedBilibiliConfig => ({ ...resolved(), ...overrides })
  const log = ctx.logger
  const store = new BilibiliSessionStore({
    path: () => {
      const configured = current().sessionPath.trim()
      return configured === '' ? defaultSessionPath() : configured
    },
  })

  const state = {
    loggedIn: false,
    mid: '',
    nickname: '',
    avatar: '',
    savedAt: '',
    pendingQr: undefined as { qrKey: string; url: string; createdAt: number } | undefined,
  }

  const createClient = (session?: BilibiliSession): BilibiliClient => new BilibiliClient({
    ...session === undefined ? {} : { cookies: session.cookies },
    requestDelayMs: current().requestDelayMs,
    timeoutMs: current().requestTimeoutMs,
  })
  let client = createClient()
  let ready: Promise<void> | undefined
  let disposed = false

  const clearState = async (clearFile: boolean): Promise<void> => {
    if (clearFile) await store.clear().catch(error => { log.warn('bilibili: session clear failed', error) })
    state.loggedIn = false
    state.mid = ''
    state.nickname = ''
    state.avatar = ''
    state.savedAt = ''
    state.pendingQr = undefined
    client = createClient()
  }

  const loadSession = async (): Promise<void> => {
    let session: BilibiliSession | undefined
    try {
      session = await store.load()
    } catch (error) {
      log.warn('bilibili: session load failed', error)
    }
    if (disposed) return
    if (session !== undefined) {
      client = createClient(session)
      state.loggedIn = true
      state.mid = session.mid
      state.nickname = session.nickname
      state.avatar = session.avatar
      state.savedAt = session.savedAt
    }
  }
  const ensureReady = (): Promise<void> => {
    ready ??= loadSession()
    return ready
  }
  void ensureReady()

  const persistConfig = async (patch: Partial<ResolvedBilibiliConfig>): Promise<void> => {
    Object.assign(overrides, patch)
    const settings = ctx.get('settings') as SettingsForms | undefined
    if (settings !== undefined) {
      try {
        await settings.mutate(BILIBILI_SETTINGS_NAMESPACE, Object.entries(patch).map(([key, value]) => ({ op: 'set' as const, path: [key], value })))
      } catch (error) {
        log.warn('bilibili: settings write failed; runtime value applied', error)
      }
    }
  }

  ctx.on('app-boot/config-reload', () => {
    const assembled = resolved()
    for (const [key, value] of Object.entries(overrides)) {
      if (assembled[key as keyof ResolvedBilibiliConfig] === value) delete overrides[key as keyof ResolvedBilibiliConfig]
    }
    client.setRequestDelayMs(current().requestDelayMs)
    client.setTimeoutMs(current().requestTimeoutMs)
  })

  const statusView = (): BilibiliStatusView => ({
    enabled: current().enabled,
    loggedIn: state.loggedIn,
    mid: state.mid,
    nickname: state.nickname,
    avatar: state.avatar,
    savedAt: state.savedAt,
    sessionPath: store.path(),
    pendingQr: state.pendingQr !== undefined,
  })

  const requireEnabled = (): void => {
    if (!current().enabled) throw new Error(DISABLED_MESSAGE)
  }

  const requireApi = async (requireLogin = false): Promise<BilibiliClient> => {
    await ensureReady()
    requireEnabled()
    if (requireLogin && !state.loggedIn) throw new Error(NOT_LOGGED_IN_MESSAGE)
    return client
  }

  /** Create a login QR code for the next login attempt. */
  const createQr = async (): Promise<BilibiliQrCreateView> => {
    await ensureReady()
    requireEnabled()
    if (state.loggedIn) throw new Error('当前已登录哔哩哔哩；如需切换账号请先退出登录。')
    const data = await client.qrGenerate()
    state.pendingQr = { qrKey: data.qrcodeKey, url: data.url, createdAt: Date.now() }
    return {
      qrUrl: data.url,
      qrKey: data.qrcodeKey,
      expiresInSeconds: QR_EXPIRES_IN_SECONDS,
      instructions: `请用哔哩哔哩 App 扫描二维码（或打开链接 ${data.url}）并在手机上确认登录；随后每 2 秒调用 bb_login_qr_poll 并传入 qr_key="${data.qrcodeKey}" 查询状态，status=confirmed 表示登录成功；二维码约 ${String(QR_EXPIRES_IN_SECONDS / 60)} 分钟内有效。`,
    }
  }

  /** Poll one QR code and persist the session once login is confirmed. */
  const pollQr = async (qrKey: string): Promise<BilibiliQrPollView> => {
    await ensureReady()
    requireEnabled()
    if (state.loggedIn) {
      return { status: 'confirmed', message: '登录成功。', user: { mid: state.mid, nickname: state.nickname, avatar: state.avatar } }
    }
    const key = qrKey.trim()
    if (key === '') throw new Error('缺少二维码参数 qr_key。')
    const result = await client.qrPoll(key)
    if (result.status === 'waiting') return { status: 'waiting', message: '等待扫码。' }
    if (result.status === 'scanned') return { status: 'scanned', message: '已扫码，请在手机上确认登录。' }
    if (result.status === 'expired') {
      state.pendingQr = undefined
      return { status: 'expired', message: '二维码已过期，请重新生成。' }
    }
    const info = await client.nav()
    if (!info.loggedIn || info.mid === '') {
      throw new Error('扫码已确认但登录态校验失败：会话 Cookie 不完整，请重新生成二维码并再次扫码。')
    }
    const session: BilibiliSession = {
      cookies: client.cookies(),
      mid: info.mid,
      nickname: info.uname,
      avatar: info.face,
      savedAt: new Date().toISOString(),
    }
    try {
      await store.save(session)
    } catch (error) {
      throw new Error(`扫码登录成功，但保存会话失败：${messageOf(error)}`)
    }
    state.loggedIn = true
    state.mid = session.mid
    state.nickname = session.nickname
    state.avatar = session.avatar
    state.savedAt = session.savedAt
    state.pendingQr = undefined
    return { status: 'confirmed', message: '登录成功。', user: { mid: session.mid, nickname: session.nickname, avatar: session.avatar } }
  }

  /** Clear the stored login and return to an empty session. */
  const logout = async (): Promise<BilibiliStatusView> => {
    await ensureReady()
    await store.clear()
    state.loggedIn = false
    state.mid = ''
    state.nickname = ''
    state.avatar = ''
    state.savedAt = ''
    state.pendingQr = undefined
    client = createClient()
    return statusView()
  }

  /** Verify the stored session live through the nav endpoint; expired sessions are cleared. */
  const liveLoginStatus = async (): Promise<BilibiliLiveStatusView> => {
    await ensureReady()
    const base = statusView()
    if (!state.loggedIn) return { ...base, verified: false }
    try {
      const info = await client.nav()
      if (!info.loggedIn) {
        await clearState(true)
        return { ...statusView(), verified: true, message: '哔哩哔哩登录已过期，请重新扫码登录。' }
      }
      state.mid = info.mid === '' ? state.mid : info.mid
      state.nickname = info.uname === '' ? state.nickname : info.uname
      state.avatar = info.face === '' ? state.avatar : info.face
      return { ...statusView(), verified: true }
    } catch (error) {
      return { ...base, verified: false, message: `状态校验失败：${messageOf(error)}` }
    }
  }

  // ---- bundled skill registration ----
  ctx.inject(['skills'], (scope) => {
    const skills = (scope as unknown as { skills?: { registerProvider: (provider: () => unknown) => unknown } }).skills
    if (skills !== undefined) skills.registerProvider(() => bilibiliSkillProvider() as never)
  })

  // ---- model-facing tools ----
  ctx.inject(['tools'], (scope) => {
    const BILIBILI_TOOL_DISCLOSURE = {
      group: 'bilibili',
      disclosure: { default: 'hidden', unlockBy: ['skill:bilibili'] },
    } as const
    const registerTool = (tool: ReturnType<typeof defineTool>): () => void => scope.tools.register({ ...tool, ...BILIBILI_TOOL_DISCLOSURE })
    const registrations: Array<() => void> = []

    registrations.push(registerTool(defineTool({
      name: 'bb_login_status',
      description: '读取哔哩哔哩连接器登录状态（启用开关、登录账号的 UID/昵称/头像、会话文件路径）。已有会话时会实时调用 nav 接口校验登录态；过期时会清除会话并如实报告未登录。停用状态下也可调用。',
      parameters: {},
      output: OPEN_OUTPUT,
      async execute() {
        return jsonResult(await liveLoginStatus())
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_login_qr_create',
      description: '创建哔哩哔哩扫码登录二维码：调用 passport 的 qrcode/generate 接口，返回要展示为二维码或可点击链接的登录链接 qrUrl、轮询密钥 qrKey 与说明。请用哔哩哔哩 App 扫码并在手机上确认，然后每约 2 秒调用 bb_login_qr_poll 并传入 qr_key 查询状态。已登录时会拒绝，需先退出登录。',
      parameters: {},
      output: OPEN_OUTPUT,
      async execute() {
        return jsonResult(await createQr())
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_login_qr_poll',
      description: '轮询 bb_login_qr_create 创建的登录二维码状态。返回 status：waiting（未扫码）、scanned（已扫码，等待手机确认）、confirmed（登录成功并已保存会话，带 user）、expired（二维码过期，需要重新生成）。传入 bb_login_qr_create 返回的 qr_key。约每 2 秒轮询一次，confirmed 或 expired 后停止。',
      parameters: {
        qr_key: { type: 'string', required: true, description: 'bb_login_qr_create 返回的 qrKey。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { qr_key: string }) {
        return jsonResult(await pollQr(requiredText(args.qr_key, '缺少二维码参数 qr_key。')))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_logout',
      description: '退出哔哩哔哩连接器登录：清除本机会话文件与内存登录态（不调用远端注销）。仅删除本连接器保存的 Cookie 会话；仅在用户明确要求退出登录时调用。',
      parameters: {},
      output: OPEN_OUTPUT,
      async execute() {
        return jsonResult(await logout())
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_search_videos',
      description: '按关键词搜索哔哩哔哩公开视频。返回紧凑视频行（bvid、aid、标题（已去除高亮标签）、作者、时长（秒）、播放、弹幕、点赞、收藏、发布时间、封面、链接），以及 total、pages、hasMore 翻页信息。order 支持 totalrank（综合，默认）、click（最多播放）、pubdate（最新发布）、dm（最多弹幕）、stow（最多收藏）、scores（最多评论）。遇到 HTTP 412 或 code -352 等风控拦截时会明确报错，请停止重试。',
      parameters: {
        keyword: { type: 'string', required: true, description: '搜索关键词。' },
        page: { type: 'number', description: '结果页码，从 1 开始（默认 1）。' },
        order: { type: 'string', description: '排序：totalrank（默认）、click、pubdate、dm、stow、scores。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { keyword: string; page?: number; order?: string }) {
        const keyword = requiredText(args.keyword, '搜索关键词 keyword 不能为空。')
        const order = args.order ?? 'totalrank'
        if (!BILIBILI_SEARCH_ORDERS.includes(order as BilibiliSearchOrder)) {
          throw new Error('order 仅支持 totalrank、click、pubdate、dm、stow、scores。')
        }
        const page = Number.isFinite(args.page) ? Math.max(1, Math.floor(args.page ?? 1)) : 1
        const active = await requireApi()
        return jsonResult(await active.searchVideos(keyword, { page, order: order as BilibiliSearchOrder }))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_get_video',
      description: '读取一个哔哩哔哩视频的详情（标题、简介、封面、UP 主、播放/弹幕/评论/收藏/投币/分享/点赞数、时长、发布时间、分P 列表与 cid、链接）。video_id 接受 BV 号（如 BV1xx411c7mD）、av 号（如 av170001）或纯数字 aid。',
      parameters: {
        video_id: { type: 'string', required: true, description: '视频标识：BV 号、av 号或纯数字 aid。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { video_id: string }) {
        const videoId = requiredText(args.video_id, '视频 ID video_id 不能为空。')
        const active = await requireApi()
        return jsonResult(await active.getVideo(videoId))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_get_comments',
      description: '读取一个哔哩哔哩视频的一页评论。返回顶层评论（rpid、作者、内容、点赞数、回复数、发布时间、IP 属地、预览子回复）以及 page、total、totalAll、hasMore。video_id 接受 BV 号、av 号或纯数字 aid；page 从 1 开始；sort 支持 time（按时间，默认）、like（按点赞数）、reply（按回复数）。',
      parameters: {
        video_id: { type: 'string', required: true, description: '视频标识：BV 号、av 号或纯数字 aid。' },
        page: { type: 'number', description: '评论页码，从 1 开始（默认 1）。' },
        sort: { type: 'string', description: '排序：time（默认）、like、reply。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { video_id: string; page?: number; sort?: string }) {
        const videoId = requiredText(args.video_id, '视频 ID video_id 不能为空。')
        const sort = args.sort ?? 'time'
        if (!BILIBILI_COMMENT_SORTS.includes(sort as BilibiliCommentSort)) {
          throw new Error('sort 仅支持 time、like、reply。')
        }
        const page = Number.isFinite(args.page) ? Math.max(1, Math.floor(args.page ?? 1)) : 1
        const active = await requireApi()
        return jsonResult(await active.getComments(videoId, { page, sort: sort as BilibiliCommentSort }))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_get_user',
      description: '读取一个哔哩哔哩用户的公开资料与关注/粉丝数（mid、昵称、头像、签名、等级、生日、认证、会员状态、关注数、粉丝数、空间链接）。mid 必须是数字 UID。',
      parameters: {
        mid: { type: 'string', required: true, description: '目标用户的数字 UID。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { mid: string }) {
        const mid = requiredText(args.mid, '用户 mid 不能为空。')
        const active = await requireApi()
        return jsonResult(await active.getUser(mid))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_get_user_videos',
      description: '读取一个哔哩哔哩用户投稿视频的一页列表（bvid、aid、标题、简介、封面、播放、弹幕、评论、收藏、时长、发布时间、链接）。mid 必须是数字 UID；page 从 1 开始（默认 1）。',
      parameters: {
        mid: { type: 'string', required: true, description: '目标用户的数字 UID。' },
        page: { type: 'number', description: '投稿页码，从 1 开始（默认 1）。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { mid: string; page?: number }) {
        const mid = requiredText(args.mid, '用户 mid 不能为空。')
        const page = Number.isFinite(args.page) ? Math.max(1, Math.floor(args.page ?? 1)) : 1
        const active = await requireApi()
        return jsonResult(await active.getUserVideos(mid, { page }))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_self_info',
      description: '读取当前登录的哔哩哔哩账号自己的信息（nav 接口：UID、昵称、头像、硬币数、B币余额、等级、节操值、会员状态）。需要已登录会话；未登录或会话过期时会明确报错并清除过期会话。',
      parameters: {},
      output: OPEN_OUTPUT,
      async execute() {
        const active = await requireApi(true)
        const info: BilibiliSelfInfo = await active.nav()
        if (!info.loggedIn || info.mid === '') {
          await clearState(true)
          throw new Error(NOT_LOGGED_IN_MESSAGE)
        }
        state.mid = info.mid
        state.nickname = info.uname === '' ? state.nickname : info.uname
        state.avatar = info.face === '' ? state.avatar : info.face
        return jsonResult({ ...info, loggedIn: true })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_list_my_favorites',
      description: '列出当前登录哔哩哔哩账号创建的收藏夹（mediaId、fid、标题、收藏数、是否默认收藏夹、是否私密）。需要已登录会话。',
      parameters: {},
      output: OPEN_OUTPUT,
      async execute() {
        const active = await requireApi(true)
        return jsonResult(await active.getMyFavoriteFolders())
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_get_favorites',
      description: '读取一个哔哩哔哩收藏夹的一页视频明细（aid、bvid、标题、简介、封面、UP 主、时长、播放、弹幕、收藏、发布时间、收藏时间、是否有效、链接）。media_id 来自 bb_list_my_favorites；page 从 1 开始（默认 1）。需要已登录会话。',
      parameters: {
        media_id: { type: 'string', required: true, description: '收藏夹 media_id（来自 bb_list_my_favorites 的 mediaId）。' },
        page: { type: 'number', description: '收藏夹内容页码，从 1 开始（默认 1）。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { media_id: string; page?: number }) {
        const mediaId = requiredText(args.media_id, '收藏夹 media_id 不能为空。')
        const page = Number.isFinite(args.page) ? Math.max(1, Math.floor(args.page ?? 1)) : 1
        const active = await requireApi(true)
        return jsonResult(await active.getFavoriteContents(mediaId, page))
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_like_video',
      description: '给哔哩哔哩视频点赞（like=true，默认）或取消点赞（like=false）。需要已登录会话。仅在用户明确要求时调用；不要批量点赞或替用户猜测喜好。',
      parameters: {
        video_id: { type: 'string', required: true, description: '视频标识：BV 号、av 号或纯数字 aid。' },
        like: { type: 'boolean', description: 'true 点赞（默认），false 取消点赞。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { video_id: string; like?: boolean }) {
        const videoId = requiredText(args.video_id, '视频 ID video_id 不能为空。')
        const like = optionalBoolean(args.like, 'like', true)
        const active = await requireApi(true)
        const result = await active.likeVideo(videoId, like)
        return jsonResult({
          ok: true,
          action: like ? 'like_video' : 'unlike_video',
          ...result,
          message: like ? `已点赞视频 ${videoId}。` : `已取消点赞视频 ${videoId}。`,
        })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_coin_video',
      description: '给哔哩哔哩视频投币（count 为 1 或 2，默认 1），可选同时点赞（like，默认 false）。需要已登录会话。仅在用户明确要求投币并确认数量后调用；不要批量投币。',
      parameters: {
        video_id: { type: 'string', required: true, description: '视频标识：BV 号、av 号或纯数字 aid。' },
        count: { type: 'number', description: '投币数量，1 或 2（默认 1）。' },
        like: { type: 'boolean', description: '是否同时点赞，默认 false。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { video_id: string; count?: number; like?: boolean }) {
        const videoId = requiredText(args.video_id, '视频 ID video_id 不能为空。')
        const count = args.count === undefined ? 1 : Math.floor(args.count)
        if (!Number.isFinite(count) || (count !== 1 && count !== 2)) throw new Error('投币数量 count 仅支持 1 或 2。')
        const like = optionalBoolean(args.like, 'like', false)
        const active = await requireApi(true)
        const result = await active.coinVideo(videoId, count, like)
        return jsonResult({
          ok: true,
          action: 'coin_video',
          ...result,
          message: `已为视频 ${videoId} 投币 ${String(count)} 枚${like ? '并点赞' : ''}。`,
        })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_favorite_video',
      description: '收藏哔哩哔哩视频（add=true，默认）到指定收藏夹 media_id，或取消收藏（add=false）。省略 media_id 时，收藏会使用账号默认收藏夹，取消收藏会在当前账号的收藏夹中查找包含该视频的收藏夹。需要已登录会话。仅在用户明确要求时调用；不要批量收藏。',
      parameters: {
        video_id: { type: 'string', required: true, description: '视频标识：BV 号、av 号或纯数字 aid。' },
        add: { type: 'boolean', description: 'true 收藏（默认），false 取消收藏。' },
        media_id: { type: 'string', description: '可选：目标收藏夹 media_id（来自 bb_list_my_favorites）。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { video_id: string; add?: boolean; media_id?: string }) {
        const videoId = requiredText(args.video_id, '视频 ID video_id 不能为空。')
        const add = optionalBoolean(args.add, 'add', true)
        let mediaId: string | undefined
        if (args.media_id !== undefined) {
          if (typeof args.media_id !== 'string') throw new Error('media_id 必须是字符串。')
          mediaId = args.media_id.trim() === '' ? undefined : args.media_id.trim()
        }
        const active = await requireApi(true)
        const result = await active.favoriteVideo(videoId, add, mediaId)
        return jsonResult({
          ok: true,
          action: add ? 'favorite_video' : 'unfavorite_video',
          ...result,
          message: add
            ? `已收藏视频 ${videoId} 到收藏夹「${result.mediaTitle}」（media_id=${result.mediaId}）。`
            : `已从收藏夹「${result.mediaTitle}」（media_id=${result.mediaId}）取消收藏视频 ${videoId}。`,
        })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_follow_user',
      description: '关注（follow=true，默认）或取消关注（follow=false）一个哔哩哔哩用户。需要已登录会话。仅在用户明确要求时调用；不要批量关注或替用户决定。',
      parameters: {
        mid: { type: 'string', required: true, description: '目标用户的数字 UID。' },
        follow: { type: 'boolean', description: 'true 关注（默认），false 取消关注。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { mid: string; follow?: boolean }) {
        const mid = requiredText(args.mid, '用户 mid 不能为空。')
        const follow = optionalBoolean(args.follow, 'follow', true)
        const active = await requireApi(true)
        const result = await active.followUser(mid, follow)
        return jsonResult({
          ok: true,
          action: follow ? 'follow_user' : 'unfollow_user',
          ...result,
          message: follow ? `已关注用户 ${mid}。` : `已取消关注用户 ${mid}。`,
        })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_comment_video',
      description: '在哔哩哔哩视频下发表评论，或传入 root/parent 回复某条评论。需要已登录会话。仅在用户明确给出评论内容并要求发表时调用；message 必须来自用户本人或经用户确认，不要代写、批量评论或重复发送。只传 parent 时视为回复该顶层评论。',
      parameters: {
        video_id: { type: 'string', required: true, description: '视频标识：BV 号、av 号或纯数字 aid。' },
        message: { type: 'string', required: true, description: '评论内容（非空，最多 1000 个字符）。' },
        root: { type: 'string', description: '可选：根评论 rpid（回复二级评论时传入）。' },
        parent: { type: 'string', description: '可选：要回复的评论 rpid。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { video_id: string; message: string; root?: string; parent?: string }) {
        const videoId = requiredText(args.video_id, '视频 ID video_id 不能为空。')
        const message = requiredText(args.message, '评论内容 message 不能为空。')
        if ([...message].length > 1000) throw new Error('评论内容最多 1000 个字符。')
        const root = args.root === undefined ? undefined : typeof args.root === 'string' ? args.root.trim() : (() => { throw new Error('root 必须是字符串。') })()
        const parent = args.parent === undefined ? undefined : typeof args.parent === 'string' ? args.parent.trim() : (() => { throw new Error('parent 必须是字符串。') })()
        const active = await requireApi(true)
        const result = await active.commentVideo(videoId, message, root, parent)
        return jsonResult({
          ok: true,
          action: 'comment_video',
          ...result,
          message: result.rpid === ''
            ? `评论已提交，但接口未返回评论 ID；请先调用 bb_get_comments 核对后再决定是否重试。`
            : `已发表评论（rpid=${result.rpid}）。`,
        })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_delete_comment',
      description: '删除当前哔哩哔哩账号自己发表的某条评论（或自己管理的评论区下的评论）。不可恢复；需要已登录。仅在用户明确要求删除并确认 video_id 与 rpid 后调用。',
      parameters: {
        video_id: { type: 'string', required: true, description: '评论所在视频的标识：BV 号、av 号或纯数字 aid。' },
        rpid: { type: 'string', required: true, description: '要删除的评论 rpid（来自 bb_get_comments）。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { video_id: string; rpid: string }) {
        const videoId = requiredText(args.video_id, '视频 ID video_id 不能为空。')
        const rpid = requiredText(args.rpid, '评论 ID rpid 不能为空。')
        const active = await requireApi(true)
        const result = await active.deleteComment(videoId, rpid)
        return jsonResult({ ok: true, action: 'delete_comment', ...result, message: `已删除评论 ${result.rpid}。` })
      },
    })))

    registrations.push(registerTool(defineTool({
      name: 'bb_like_comment',
      description: '给哔哩哔哩视频下的一条评论点赞（like=true，默认）或取消点赞（like=false）。需要已登录。仅在用户明确要求时调用。',
      parameters: {
        video_id: { type: 'string', required: true, description: '评论所在视频的标识：BV 号、av 号或纯数字 aid。' },
        rpid: { type: 'string', required: true, description: '目标评论 rpid（来自 bb_get_comments）。' },
        like: { type: 'boolean', description: 'true 点赞（默认），false 取消点赞。' },
      },
      output: OPEN_OUTPUT,
      async execute(args: { video_id: string; rpid: string; like?: boolean }) {
        const videoId = requiredText(args.video_id, '视频 ID video_id 不能为空。')
        const rpid = requiredText(args.rpid, '评论 ID rpid 不能为空。')
        const like = optionalBoolean(args.like, 'like', true)
        const active = await requireApi(true)
        const result = await active.likeComment(videoId, rpid, like)
        return jsonResult({
          ok: true,
          action: like ? 'like_comment' : 'unlike_comment',
          ...result,
          message: like ? `已点赞评论 ${result.rpid}。` : `已取消点赞评论 ${result.rpid}。`,
        })
      },
    })))

    scope.effect(() => () => {
      for (const withdraw of registrations.splice(0).reverse()) withdraw()
    }, 'dsh-bilibili: tools')
  })

  // ---- connect-page routes (authenticated by the webServer default admission) ----
  ctx.effect(() => {
    const web = (ctx as Context & { webServer: WebServerFace }).webServer
    const dispose = web.register({
      kind: 'prefix',
      path: '/api/bilibili',
      handler: (req, res) => {
        void (async () => {
          const url = new URL(String(req.url ?? ''), 'http://placeholder')
          const route = url.pathname
          const method = req.method ?? 'GET'
          if (method === 'GET' && route === '/api/bilibili/status') {
            await ensureReady()
            sendJson(res, 200, statusView())
            return
          }
          if (method === 'POST' && route === '/api/bilibili/config') {
            const body = await readBody(req)
            const patch: Partial<ResolvedBilibiliConfig> = {}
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
          if (method === 'POST' && route === '/api/bilibili/login/qr') {
            await readBody(req)
            sendJson(res, 200, await createQr())
            return
          }
          if (method === 'POST' && route === '/api/bilibili/login/qr/poll') {
            const body = await readBody(req)
            const qrKey = typeof body.qrKey === 'string' && body.qrKey !== '' ? body.qrKey : state.pendingQr?.qrKey ?? ''
            if (qrKey === '') throw new Error('缺少二维码参数 qr_key。')
            sendJson(res, 200, await pollQr(qrKey))
            return
          }
          if (method === 'POST' && route === '/api/bilibili/logout') {
            await readBody(req)
            sendJson(res, 200, await logout())
            return
          }
          sendJson(res, 404, { error: '未知的哔哩哔哩连接器路由。' })
        })().catch((error: unknown) => {
          sendJson(res, routeErrorStatus(error), { error: messageOf(error) })
        })
      },
    })
    return dispose
  }, 'dsh-bilibili: connect-page routes')

  // ---- lifecycle ----
  ctx.effect(() => () => {
    disposed = true
  }, 'dsh-bilibili: lifecycle')
}
