/**
 * Bilibili web API client: WBI request signing, browser cookie jar, QR-code
 * login, public read endpoints, session-scoped favorites, and cookie-
 * authenticated write endpoints. No browser or embedded webview is involved.
 * @module @sparkelf/dsh-bilibili/protocol
 */
import { createHash } from 'node:crypto'

/** Desktop Chrome user agent sent with every request. */
export const BILIBILI_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'

/** Host of the main Bilibili web API. */
export const BILIBILI_API_HOST = 'https://api.bilibili.com'

/** Host of the Bilibili passport (QR login) API. */
export const BILIBILI_PASSPORT_HOST = 'https://passport.bilibili.com'

/** Public web origin used as Referer/Origin. */
export const BILIBILI_WEB_HOST = 'https://www.bilibili.com'

/** Default minimum interval between requests in milliseconds. */
export const DEFAULT_REQUEST_DELAY_MS = 1200

/** Default per-request timeout in milliseconds. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 20000

/** Lifetime of one login QR code in seconds (passport 密钥超时). */
export const QR_EXPIRES_IN_SECONDS = 180

/** Search result ordering accepted by {@link BilibiliClient.searchVideos}. */
export type BilibiliSearchOrder = 'totalrank' | 'click' | 'pubdate' | 'dm' | 'stow' | 'scores'

/** Supported search ordering values. */
export const BILIBILI_SEARCH_ORDERS: readonly BilibiliSearchOrder[] = ['totalrank', 'click', 'pubdate', 'dm', 'stow', 'scores']

/** Comment ordering accepted by {@link BilibiliClient.getComments}. */
export type BilibiliCommentSort = 'time' | 'like' | 'reply'

/** Supported comment ordering values. */
export const BILIBILI_COMMENT_SORTS: readonly BilibiliCommentSort[] = ['time', 'like', 'reply']

/** Decoded JSON object returned by an API endpoint. */
export type BilibiliJson = Record<string, unknown>

/** One compact video row returned by keyword search. */
export interface BilibiliSearchVideo {
  bvid: string
  aid: string
  title: string
  author: string
  mid: string
  duration: number
  play: number
  danmaku: number
  like: number
  favorites: number
  pubdate: number
  cover: string
  url: string
  description: string
  typename: string
}

/** One page of keyword search results. */
export interface BilibiliSearchResult {
  keyword: string
  page: number
  pageSize: number
  total: number
  pages: number
  hasMore: boolean
  items: BilibiliSearchVideo[]
}

/** Video uploader identity. */
export interface BilibiliVideoOwner {
  mid: string
  name: string
  face: string
}

/** Engagement counters for one video. */
export interface BilibiliVideoStats {
  view: number
  danmaku: number
  reply: number
  favorite: number
  coin: number
  share: number
  like: number
}

/** One video part (分P). */
export interface BilibiliVideoPage {
  cid: string
  page: number
  part: string
  duration: number
}

/** Full detail of one video. */
export interface BilibiliVideoDetail {
  bvid: string
  aid: string
  title: string
  desc: string
  cover: string
  duration: number
  pubdate: number
  ctime: number
  owner: BilibiliVideoOwner
  stats: BilibiliVideoStats
  cid: string
  videos: number
  tname: string
  pages: BilibiliVideoPage[]
  url: string
}

/** Comment author identity. */
export interface BilibiliCommentAuthor {
  mid: string
  uname: string
  face: string
}

/** One reply preview under a top-level comment. */
export interface BilibiliSubComment {
  rpid: string
  author: BilibiliCommentAuthor
  message: string
  like: number
  ctime: number
}

/** One top-level comment with its preview replies. */
export interface BilibiliComment extends BilibiliSubComment {
  replyCount: number
  root: string
  parent: string
  location: string
  subReplies: BilibiliSubComment[]
}

/** One page of comments for a video. */
export interface BilibiliCommentsResult {
  aid: string
  bvid: string
  page: number
  pageSize: number
  total: number
  totalAll: number
  hasMore: boolean
  comments: BilibiliComment[]
}

/** Public profile of one Bilibili user. */
export interface BilibiliUserProfile {
  mid: string
  name: string
  sex: string
  face: string
  sign: string
  level: number
  birthday: string
  official: { role: number; title: string; desc: string; type: number }
  vip: { status: number; type: number; label: string }
  following: number
  follower: number
  url: string
}

/** One video row from a user's space. */
export interface BilibiliUserVideo {
  bvid: string
  aid: string
  title: string
  desc: string
  cover: string
  author: string
  duration: number
  play: number
  danmaku: number
  comment: number
  favorites: number
  pubdate: number
  url: string
}

/** One page of a user's posted videos. */
export interface BilibiliUserVideosResult {
  mid: string
  page: number
  pageSize: number
  total: number
  hasMore: boolean
  items: BilibiliUserVideo[]
}

/** Logged-in account identity and counters from the nav endpoint. */
export interface BilibiliSelfInfo {
  loggedIn: boolean
  mid: string
  uname: string
  face: string
  coins: number
  bcoinBalance: number
  level: number
  moral: number
  vipStatus: number
  vipType: number
  vipLabel: string
}

/** One created favorite folder. */
export interface BilibiliFavoriteFolder {
  mediaId: string
  fid: string
  mid: string
  title: string
  mediaCount: number
  attr: number
  isDefault: boolean
  isPrivate: boolean
}

/** One resource row inside a favorite folder. */
export interface BilibiliFavoriteVideo {
  aid: string
  bvid: string
  title: string
  desc: string
  cover: string
  author: string
  authorMid: string
  duration: number
  play: number
  danmaku: number
  favorites: number
  pubdate: number
  favTime: number
  available: boolean
  url: string
}

/** One page of favorite-folder contents. */
export interface BilibiliFavoriteContentsResult {
  mediaId: string
  title: string
  page: number
  pageSize: number
  total: number
  hasMore: boolean
  items: BilibiliFavoriteVideo[]
}

/** One generated login QR code. */
export interface BilibiliQrCreate {
  url: string
  qrcodeKey: string
}

/** One QR-code polling result. */
export interface BilibiliQrPoll {
  status: 'waiting' | 'scanned' | 'confirmed' | 'expired'
  message: string
  refreshToken?: string
  timestamp?: number
}

/** A structured Bilibili API failure with the HTTP status and envelope code. */
export class BilibiliApiError extends Error {
  readonly status: number
  readonly code: number
  readonly details: BilibiliJson

  constructor(message: string, options: { status?: number; code?: number; details?: BilibiliJson; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'BilibiliApiError'
    this.status = options.status ?? 0
    this.code = options.code ?? 0
    this.details = options.details ?? {}
  }
}

/** The stored login cookie is missing, expired, or rejected with code -101. */
export class BilibiliSessionExpiredError extends BilibiliApiError {
  constructor(message: string, options: { status?: number; code?: number; details?: BilibiliJson } = {}) {
    super(message, options)
    this.name = 'BilibiliSessionExpiredError'
  }
}

/** The session lacks or carries a rejected `bili_jct` CSRF token (code -111). */
export class BilibiliCsrfError extends BilibiliApiError {
  constructor(message: string, options: { status?: number; code?: number; details?: BilibiliJson } = {}) {
    super(message, options)
    this.name = 'BilibiliCsrfError'
  }
}

/** Risk control or anti-bot rejection: HTTP 412, code -412/-352, HTTP 429, or code -509. */
export class BilibiliRiskError extends BilibiliApiError {
  constructor(message: string, options: { status?: number; code?: number; details?: BilibiliJson } = {}) {
    super(message, options)
    this.name = 'BilibiliRiskError'
  }
}

/** WBI signature rejection (`-352` or `v_voucher`); retried once with fresh keys. */
export class BilibiliSignatureError extends BilibiliRiskError {
  constructor(message: string, options: { status?: number; code?: number; details?: BilibiliJson } = {}) {
    super(message, options)
    this.name = 'BilibiliSignatureError'
  }
}

const MIXIN_KEY_ENC_TAB: readonly number[] = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
]

const WBI_KEY_TTL_MS = 6 * 60 * 60 * 1000

const LOGIN_COOKIE_NAMES: readonly string[] = [
  'SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid', 'buvid3', 'buvid4', 'b_nut',
]

const SEARCH_ORDERS: ReadonlySet<string> = new Set(BILIBILI_SEARCH_ORDERS)
const COMMENT_SORT_VALUES: Readonly<Record<BilibiliCommentSort, number>> = { time: 0, like: 1, reply: 2 }

const CODE_DESCRIPTIONS: Readonly<Record<number, string>> = {
  [-102]: '账号被封停',
  [-400]: '请求参数错误',
  [-403]: '访问权限不足',
  [-404]: '内容不存在',
  [-509]: '操作过于频繁，请稍后再试',
  [-104]: '硬币不足',
  10003: '不存在该稿件',
  11010: '内容不存在',
  11201: '已经收藏过了',
  11202: '已经取消收藏了',
  11203: '达到收藏上限',
  12001: '已经存在评论主题',
  12002: '评论区已关闭',
  12003: '禁止回复',
  12004: '禁止操作赞或踩',
  12006: '没有该评论',
  12009: '评论主体类型不合法',
  12011: '不合法的赞或踩',
  12015: '需要评论验证码，当前连接器不支持自动完成验证码，请稍后再试或到网页端操作',
  12016: '评论内容包含敏感信息',
  12022: '评论已经被删除了',
  12025: '评论字数过多',
  12035: '该账号被 UP 主列入评论黑名单',
  12045: '购买后即可发表评论',
  12051: '重复评论，请勿刷屏',
  12052: '评论区已关闭',
  22001: '不能关注自己',
  22002: '已经关注该用户',
  22003: '尚未关注该用户',
  22115: '用户已设置隐私，无法查看',
  22118: '由于该用户隐私设置，粉丝列表不可见',
  34002: '不能给自己投币',
  34003: '非法的投币数量',
  34004: '投币间隔太短，请稍后再试',
  34005: '超过投币上限',
  65004: '取消点赞失败（可能尚未点赞）',
  65006: '重复点赞（已经点过赞）',
  72010017: '参数错误',
}

/** Narrow an unknown JSON value to a record. */
function asRecord(value: unknown): BilibiliJson | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as BilibiliJson
}

/** Read a finite number from an unknown value, defaulting to `fallback`. */
function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback
}

/** Read a string (or finite number rendered as text) from an unknown value. */
function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

/** Read a boolean flag that Bilibili may encode as number or string. */
function flag(value: unknown): boolean {
  return value === true || value === 1 || value === '1'
}

/** Clamp a page-like number into `[min, max]`. */
function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

/** Decode the small set of HTML entities that appear in search titles and descriptions. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp);/g, (match, entity: string) => {
    if (entity === 'amp') return '&'
    if (entity === 'lt') return '<'
    if (entity === 'gt') return '>'
    if (entity === 'quot') return '"'
    if (entity === 'apos') return "'"
    if (entity === 'nbsp') return ' '
    const code = entity.startsWith('#x') ? Number.parseInt(entity.slice(2), 16) : entity.startsWith('#') ? Number.parseInt(entity.slice(1), 10) : Number.NaN
    return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match
  })
}

/**
 * Strip HTML tags (search titles wrap matches in `<em class="keyword">`) and
 * decode entities.
 * @param text - raw title or description text.
 * @returns plain text.
 */
export function cleanHtmlText(text: string): string {
  return decodeEntities(text.replace(/<[^>]*>/g, '')).trim()
}

/**
 * Normalize a Bilibili image URL to HTTPS.
 * @param value - URL from an API row, possibly protocol-relative or `http://`.
 * @returns an HTTPS URL, or an empty string.
 */
export function normalizeImageUrl(value: unknown): string {
  const text = str(value).trim()
  if (text === '') return ''
  if (text.startsWith('//')) return `https:${text}`
  if (text.startsWith('http://')) return `https://${text.slice('http://'.length)}`
  return text
}

/**
 * Parse a Bilibili duration (seconds number or `mm:ss` / `hh:mm:ss` text).
 * @param value - raw duration value.
 * @returns duration in seconds.
 */
export function parseDuration(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.floor(value))
  const text = str(value).trim()
  if (text === '') return 0
  if (/^\d+$/.test(text)) return Number(text)
  const parts = text.split(':').map(part => Number(part))
  if (parts.some(part => !Number.isFinite(part))) return 0
  return parts.reduce((total, part) => total * 60 + part, 0)
}

/**
 * Parse a video identifier accepted by the connector tools.
 * @param raw - BV号、av号或纯数字 aid。
 * @returns either `{ bvid }` or `{ aid }`.
 */
export function parseVideoIdentifier(raw: string): { bvid?: string; aid?: string } {
  const value = raw.trim()
  if (/^BV[0-9A-Za-z]{8,}$/.test(value)) return { bvid: value }
  if (/^av\d+$/i.test(value)) return { aid: value.slice(2) }
  if (/^\d+$/.test(value)) return { aid: value }
  throw new Error(`无效的视频 ID「${raw}」：请传入 BV 号（如 BV1xx411c7mD）、av 号（如 av170001）或纯数字 aid。`)
}

/** Validate a numeric user mid. */
function normalizeMid(mid: string, label = '用户 mid'): string {
  const clean = mid.trim()
  if (!/^\d+$/.test(clean)) throw new Error(`${label} 必须是数字 UID。`)
  return clean
}

/** Validate a numeric comment rpid. */
function normalizeReplyId(rpid: string, label = '评论 ID rpid'): string {
  const clean = rpid.trim()
  if (!/^\d+$/.test(clean)) throw new Error(`${label} 必须是数字。`)
  return clean
}

/**
 * Compute the WBI mixin key by reordering `imgKey + subKey` with the published table.
 * @param imgKey - `wbi_img.img_url` file name without extension.
 * @param subKey - `wbi_img.sub_url` file name without extension.
 * @returns the first 32 characters of the reordered key.
 */
export function wbiMixinKey(imgKey: string, subKey: string): string {
  const raw = imgKey + subKey
  return MIXIN_KEY_ENC_TAB.map(index => raw[index] ?? '').join('').slice(0, 32)
}

/**
 * Extract the WBI key from a `wbi_img` URL.
 * @param url - `img_url` or `sub_url` value.
 * @returns the file name without extension, or an empty string.
 */
export function extractWbiKey(url: string): string {
  const trimmed = url.trim()
  if (trimmed === '') return ''
  const base = trimmed.split('/').pop() ?? ''
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}

/**
 * Build the signed WBI query string (`wts` plus `w_rid`).
 * @param params - request parameters excluding `wts` and `w_rid`.
 * @param imgKey - WBI image key.
 * @param subKey - WBI sub key.
 * @param wts - Unix timestamp in seconds (injected in tests).
 * @returns the canonical query string with `w_rid`.
 */
export function wbiSignedQuery(params: Readonly<Record<string, string>>, imgKey: string, subKey: string, wts: number): string {
  const mixin = wbiMixinKey(imgKey, subKey)
  const signed: Record<string, string> = { ...params, wts: String(wts) }
  const query = Object.keys(signed).sort().map((key) => {
    const value = String(signed[key] ?? '').replace(/[!'()*]/g, '')
    return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`
  }).join('&')
  const wRid = createHash('md5').update(query + mixin, 'utf8').digest('hex')
  return `${query}&w_rid=${wRid}`
}

/** Options for {@link BilibiliClient}. */
export interface BilibiliClientOptions {
  /** Cookies from a persisted session. */
  cookies?: Readonly<Record<string, string>>
  /** Minimum interval between API requests in milliseconds. */
  requestDelayMs?: number
  /** Per-request timeout in milliseconds. */
  timeoutMs?: number
  /** Fetch implementation; defaults to `globalThis.fetch` at call time. */
  fetch?: typeof fetch
  /** Sleep implementation used by throttling. */
  sleep?: (ms: number) => Promise<void>
  /** Clock returning epoch milliseconds; defaults to `Date.now`. */
  now?: () => number
  /** User agent sent with every request. */
  userAgent?: string
}

/** Signed Bilibili web client. */
export class BilibiliClient {
  private readonly options: BilibiliClientOptions
  private readonly userAgent: string
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number
  private jar: Record<string, string>
  private requestDelayMs: number
  private timeoutMs: number
  private lastRequestAt = 0
  private wbiKeys: { imgKey: string; subKey: string; fetchedAt: number } | undefined
  private fingerprintAttempted = false

  /**
   * Create a client around a cookie jar.
   * @param options - client configuration, cookie jar, and injectable transport hooks.
   */
  constructor(options: BilibiliClientOptions = {}) {
    this.options = options
    this.userAgent = options.userAgent ?? BILIBILI_USER_AGENT
    this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
    this.now = options.now ?? (() => Date.now())
    this.requestDelayMs = Math.max(0, options.requestDelayMs ?? DEFAULT_REQUEST_DELAY_MS)
    this.timeoutMs = Math.max(1000, options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS)
    this.jar = {}
    if (options.cookies !== undefined) this.setCookies(options.cookies)
  }

  /** Snapshot of the current cookie jar. */
  cookies(): Record<string, string> {
    return { ...this.jar }
  }

  /** Merge cookies into the jar; empty values remove the cookie. */
  setCookies(cookies: Readonly<Record<string, string>>): void {
    for (const [name, value] of Object.entries(cookies)) {
      if (name === '') continue
      if (value === '') delete this.jar[name]
      else this.jar[name] = value
    }
  }

  /** Whether the jar carries a login cookie (`SESSDATA`). */
  hasLoginCookie(): boolean {
    return (this.jar.SESSDATA ?? '') !== ''
  }

  /** Change the minimum request interval used by later requests. */
  setRequestDelayMs(ms: number): void {
    this.requestDelayMs = Math.max(0, ms)
  }

  /** Change the per-request timeout used by later requests. */
  setTimeoutMs(ms: number): void {
    this.timeoutMs = Math.max(1000, ms)
  }

  /** Build the Cookie header from the jar. */
  private cookieHeader(): string {
    return Object.entries(this.jar).filter(([, value]) => value !== '').map(([name, value]) => `${name}=${value}`).join('; ')
  }

  /** Merge every `Set-Cookie` response header into the jar. */
  private mergeSetCookies(headers: Headers): void {
    const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie
    const list = typeof getSetCookie === 'function' ? getSetCookie.call(headers) : []
    for (const line of list) {
      const first = line.split(';', 1)[0] ?? ''
      const index = first.indexOf('=')
      if (index <= 0) continue
      const name = first.slice(0, index).trim()
      const value = first.slice(index + 1).trim()
      if (name === '') continue
      if (value === '') delete this.jar[name]
      else this.jar[name] = value
    }
  }

  /** Apply the request throttle before sending. */
  private async throttle(): Promise<void> {
    const delay = this.requestDelayMs
    if (delay <= 0) {
      this.lastRequestAt = this.now()
      return
    }
    const now = this.now()
    const wait = this.lastRequestAt === 0 ? 0 : this.lastRequestAt + delay - now
    if (wait > 0) await this.sleep(wait)
    this.lastRequestAt = this.now()
  }

  /** Map one non-zero envelope code to a typed error. */
  private errorFor(record: BilibiliJson, status: number): BilibiliApiError {
    const code = num(record.code)
    const message = str(record.message)
    const suffix = message === '' || message === '0' ? '' : `：${message}`
    if (code === -101) {
      return new BilibiliSessionExpiredError('哔哩哔哩未登录或登录已过期（code -101）；请先在「连接器 → 哔哩哔哩」页面扫码登录，或调用 bb_login_qr_create 获取登录二维码。', { status, code, details: record })
    }
    if (code === -111) {
      return new BilibiliCsrfError('哔哩哔哩 CSRF 校验失败（code -111）：登录会话中的 bili_jct 缺失、不匹配或已过期，请退出后重新扫码登录。', { status, code, details: record })
    }
    if (code === -352) {
      return new BilibiliSignatureError('哔哩哔哩风控签名校验未通过（code -352）：当前请求签名未被接受，请稍后再试；如持续出现请检查登录会话或更新连接器。', { status, code, details: record })
    }
    if (code === -412 || code === -509) {
      return new BilibiliRiskError(`哔哩哔哩风控拦截（code ${String(code)}）${suffix}：请求被拒绝，请降低频率、稍后再试，不要继续重试。`, { status, code, details: record })
    }
    const description = CODE_DESCRIPTIONS[code]
    return new BilibiliApiError(`哔哩哔哩接口返回错误（code=${String(code)}）${description === undefined ? '' : description}${suffix}`, { status, code, details: record })
  }

  /** Send one HTTP request and return the parsed JSON envelope plus HTTP status. */
  private async execute(request: {
    host: string
    path: string
    query?: string
    method: 'GET' | 'POST'
    form?: Record<string, string>
  }): Promise<{ record: BilibiliJson; status: number }> {
    await this.throttle()
    const url = `${request.host}${request.path}${request.query === undefined || request.query === '' ? '' : `?${request.query}`}`
    const headers: Record<string, string> = {
      accept: 'application/json, text/plain, */*',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      referer: `${BILIBILI_WEB_HOST}/`,
      'user-agent': this.userAgent,
    }
    if (request.method === 'POST') {
      headers.origin = BILIBILI_WEB_HOST
      headers['content-type'] = 'application/x-www-form-urlencoded'
    }
    const cookie = this.cookieHeader()
    if (cookie !== '') headers.cookie = cookie
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, this.timeoutMs)
    let response: Response
    try {
      const fetchImpl = this.options.fetch ?? globalThis.fetch
      response = await fetchImpl(url, {
        method: request.method,
        headers,
        ...(request.method === 'POST' ? { body: new URLSearchParams(request.form ?? {}).toString() } : {}),
        signal: controller.signal,
      })
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError'
      throw new BilibiliApiError(aborted ? `哔哩哔哩请求超时（${this.timeoutMs}ms）。` : '哔哩哔哩请求失败：网络错误或超时。', { status: 0, cause: error })
    } finally {
      clearTimeout(timer)
    }
    this.mergeSetCookies(response.headers)
    const status = response.status
    const text = await response.text()
    if (status === 412) {
      const sample = text.trim().slice(0, 120)
      throw new BilibiliRiskError(`哔哩哔哩风控拦截（HTTP 412）${sample === '' ? '' : `：${sample}`}。请求被拒绝，请降低频率、稍后再试，不要继续重试。`, { status })
    }
    if (status === 429) {
      throw new BilibiliRiskError('哔哩哔哩接口请求过于频繁（HTTP 429），请降低频率后稍后再试。', { status })
    }
    let parsed: unknown
    let parsedOk = false
    if (text.trim() !== '') {
      try {
        parsed = JSON.parse(text) as unknown
        parsedOk = true
      } catch {
        // Non-JSON bodies are mapped below using the HTTP status.
        parsedOk = false
      }
    }
    if (status >= 400) {
      const record = parsedOk ? asRecord(parsed) : undefined
      if (record !== undefined && num(record.code) !== 0) throw this.errorFor(record, status)
      throw new BilibiliApiError(`哔哩哔哩接口返回错误（HTTP ${String(status)}）${text.trim() === '' ? '' : `：${text.trim().slice(0, 160)}`}`, { status })
    }
    if (!parsedOk) {
      throw new BilibiliRiskError(`哔哩哔哩接口返回了空响应或非 JSON 响应（HTTP ${String(status)}）：可能触发了风控或需要人机验证，请稍后再试。`, { status })
    }
    const record = asRecord(parsed)
    if (record === undefined) throw new BilibiliApiError('哔哩哔哩接口返回了非对象响应。', { status })
    return { record, status }
  }

  /** Send one request and check the envelope `code`. */
  private async callJson(path: string, options: {
    host?: string
    params?: Record<string, string>
    query?: string
    method?: 'GET' | 'POST'
    form?: Record<string, string>
    allowCode?: (code: number) => boolean
  } = {}): Promise<BilibiliJson> {
    const method = options.method ?? 'GET'
    const query = options.query ?? (method === 'GET' && options.params !== undefined ? new URLSearchParams(options.params).toString() : undefined)
    const { record, status } = await this.execute({
      host: options.host ?? BILIBILI_API_HOST,
      path,
      ...query === undefined ? {} : { query },
      method,
      ...options.form === undefined ? {} : { form: options.form },
    })
    const code = num(record.code)
    if (code !== 0 && !(options.allowCode?.(code) ?? false)) throw this.errorFor(record, status)
    const data = asRecord(record.data)
    if (code === 0 && data !== undefined && str(data.v_voucher) !== '') {
      throw new BilibiliSignatureError('哔哩哔哩 WBI 签名校验未通过（接口返回 v_voucher）：正在刷新密钥重试。', { status, code, details: record })
    }
    return record
  }

  /** Send one non-WBI JSON request, optionally preparing browser fingerprint cookies first. */
  private async requestJson(path: string, options: {
    method?: 'GET' | 'POST'
    params?: Record<string, string>
    body?: Record<string, string>
    fingerprint?: boolean
  } = {}): Promise<BilibiliJson> {
    if (options.fingerprint === true) await this.ensureFingerprint()
    return this.callJson(path, {
      ...options.method === undefined ? {} : { method: options.method },
      ...options.params === undefined ? {} : { params: options.params },
      ...options.body === undefined ? {} : { form: options.body },
    })
  }

  /** Populate `buvid3`/`buvid4`/`b_nut` once so search and write endpoints pass basic risk checks. */
  private async ensureFingerprint(): Promise<void> {
    if ((this.jar.buvid3 ?? '') !== '') return
    if (this.fingerprintAttempted) return
    this.fingerprintAttempted = true
    try {
      const record = await this.callJson('/x/frontend/finger/spi', { allowCode: () => true })
      const data = asRecord(record.data)
      const buvid3 = str(data?.b_3)
      const buvid4 = str(data?.b_4)
      if (buvid3 !== '') this.setCookies({ buvid3 })
      if (buvid4 !== '') this.setCookies({ buvid4 })
      if ((this.jar.b_nut ?? '') === '') this.setCookies({ b_nut: String(Math.floor(this.now() / 1000)) })
    } catch {
      // Fingerprint cookies only improve risk-control acceptance; the remaining browser headers and cookies are still sent.
    }
  }

  /** Cache WBI keys from a nav response when present. */
  private rememberWbiKeys(data: BilibiliJson): void {
    const wbi = asRecord(data.wbi_img)
    const imgKey = extractWbiKey(str(wbi?.img_url))
    const subKey = extractWbiKey(str(wbi?.sub_url))
    if (imgKey !== '' && subKey !== '') this.wbiKeys = { imgKey, subKey, fetchedAt: this.now() }
  }

  /** Fetch and cache the daily WBI signing keys from nav. */
  private async ensureWbiKeys(force = false): Promise<{ imgKey: string; subKey: string; fetchedAt: number }> {
    if (!force && this.wbiKeys !== undefined && this.now() - this.wbiKeys.fetchedAt < WBI_KEY_TTL_MS) return this.wbiKeys
    const record = await this.callJson('/x/web-interface/nav', { allowCode: code => code === 0 || code === -101 })
    const data = asRecord(record.data) ?? {}
    const wbi = asRecord(data.wbi_img)
    const imgKey = extractWbiKey(str(wbi?.img_url))
    const subKey = extractWbiKey(str(wbi?.sub_url))
    if (imgKey === '' || subKey === '') {
      throw new BilibiliApiError('无法从哔哩哔哩 nav 接口获取 WBI 签名密钥（wbi_img 字段缺失）。', { status: 200, code: num(record.code), details: record })
    }
    this.wbiKeys = { imgKey, subKey, fetchedAt: this.now() }
    return this.wbiKeys
  }

  /** Send one WBI-signed GET request; retries once with refreshed keys on `-352`/`v_voucher`. */
  private async requestWbi(path: string, params: Record<string, string>): Promise<BilibiliJson> {
    await this.ensureFingerprint()
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const keys = await this.ensureWbiKeys(attempt > 0)
      const query = wbiSignedQuery(params, keys.imgKey, keys.subKey, Math.floor(this.now() / 1000))
      try {
        return await this.callJson(path, { query })
      } catch (error) {
        if (attempt === 0 && error instanceof BilibiliSignatureError) continue
        throw error
      }
    }
    throw new BilibiliSignatureError('哔哩哔哩 WBI 签名校验未通过（重试后仍被拒绝），请稍后再试。')
  }

  /** Read the login status and profile through the nav endpoint. */
  async nav(): Promise<BilibiliSelfInfo> {
    const record = await this.callJson('/x/web-interface/nav', { allowCode: code => code === 0 || code === -101 })
    const data = asRecord(record.data) ?? {}
    this.rememberWbiKeys(data)
    const loggedIn = num(record.code) === 0 && flag(data.isLogin)
    if (!loggedIn) {
      return { loggedIn: false, mid: '', uname: '', face: '', coins: 0, bcoinBalance: 0, level: 0, moral: 0, vipStatus: 0, vipType: 0, vipLabel: '' }
    }
    const levelInfo = asRecord(data.level_info)
    const vipLabel = asRecord(data.vip_label)
    const wallet = asRecord(data.wallet)
    return {
      loggedIn: true,
      mid: str(data.mid),
      uname: str(data.uname),
      face: normalizeImageUrl(data.face),
      coins: num(data.money),
      bcoinBalance: num(wallet?.bcoin_balance),
      level: num(levelInfo?.current_level),
      moral: num(data.moral),
      vipStatus: num(data.vipStatus),
      vipType: num(data.vipType),
      vipLabel: str(vipLabel?.text),
    }
  }

  /**
   * Request a login QR code from the passport service.
   * @returns the login URL to render as a QR code plus its polling key.
   */
  async qrGenerate(): Promise<BilibiliQrCreate> {
    const record = await this.callJson('/x/passport-login/web/qrcode/generate', { host: BILIBILI_PASSPORT_HOST })
    const data = asRecord(record.data) ?? {}
    const url = str(data.url)
    const qrcodeKey = str(data.qrcode_key)
    if (url === '' || qrcodeKey === '') {
      throw new BilibiliApiError('哔哩哔哩二维码接口没有返回有效的登录链接或 qrcode_key。', { status: 200, code: num(record.code), details: record })
    }
    return { url, qrcodeKey }
  }

  /**
   * Poll one login QR code. On confirmation, cookies from `Set-Cookie` and the
   * cross-domain login URL are merged into the jar.
   * @param qrcodeKey - key from {@link qrGenerate}.
   * @returns the normalized QR status.
   */
  async qrPoll(qrcodeKey: string): Promise<BilibiliQrPoll> {
    const clean = qrcodeKey.trim()
    if (clean === '') throw new Error('缺少二维码参数 qrcode_key。')
    const record = await this.callJson('/x/passport-login/web/qrcode/poll', {
      host: BILIBILI_PASSPORT_HOST,
      params: { qrcode_key: clean },
    })
    const data = asRecord(record.data) ?? {}
    const statusCode = num(data.code)
    const message = str(data.message)
    if (statusCode === 86101) return { status: 'waiting', message: message === '' ? '未扫码' : message }
    if (statusCode === 86090) return { status: 'scanned', message: message === '' ? '已扫码，请在手机上确认登录' : message }
    if (statusCode === 86038) return { status: 'expired', message: message === '' ? '二维码已失效' : message }
    if (statusCode !== 0) {
      throw new BilibiliApiError(`哔哩哔哩扫码状态未知（code=${String(statusCode)}）${message === '' ? '' : `：${message}`}；请重新生成二维码。`, { status: 200, code: statusCode, details: data })
    }
    const loginUrl = str(data.url)
    if (loginUrl !== '') {
      try {
        const url = new URL(loginUrl)
        const cookies: Record<string, string> = {}
        for (const name of LOGIN_COOKIE_NAMES) {
          const value = url.searchParams.get(name)
          if (value !== null && value !== '') cookies[name] = value
        }
        this.setCookies(cookies)
      } catch {
        // A malformed cross-domain URL is ignored: the Set-Cookie headers already merged.
      }
    }
    return {
      status: 'confirmed',
      message: message === '' ? '登录成功' : message,
      ...str(data.refresh_token) === '' ? {} : { refreshToken: str(data.refresh_token) },
      ...num(data.timestamp) === 0 ? {} : { timestamp: num(data.timestamp) },
    }
  }

  /**
   * Search public videos by keyword through the WBI-signed search API.
   * @param keyword - search keyword.
   * @param options - page (1-based) and sort order.
   * @returns compact rows plus paging metadata.
   */
  async searchVideos(keyword: string, options: { page?: number; order?: BilibiliSearchOrder } = {}): Promise<BilibiliSearchResult> {
    const clean = keyword.trim()
    if (clean === '') throw new Error('搜索关键词 keyword 不能为空。')
    const page = clampInt(options.page, 1, 50, 1)
    const order = options.order ?? 'totalrank'
    if (!SEARCH_ORDERS.has(order)) throw new Error('order 仅支持 totalrank、click、pubdate、dm、stow、scores。')
    const record = await this.requestWbi('/x/web-interface/wbi/search/type', {
      search_type: 'video',
      keyword: clean,
      order,
      page: String(page),
    })
    const data = asRecord(record.data) ?? {}
    const raw = Array.isArray(data.result) ? data.result : []
    const items: BilibiliSearchVideo[] = []
    for (const entry of raw) {
      const row = asRecord(entry)
      if (row === undefined) continue
      const aid = str(row.aid) || str(row.id)
      const bvid = str(row.bvid)
      if (aid === '' && bvid === '') continue
      items.push({
        bvid,
        aid,
        title: cleanHtmlText(str(row.title)),
        author: str(row.author),
        mid: str(row.mid),
        duration: parseDuration(row.duration),
        play: num(row.play),
        danmaku: num(row.video_review ?? row.danmaku),
        like: num(row.like),
        favorites: num(row.favorites),
        pubdate: num(row.pubdate),
        cover: normalizeImageUrl(row.pic),
        url: videoUrl(bvid, aid),
        description: str(row.description),
        typename: str(row.typename),
      })
    }
    const pages = num(data.numPages)
    const total = num(data.numResults)
    return {
      keyword: clean,
      page,
      pageSize: num(data.pagesize, 20),
      total,
      pages,
      hasMore: page < pages,
      items,
    }
  }

  /**
   * Resolve a video reference (BV号、av号或 aid) to its aid, fetching view when needed.
   * @param videoId - BV号、av号或纯数字 aid。
   * @returns aid and bvid when known.
   */
  async resolveAid(videoId: string): Promise<{ aid: string; bvid: string }> {
    const parsed = parseVideoIdentifier(videoId)
    if (parsed.aid !== undefined) return { aid: parsed.aid, bvid: parsed.bvid ?? '' }
    const record = await this.requestJson('/x/web-interface/view', { params: { bvid: parsed.bvid ?? '' }, fingerprint: true })
    const data = asRecord(record.data)
    const aid = str(data?.aid)
    const bvid = str(data?.bvid) || parsed.bvid || ''
    if (aid === '') throw new Error(`没有找到视频 ${videoId} 的详情（接口返回了空数据）。`)
    return { aid, bvid }
  }

  /**
   * Read one video's full detail through the view endpoint.
   * @param videoId - BV号、av号或纯数字 aid。
   * @returns normalized video detail.
   */
  async getVideo(videoId: string): Promise<BilibiliVideoDetail> {
    const parsed = parseVideoIdentifier(videoId)
    const params: Record<string, string> = parsed.bvid !== undefined ? { bvid: parsed.bvid } : { aid: parsed.aid ?? '' }
    const record = await this.requestJson('/x/web-interface/view', { params, fingerprint: true })
    const data = asRecord(record.data)
    if (data === undefined) throw new Error(`没有找到视频 ${videoId} 的详情（接口返回了空数据）。`)
    return normalizeVideoDetail(data, videoId)
  }

  /**
   * Read one page of comments for a video.
   * @param videoId - BV号、av号或纯数字 aid。
   * @param options - 1-based page number, comments per page (1-20), and sort order.
   * @returns top-level comments with author, likes, reply previews, and paging metadata.
   */
  async getComments(videoId: string, options: { page?: number; pageSize?: number; sort?: BilibiliCommentSort } = {}): Promise<BilibiliCommentsResult> {
    const { aid, bvid } = await this.resolveAid(videoId)
    const page = clampInt(options.page, 1, 10000, 1)
    const pageSize = clampInt(options.pageSize, 1, 20, 20)
    const sort = options.sort ?? 'time'
    const sortValue = COMMENT_SORT_VALUES[sort]
    if (sortValue === undefined) throw new Error('sort 仅支持 time、like、reply。')
    const record = await this.requestJson('/x/v2/reply', {
      params: { type: '1', oid: aid, sort: String(sortValue), pn: String(page), ps: String(pageSize), nohot: '1' },
      fingerprint: true,
    })
    const data = asRecord(record.data) ?? {}
    const pageInfo = asRecord(data.page) ?? {}
    const raw = Array.isArray(data.replies) ? data.replies : []
    const comments: BilibiliComment[] = []
    for (const entry of raw) {
      const comment = asRecord(entry)
      if (comment === undefined) continue
      const rpid = str(comment.rpid_str) || str(comment.rpid)
      if (rpid === '') continue
      const member = asRecord(comment.member)
      const content = asRecord(comment.content)
      const replyControl = asRecord(comment.reply_control)
      const subRaw = Array.isArray(comment.replies) ? comment.replies : []
      const subReplies: BilibiliSubComment[] = []
      for (const nested of subRaw) {
        const sub = normalizeSubComment(nested)
        if (sub !== undefined) subReplies.push(sub)
      }
      comments.push({
        rpid,
        author: {
          mid: str(member?.mid),
          uname: str(member?.uname),
          face: normalizeImageUrl(member?.avatar),
        },
        message: str(content?.message),
        like: num(comment.like),
        ctime: num(comment.ctime),
        replyCount: num(comment.rcount),
        root: str(comment.root),
        parent: str(comment.parent),
        location: str(replyControl?.location),
        subReplies,
      })
    }
    const total = num(pageInfo.count)
    return {
      aid,
      bvid,
      page: num(pageInfo.num, page),
      pageSize: num(pageInfo.size, pageSize),
      total,
      totalAll: num(pageInfo.acount),
      hasMore: page * pageSize < total,
      comments,
    }
  }

  /**
   * Read one user's public profile plus relation counts.
   * @param mid - numeric user UID。
   * @returns normalized profile.
   */
  async getUser(mid: string): Promise<BilibiliUserProfile> {
    const clean = normalizeMid(mid)
    const record = await this.requestWbi('/x/space/wbi/acc/info', { mid: clean })
    const data = asRecord(record.data) ?? {}
    const official = asRecord(data.official)
    const vip = asRecord(data.vip)
    const vipLabel = asRecord(vip?.label)
    const statRecord = await this.requestJson('/x/relation/stat', { params: { vmid: clean }, fingerprint: true })
    const stat = asRecord(statRecord.data) ?? {}
    return {
      mid: str(data.mid) || clean,
      name: str(data.name),
      sex: str(data.sex),
      face: normalizeImageUrl(data.face),
      sign: str(data.sign),
      level: num(data.level),
      birthday: str(data.birthday),
      official: {
        role: num(official?.role),
        title: str(official?.title),
        desc: str(official?.desc),
        type: num(official?.type, -1),
      },
      vip: {
        status: num(vip?.status),
        type: num(vip?.type),
        label: str(vipLabel?.text),
      },
      following: num(stat.following),
      follower: num(stat.follower),
      url: `https://space.bilibili.com/${clean}`,
    }
  }

  /**
   * List one page of videos posted by a user through the WBI-signed space API.
   * @param mid - numeric user UID。
   * @param options - 1-based page, page size (1-50), and sort order.
   * @returns compact video rows plus paging metadata.
   */
  async getUserVideos(mid: string, options: { page?: number; pageSize?: number; order?: string; keyword?: string } = {}): Promise<BilibiliUserVideosResult> {
    const clean = normalizeMid(mid)
    const page = clampInt(options.page, 1, 1000, 1)
    const pageSize = clampInt(options.pageSize, 1, 50, 30)
    const order = options.order ?? 'pubdate'
    if (!['pubdate', 'click', 'stow'].includes(order)) throw new Error('order 仅支持 pubdate、click、stow。')
    const record = await this.requestWbi('/x/space/wbi/arc/search', {
      mid: clean,
      ps: String(pageSize),
      tid: '0',
      pn: String(page),
      keyword: (options.keyword ?? '').trim(),
      order,
      order_avoided: 'true',
    })
    const data = asRecord(record.data) ?? {}
    const list = asRecord(data.list) ?? {}
    const raw = Array.isArray(list.vlist) ? list.vlist : []
    const items: BilibiliUserVideo[] = []
    for (const entry of raw) {
      const row = asRecord(entry)
      if (row === undefined) continue
      const aid = str(row.aid)
      const bvid = str(row.bvid)
      if (aid === '' && bvid === '') continue
      items.push({
        bvid,
        aid,
        title: cleanHtmlText(str(row.title)),
        desc: str(row.description),
        cover: normalizeImageUrl(row.pic),
        author: str(row.author),
        duration: parseDuration(row.length),
        play: num(row.play),
        danmaku: num(row.video_review ?? row.danmaku),
        comment: num(row.comment),
        favorites: num(row.favorites),
        pubdate: num(row.created),
        url: videoUrl(bvid, aid),
      })
    }
    const pageInfo = asRecord(data.page) ?? {}
    const total = num(pageInfo.count)
    return {
      mid: clean,
      page: num(pageInfo.pn, page),
      pageSize: num(pageInfo.ps, pageSize),
      total,
      hasMore: page * pageSize < total,
      items,
    }
  }

  /**
   * List favorite folders created by the logged-in account (or a given mid).
   * @param mid - optional user UID; defaults to the cookie's `DedeUserID`.
   * @returns folder rows; `isDefault` is true for the account's default folder.
   */
  async getMyFavoriteFolders(mid?: string): Promise<{ mid: string; count: number; folders: BilibiliFavoriteFolder[] }> {
    let clean = mid === undefined ? '' : mid.trim()
    if (clean !== '') {
      clean = normalizeMid(clean)
    } else {
      const cookieMid = (this.jar.DedeUserID ?? '').trim()
      if (/^\d+$/.test(cookieMid)) {
        clean = cookieMid
      } else {
        const info = await this.nav()
        if (!info.loggedIn || info.mid === '') {
          throw new BilibiliSessionExpiredError('哔哩哔哩未登录或登录已过期（code -101）；请先在「连接器 → 哔哩哔哩」页面扫码登录，或调用 bb_login_qr_create 获取登录二维码。')
        }
        clean = info.mid
      }
    }
    const record = await this.requestJson('/x/v3/fav/folder/created/list-all', { params: { up_mid: clean, type: '2' }, fingerprint: true })
    const data = asRecord(record.data) ?? {}
    const raw = Array.isArray(data.list) ? data.list : []
    const folders: BilibiliFavoriteFolder[] = []
    for (const entry of raw) {
      const row = asRecord(entry)
      if (row === undefined) continue
      const mediaId = str(row.id)
      if (mediaId === '') continue
      const attr = num(row.attr)
      folders.push({
        mediaId,
        fid: str(row.fid),
        mid: str(row.mid) || clean,
        title: str(row.title),
        mediaCount: num(row.media_count),
        attr,
        isDefault: (attr & 2) === 0,
        isPrivate: (attr & 1) === 1,
      })
    }
    return { mid: clean, count: folders.length, folders }
  }

  /**
   * Read one page of videos inside a favorite folder.
   * @param mediaId - favorite folder media id (完整 id).
   * @param page - 1-based page number.
   * @returns compact favorite rows plus paging metadata.
   */
  async getFavoriteContents(mediaId: string, page = 1): Promise<BilibiliFavoriteContentsResult> {
    const clean = normalizeMid(mediaId, '收藏夹 media_id')
    const pageNumber = clampInt(page, 1, 10000, 1)
    const record = await this.requestJson('/x/v3/fav/resource/list', {
      params: { media_id: clean, pn: String(pageNumber), ps: '20', platform: 'web', order: 'mtime', type: '0', tid: '0' },
      fingerprint: true,
    })
    const data = asRecord(record.data) ?? {}
    const info = asRecord(data.info) ?? {}
    const raw = Array.isArray(data.medias) ? data.medias : []
    const items: BilibiliFavoriteVideo[] = []
    for (const entry of raw) {
      const row = asRecord(entry)
      if (row === undefined) continue
      const aid = str(row.id)
      if (aid === '') continue
      const upper = asRecord(row.upper)
      const cnt = asRecord(row.cnt_info)
      const bvid = str(row.bvid) || str(row.bv_id)
      items.push({
        aid,
        bvid,
        title: str(row.title),
        desc: str(row.intro),
        cover: normalizeImageUrl(row.cover),
        author: str(upper?.name),
        authorMid: str(upper?.mid),
        duration: num(row.duration),
        play: num(cnt?.play),
        danmaku: num(cnt?.danmaku),
        favorites: num(cnt?.collect),
        pubdate: num(row.pubtime, num(row.ctime)),
        favTime: num(row.fav_time),
        available: num(row.attr) === 0,
        url: videoUrl(bvid, aid),
      })
    }
    return {
      mediaId: clean,
      title: str(info.title),
      page: pageNumber,
      pageSize: 20,
      total: num(info.media_count),
      hasMore: flag(data.has_more),
      items,
    }
  }

  /** Read the `bili_jct` cookie needed for write requests. */
  private csrf(): string {
    const token = (this.jar.bili_jct ?? '').trim()
    if (token === '') {
      throw new BilibiliCsrfError('哔哩哔哩登录会话缺少 bili_jct（CSRF Token），无法执行写操作；请先退出并重新扫码登录。')
    }
    return token
  }

  /** Resolve the logged-in account mid for folder operations. */
  private async ownMid(): Promise<string> {
    const cookieMid = (this.jar.DedeUserID ?? '').trim()
    if (/^\d+$/.test(cookieMid)) return cookieMid
    const info = await this.nav()
    if (!info.loggedIn || info.mid === '') {
      throw new BilibiliSessionExpiredError('哔哩哔哩未登录或登录已过期（code -101）；请先在「连接器 → 哔哩哔哩」页面扫码登录，或调用 bb_login_qr_create 获取登录二维码。')
    }
    return info.mid
  }

  /**
   * Like or unlike a video through the cookie-authenticated web endpoint.
   * @param videoId - BV号、av号或纯数字 aid。
   * @param like - true to like (API `like=1`), false to cancel (API `like=2`).
   * @returns the acted video and final flag.
   */
  async likeVideo(videoId: string, like = true): Promise<{ aid: string; bvid: string; liked: boolean }> {
    const parsed = parseVideoIdentifier(videoId)
    const csrf = this.csrf()
    const form: Record<string, string> = { like: like ? '1' : '2', csrf }
    if (parsed.bvid !== undefined) form.bvid = parsed.bvid
    else form.aid = parsed.aid ?? ''
    await this.requestJson('/x/web-interface/archive/like', { method: 'POST', body: form, fingerprint: true })
    return { aid: parsed.aid ?? '', bvid: parsed.bvid ?? '', liked: like }
  }

  /**
   * Give coins (and optionally like) to a video.
   * @param videoId - BV号、av号或纯数字 aid。
   * @param count - coins to give, 1 or 2.
   * @param like - whether to also like the video (API `select_like`).
   * @returns the given amount and whether the attached like succeeded.
   */
  async coinVideo(videoId: string, count = 1, like = false): Promise<{ multiply: number; selectLike: boolean; likeResult: boolean }> {
    const parsed = parseVideoIdentifier(videoId)
    const amount = Number.isFinite(count) ? Math.floor(count) : Number.NaN
    if (amount !== 1 && amount !== 2) throw new Error('投币数量 count 仅支持 1 或 2。')
    const csrf = this.csrf()
    const form: Record<string, string> = { multiply: String(amount), select_like: like ? '1' : '0', csrf }
    if (parsed.bvid !== undefined) form.bvid = parsed.bvid
    else form.aid = parsed.aid ?? ''
    const record = await this.requestJson('/x/web-interface/coin/add', { method: 'POST', body: form, fingerprint: true })
    const data = asRecord(record.data)
    return { multiply: amount, selectLike: like, likeResult: flag(data?.like) }
  }

  /**
   * Add a video to a favorite folder or remove it from one. When `mediaId` is
   * omitted, adding chooses the default folder and removing searches the
   * account's folders for the one containing the video.
   * @param videoId - BV号、av号或纯数字 aid。
   * @param add - true to favorite, false to unfavorite.
   * @param mediaId - optional favorite folder media id.
   * @returns the folder acted on and whether it was an add.
   */
  async favoriteVideo(videoId: string, add = true, mediaId?: string): Promise<{ aid: string; bvid: string; mediaId: string; mediaTitle: string; added: boolean; prompt: boolean }> {
    const csrf = this.csrf()
    const { aid, bvid } = await this.resolveAid(videoId)
    const { folders } = await this.getMyFavoriteFolders(await this.ownMid())
    if (folders.length === 0) throw new Error('当前账号没有可用的收藏夹（无法收藏或取消收藏）。')
    let target: BilibiliFavoriteFolder | undefined
    if (mediaId !== undefined && mediaId.trim() !== '') {
      const wanted = normalizeMid(mediaId, '收藏夹 media_id')
      target = folders.find(folder => folder.mediaId === wanted)
      if (target === undefined) throw new Error(`收藏夹 media_id=${wanted} 不在当前账号的收藏夹列表中；请先调用 bb_list_my_favorites 确认。`)
    } else if (add) {
      target = folders.find(folder => folder.isDefault) ?? folders[0]
    } else {
      for (const folder of folders) {
        const record = await this.requestJson('/x/v3/fav/resource/ids', { params: { media_id: folder.mediaId, platform: 'web' }, fingerprint: true })
        const ids = Array.isArray(record.data) ? record.data : []
        const found = ids.some((entry) => {
          const row = asRecord(entry)
          return row !== undefined && (str(row.id) === aid || (bvid !== '' && str(row.bvid) === bvid))
        })
        if (found) {
          target = folder
          break
        }
      }
      if (target === undefined) throw new Error(`视频 ${videoId} 不在当前账号的任何收藏夹中，无法取消收藏。`)
    }
    const chosen = target
    const record = await this.requestJson('/x/v3/fav/resource/deal', {
      method: 'POST',
      body: {
        rid: aid,
        type: '2',
        add_media_ids: add ? chosen.mediaId : '',
        del_media_ids: add ? '' : chosen.mediaId,
        csrf,
        platform: 'web',
      },
      fingerprint: true,
    })
    const data = asRecord(record.data)
    return { aid, bvid, mediaId: chosen.mediaId, mediaTitle: chosen.title, added: add, prompt: flag(data?.prompt) }
  }

  /**
   * Follow or unfollow a user.
   * @param mid - target user UID。
   * @param follow - true to follow (API `act=1`), false to unfollow (`act=2`).
   * @returns the target mid and final flag.
   */
  async followUser(mid: string, follow = true): Promise<{ mid: string; following: boolean }> {
    const clean = normalizeMid(mid)
    const csrf = this.csrf()
    await this.requestJson('/x/relation/modify', {
      method: 'POST',
      body: { fid: clean, act: follow ? '1' : '2', re_src: '11', csrf },
      fingerprint: true,
    })
    return { mid: clean, following: follow }
  }

  /**
   * Post a comment on a video or reply to an existing comment. When `parent`
   * is given without `root`, the reply targets a top-level comment.
   * @param videoId - BV号、av号或纯数字 aid。
   * @param message - comment text (non-empty, at most 1000 characters).
   * @param root - optional root comment rpid。
   * @param parent - optional parent comment rpid。
   * @returns the created comment id and its thread anchors.
   */
  async commentVideo(videoId: string, message: string, root?: string, parent?: string): Promise<{ aid: string; bvid: string; rpid: string; root: string; parent: string }> {
    const text = message.trim()
    if (text === '') throw new Error('评论内容 message 不能为空。')
    if ([...text].length > 1000) throw new Error('评论内容最多 1000 个字符。')
    const { aid, bvid } = await this.resolveAid(videoId)
    const csrf = this.csrf()
    const form: Record<string, string> = { type: '1', oid: aid, message: text, plat: '1', csrf }
    const rootClean = root === undefined || root.trim() === '' ? '' : normalizeReplyId(root, '根评论 root')
    const parentClean = parent === undefined || parent.trim() === '' ? '' : normalizeReplyId(parent, '父评论 parent')
    if (rootClean !== '' || parentClean !== '') {
      const effectiveRoot = rootClean !== '' ? rootClean : parentClean
      const effectiveParent = parentClean !== '' ? parentClean : effectiveRoot
      form.root = effectiveRoot
      form.parent = effectiveParent
    }
    const record = await this.requestJson('/x/v2/reply/add', { method: 'POST', body: form, fingerprint: true })
    const data = asRecord(record.data) ?? {}
    return {
      aid,
      bvid,
      rpid: str(data.rpid_str) || str(data.rpid),
      root: form.root ?? '0',
      parent: form.parent ?? '0',
    }
  }

  /**
   * Delete one of the logged-in account's own comments (or a comment in a
   * comment section the account manages).
   * @param videoId - BV号、av号或纯数字 aid。
   * @param rpid - comment id to delete.
   * @returns the acted video and comment id.
   */
  async deleteComment(videoId: string, rpid: string): Promise<{ aid: string; bvid: string; rpid: string }> {
    const clean = normalizeReplyId(rpid)
    const { aid, bvid } = await this.resolveAid(videoId)
    const csrf = this.csrf()
    await this.requestJson('/x/v2/reply/del', {
      method: 'POST',
      body: { type: '1', oid: aid, rpid: clean, csrf },
      fingerprint: true,
    })
    return { aid, bvid, rpid: clean }
  }

  /**
   * Like or unlike a comment.
   * @param videoId - BV号、av号或纯数字 aid。
   * @param rpid - comment id.
   * @param like - true to like (API `action=1`), false to cancel (`action=0`).
   * @returns the acted video, comment id, and final flag.
   */
  async likeComment(videoId: string, rpid: string, like = true): Promise<{ aid: string; bvid: string; rpid: string; liked: boolean }> {
    const clean = normalizeReplyId(rpid)
    const { aid, bvid } = await this.resolveAid(videoId)
    const csrf = this.csrf()
    await this.requestJson('/x/v2/reply/action', {
      method: 'POST',
      body: { type: '1', oid: aid, rpid: clean, action: like ? '1' : '0', csrf },
      fingerprint: true,
    })
    return { aid, bvid, rpid: clean, liked: like }
  }
}

/** Last resolved aid/bvid pair to fill the bvid when only an aid was supplied. */
function videoUrl(bvid: string, aid: string): string {
  if (bvid !== '') return `https://www.bilibili.com/video/${bvid}`
  if (aid !== '') return `https://www.bilibili.com/video/av${aid}`
  return ''
}

/** Normalize one reply preview attached to a top-level comment. */
function normalizeSubComment(value: unknown): BilibiliSubComment | undefined {
  const comment = asRecord(value)
  if (comment === undefined) return undefined
  const rpid = str(comment.rpid_str) || str(comment.rpid)
  if (rpid === '') return undefined
  const member = asRecord(comment.member)
  const content = asRecord(comment.content)
  return {
    rpid,
    author: {
      mid: str(member?.mid),
      uname: str(member?.uname),
      face: normalizeImageUrl(member?.avatar),
    },
    message: str(content?.message),
    like: num(comment.like),
    ctime: num(comment.ctime),
  }
}

/** Normalize the `data` object returned by `/x/web-interface/view`. */
function normalizeVideoDetail(data: BilibiliJson, requestedId: string): BilibiliVideoDetail {
  const bvid = str(data.bvid)
  const aid = str(data.aid)
  if (bvid === '' && aid === '') throw new Error(`没有找到视频 ${requestedId} 的详情（接口返回的数据缺少 bvid/aid）。`)
  const owner = asRecord(data.owner) ?? {}
  const stat = asRecord(data.stat) ?? {}
  const rawPages = Array.isArray(data.pages) ? data.pages : []
  const pages: BilibiliVideoPage[] = []
  for (const entry of rawPages) {
    const page = asRecord(entry)
    if (page === undefined) continue
    pages.push({
      cid: str(page.cid),
      page: num(page.page),
      part: str(page.part),
      duration: num(page.duration),
    })
  }
  return {
    bvid,
    aid,
    title: str(data.title),
    desc: str(data.desc),
    cover: normalizeImageUrl(data.pic),
    duration: num(data.duration),
    pubdate: num(data.pubdate),
    ctime: num(data.ctime),
    owner: {
      mid: str(owner.mid),
      name: str(owner.name),
      face: normalizeImageUrl(owner.face),
    },
    stats: {
      view: num(stat.view),
      danmaku: num(stat.danmaku),
      reply: num(stat.reply),
      favorite: num(stat.favorite),
      coin: num(stat.coin),
      share: num(stat.share),
      like: num(stat.like),
    },
    cid: str(data.cid),
    videos: num(data.videos),
    tname: str(data.tname),
    pages,
    url: videoUrl(bvid, aid),
  }
}
