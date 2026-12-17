/**
 * Xiaohongshu web API client: xhshow-ts request signing, cookie jar, response
 * envelope handling, QR-code login, and read-only note, comment, and user
 * endpoints. No browser or embedded webview is involved.
 * @module @sparkelf/dsh-xiaohongshu/protocol
 */
import { CryptoConfig, SessionManager, Xhshow } from '@ikenxuan/xhshow-ts'

/** Desktop Chrome user agent used for both the signing config and request headers. */
export const XHS_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** Host of the signed Xiaohongshu web API. */
export const XHS_API_HOST = 'https://edith.xiaohongshu.com'

/** App id the web client signs with. */
const XHS_APP_ID = 'xhs-pc-web'

/** Default minimum interval between requests in milliseconds. */
export const DEFAULT_REQUEST_DELAY_MS = 1200

/** Default per-request timeout in milliseconds. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 20000

/** Decoded JSON object returned by an API endpoint. */
export type XhsJson = Record<string, unknown>

/** One search result item normalized for model consumption. */
export interface XhsNoteSummary {
  id: string
  title: string
  desc: string
  type: string
  author: XhsAuthor
  likedCount: number
  collectedCount: number
  commentCount: number
  shareCount: number
  cover: string
  xsecToken: string
}

/** Note author identity. */
export interface XhsAuthor {
  userId: string
  nickname: string
}

/** One page of note search results. */
export interface XhsSearchResult {
  items: XhsNoteSummary[]
  hasMore: boolean
}

/** Full note detail returned by the feed endpoint. */
export interface XhsNoteDetail extends XhsNoteSummary {
  tags: string[]
  images: string[]
  videoUrl: string
}

/** One sub-comment preview returned with its parent comment. */
export interface XhsSubComment {
  id: string
  content: string
  likeCount: number
  author: XhsAuthor
}

/** One top-level comment normalized for model consumption. */
export interface XhsComment extends XhsSubComment {
  subCommentCount: number
  createTime: number
  ipLocation: string
  subComments: XhsSubComment[]
}

/** One page of comments for a note. */
export interface XhsCommentsResult {
  comments: XhsComment[]
  cursor: string
  hasMore: boolean
  total: number
}

/** User profile normalized for model consumption. */
export interface XhsUserInfo {
  userId: string
  nickname: string
  redId: string
  desc: string
  ipLocation: string
  stats: Record<string, number>
}

/** One note listed on a user profile. */
export interface XhsUserNote {
  id: string
  title: string
  type: string
  likedCount: number
  cover: string
  xsecToken: string
}

/** One page of notes posted by a user. */
export interface XhsUserNotesResult {
  notes: XhsUserNote[]
  cursor: string
  hasMore: boolean
}

/** Current account identity returned by `/api/sns/web/v2/user/me`. */
export interface XhsSelfInfo {
  userId: string
  nickname: string
  redId: string
  guest: boolean
}

/** QR-code login creation payload. */
export interface XhsQrCreateData {
  /** URL to render as a QR code; scanned by the Xiaohongshu mobile app. */
  url: string
  qr_id: string
  code: string
  multi_flag: number
}

/** One QR-code poll response. `codeStatus`: 0 waiting, 1 scanned, 2 confirmed, 3 expired. */
export interface XhsQrPollData {
  codeStatus: number
  userId: string
  raw: XhsJson
}

/** Verified login completion result. */
export interface XhsLoginCompletion {
  userId: string
  nickname: string
  redId: string
  /** Raw payload of the final `login/qrcode/status` response. */
  data: XhsJson
}

/** Options for constructing an {@link XhsClient}. */
export interface XhsClientOptions {
  /** Cookies from a persisted session; `a1` and `webId` are generated when absent. */
  cookies?: Readonly<Record<string, string>>
  /** Logged-in user id used for request sharding; empty while logged out. */
  userId?: string
  /** Minimum interval between API requests in milliseconds. */
  requestDelayMs?: number
  /** Per-request timeout in milliseconds. */
  timeoutMs?: number
  /** Fetch implementation; defaults to `globalThis.fetch` at call time. */
  fetch?: typeof fetch
  /** Sleep implementation used by throttling and login completion retries. */
  sleep?: (ms: number) => Promise<void>
  /** Clock returning epoch milliseconds; defaults to `Date.now`. */
  now?: () => number
  /** User agent used for both the signing config and request headers. */
  userAgent?: string
}

/** Base error for every Xiaohongshu API failure. */
export class XhsApiError extends Error {
  /** HTTP status of the failed response, or 0 for transport failures. */
  readonly status: number
  /** Xiaohongshu envelope `code` when the server returned one. */
  readonly code: number | undefined
  /** Additional diagnostic details kept off the user-facing message. */
  readonly details: XhsJson | undefined

  constructor(message: string, options: { status?: number; code?: number; details?: XhsJson; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'XhsApiError'
    this.status = options.status ?? 0
    this.code = options.code
    this.details = options.details
  }
}

/** Envelope code `-100`: the stored session is missing, expired, or rejected. */
export class XhsSessionExpiredError extends XhsApiError {
  constructor(message = '小红书登录已过期，请重新扫码登录。') {
    super(message, { code: -100 })
    this.name = 'XhsSessionExpiredError'
  }
}

/** HTTP 461/471: Xiaohongshu requires interactive captcha verification. */
export class XhsVerifyError extends XhsApiError {
  /** Value of the `verifytype` response header. */
  readonly verifyType: string
  /** Value of the `verifyuuid` response header. */
  readonly verifyUuid: string

  constructor(verifyType: string, verifyUuid: string, status: number) {
    super(`小红书要求人机验证（verifytype=${verifyType}），请降低请求频率并稍后重试。`, {
      status,
      code: 461,
      details: { verifyType, verifyUuid },
    })
    this.name = 'XhsVerifyError'
    this.verifyType = verifyType
    this.verifyUuid = verifyUuid
  }
}

/** Coerce a JSON value into a plain object. */
function asJson(value: unknown): XhsJson {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as XhsJson : {}
}

/** Coerce a JSON value into an array. */
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** Coerce a JSON value into a non-empty string, or `''`. */
function asText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

/** Coerce a JSON value into a boolean flag. */
function asBoolean(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true'
}

/** Parse a count that may be numeric, numeric text, or Chinese 万/亿 notation. */
export function parseCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return 0
  const cleaned = value.replace(/,/g, '').trim()
  if (cleaned === '') return 0
  const match = /^(\d+(?:\.\d+)?)\s*(万|亿)?\+?$/u.exec(cleaned)
  if (match === null) {
    const parsed = Number.parseFloat(cleaned)
    return Number.isFinite(parsed) ? parsed : 0
  }
  const base = Number.parseFloat(match[1] ?? '0')
  const unit = match[2]
  if (unit === '万') return Math.round(base * 10000)
  if (unit === '亿') return Math.round(base * 100000000)
  return Math.round(base)
}

/** Read the first usable image URL from an XHS image list entry. */
function firstImageUrl(images: readonly unknown[]): string {
  for (const raw of images) {
    const image = asJson(raw)
    const url = asText(image.url_default) || asText(image.url) || asText(image.url_pre)
    if (url !== '') return url
    const infoList = asArray(image.info_list)
    for (const info of infoList) {
      const candidate = asText(asJson(info).url)
      if (candidate !== '') return candidate
    }
  }
  return ''
}

/** Extract one note card's fields from a search item or feed item. */
function noteSummaryFrom(item: XhsJson, fallback: XhsJson): XhsNoteSummary {
  const card = asJson(item.note_card)
  const source = Object.keys(card).length > 0 ? card : fallback
  const user = asJson(source.user)
  const interact = asJson(source.interact_info)
  return {
    id: asText(item.id) || asText(source.note_id) || asText(source.id),
    title: asText(source.title) || asText(source.display_title),
    desc: asText(source.desc),
    type: asText(source.type),
    author: {
      userId: asText(user.user_id) || asText(user.id),
      nickname: asText(user.nickname) || asText(user.nick_name),
    },
    likedCount: parseCount(interact.liked_count ?? source.liked_count),
    collectedCount: parseCount(interact.collected_count ?? source.collected_count),
    commentCount: parseCount(interact.comment_count ?? source.comment_count),
    shareCount: parseCount(interact.share_count ?? source.share_count),
    cover: firstImageUrl(asArray(source.image_list)),
    xsecToken: asText(item.xsec_token) || asText(source.xsec_token),
  }
}

/** Normalize the `search/notes` payload into compact model-facing rows. */
export function normalizeSearchResult(data: XhsJson): XhsSearchResult {
  const items: XhsNoteSummary[] = []
  for (const raw of asArray(data.items)) {
    const item = asJson(raw)
    const card = asJson(item.note_card)
    const hasCard = Object.keys(card).length > 0
    if (!hasCard && asText(item.title) === '' && asText(item.display_title) === '' && asText(item.note_id) === '') continue
    const summary = noteSummaryFrom(item, item)
    if (summary.id === '') continue
    items.push(summary)
  }
  return { items, hasMore: asBoolean(data.has_more) }
}

/** Normalize the `feed` payload for one note. */
export function normalizeNoteDetail(data: XhsJson, fallbackNoteId: string): XhsNoteDetail {
  const items = asArray(data.items)
  const first = asJson(items[0])
  const card = asJson(first.note_card)
  const source = Object.keys(card).length > 0 ? card : first
  const summary = noteSummaryFrom(first, source)
  const imageUrls: string[] = []
  for (const raw of asArray(source.image_list)) {
    const image = asJson(raw)
    const url = asText(image.url_default) || asText(image.url) || asText(image.url_pre)
    if (url !== '') imageUrls.push(url)
  }
  const tags: string[] = []
  for (const raw of asArray(source.tag_list)) {
    const name = asText(asJson(raw).name)
    if (name !== '') tags.push(name)
  }
  const video = asJson(source.video)
  const media = asJson(video.media)
  const stream = asJson(media.stream)
  const h264 = asArray(stream.h264)[0]
  const h265 = asArray(stream.h265)[0]
  const videoUrl = asText(asJson(h264).master_url) || asText(asJson(h265).master_url)
  return {
    ...summary,
    id: summary.id !== '' ? summary.id : fallbackNoteId,
    tags,
    images: imageUrls,
    videoUrl,
  }
}

/** Normalize one comment entry. */
function normalizeComment(raw: unknown): XhsComment | undefined {
  const comment = asJson(raw)
  const user = asJson(comment.user_info)
  const id = asText(comment.id)
  const content = asText(comment.content)
  if (id === '' && content === '') return undefined
  const subComments: XhsSubComment[] = []
  for (const rawSub of asArray(comment.sub_comments)) {
    const sub = asJson(rawSub)
    const subUser = asJson(sub.user_info)
    subComments.push({
      id: asText(sub.id),
      content: asText(sub.content),
      likeCount: parseCount(sub.like_count),
      author: {
        userId: asText(subUser.user_id) || asText(subUser.id),
        nickname: asText(subUser.nickname) || asText(subUser.nick_name),
      },
    })
  }
  return {
    id,
    content,
    likeCount: parseCount(comment.like_count),
    subCommentCount: parseCount(comment.sub_comment_count),
    createTime: parseCount(comment.create_time),
    ipLocation: asText(comment.ip_location),
    author: {
      userId: asText(user.user_id) || asText(user.id),
      nickname: asText(user.nickname) || asText(user.nick_name),
    },
    subComments,
  }
}

/** Normalize one `comment/page` payload. */
export function normalizeComments(data: XhsJson): XhsCommentsResult {
  const comments: XhsComment[] = []
  for (const raw of asArray(data.comments)) {
    const comment = normalizeComment(raw)
    if (comment !== undefined) comments.push(comment)
  }
  return {
    comments,
    cursor: asText(data.cursor),
    hasMore: asBoolean(data.has_more),
    total: parseCount(data.total),
  }
}

/** Normalize one `user/otherinfo` payload. */
export function normalizeUserInfo(data: XhsJson): XhsUserInfo {
  const basic = asJson(data.basic_info)
  const source = Object.keys(basic).length > 0 ? basic : data
  const stats: Record<string, number> = {}
  for (const raw of asArray(data.interactions)) {
    const interaction = asJson(raw)
    const type = asText(interaction.type)
    if (type !== '') stats[type] = parseCount(interaction.count)
  }
  return {
    userId: asText(source.user_id) || asText(source.id) || asText(data.user_id),
    nickname: asText(source.nickname) || asText(source.nick_name),
    redId: asText(source.red_id),
    desc: asText(source.desc),
    ipLocation: asText(source.ip_location),
    stats,
  }
}

/** Normalize one `user_posted` payload. */
export function normalizeUserNotes(data: XhsJson): XhsUserNotesResult {
  const rawNotes = Array.isArray(data.notes) ? data.notes : asArray(data.items)
  const notes: XhsUserNote[] = []
  for (const raw of rawNotes) {
    const note = asJson(raw)
    const id = asText(note.note_id) || asText(note.id)
    if (id === '') continue
    const interact = asJson(note.interact_info)
    const cover = asJson(note.cover)
    notes.push({
      id,
      title: asText(note.display_title) || asText(note.title),
      type: asText(note.type),
      likedCount: parseCount(interact.liked_count ?? note.liked_count),
      cover: firstImageUrl(asArray(note.image_list)) || asText(cover.url_default) || asText(cover.url),
      xsecToken: asText(note.xsec_token),
    })
  }
  return {
    notes,
    cursor: asText(data.cursor),
    hasMore: asBoolean(data.has_more),
  }
}

/** Normalize the `v2/user/me` payload and flag guest sessions. */
export function normalizeSelfInfo(data: XhsJson): XhsSelfInfo {
  const basic = asJson(data.basic_info)
  const source = Object.keys(basic).length > 0 ? basic : data
  return {
    userId: asText(source.user_id) || asText(data.user_id) || asText(source.userid) || asText(data.userid),
    nickname: asText(source.nickname) || asText(source.nick_name),
    redId: asText(source.red_id) || asText(data.red_id),
    guest: asBoolean(data.guest) || asBoolean(source.guest),
  }
}

/** Remove undefined and null values and stringify the rest for GET query signing. */
function cleanParams(params?: Record<string, string | number | boolean | null | undefined>): Record<string, string> {
  const cleaned: Record<string, string> = {}
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === null) continue
    cleaned[key] = String(value)
  }
  return cleaned
}

interface XhsRequestSpec {
  method: 'GET' | 'POST'
  path: string
  params?: Record<string, string | number | boolean | null | undefined>
  body?: XhsJson
  headers?: Record<string, string>
  xRap?: boolean
  signFormat?: 'xys' | 'xyw'
}

/** Xiaohongshu web API client with a signed cookie jar and read-only endpoints. */
export class XhsClient {
  private readonly xhs: Xhshow
  private readonly session: SessionManager
  private readonly userAgent: string
  private readonly options: XhsClientOptions
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number
  private readonly searchSessions = new Map<string, { id: string; at: number }>()
  private jar: Record<string, string>
  private userId: string
  private requestDelayMs: number
  private timeoutMs: number
  private lastRequestAt = 0

  /**
   * Create a client around a cookie jar. Missing `a1`/`webId` cookies are generated.
   * @param options - client configuration, cookie jar, and injectable transport hooks.
   */
  constructor(options: XhsClientOptions = {}) {
    this.options = options
    this.userAgent = options.userAgent ?? XHS_USER_AGENT
    const config = new CryptoConfig().forUserAgent(this.userAgent)
    this.xhs = new Xhshow(config)
    this.session = new SessionManager(config)
    this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
    this.now = options.now ?? (() => Date.now())
    this.requestDelayMs = Math.max(0, options.requestDelayMs ?? DEFAULT_REQUEST_DELAY_MS)
    this.timeoutMs = Math.max(1000, options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS)
    this.jar = {}
    if (options.cookies !== undefined) this.setCookies(options.cookies)
    if ((this.jar.a1 ?? '') === '') {
      const a1 = Xhshow.generateA1()
      this.jar.a1 = a1
      if ((this.jar.webId ?? '') === '') this.jar.webId = Xhshow.generateWebId(a1)
    } else if ((this.jar.webId ?? '') === '') {
      this.jar.webId = Xhshow.generateWebId(this.jar.a1 ?? '')
    }
    this.userId = options.userId ?? ''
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

  /** Whether a `web_session` cookie is currently held. */
  hasWebSession(): boolean {
    return (this.jar.web_session ?? '') !== ''
  }

  /** Set the logged-in user id used for request sharding. */
  setUserId(userId: string): void {
    this.userId = userId
  }

  /** Change the minimum request interval used by later requests. */
  setRequestDelayMs(ms: number): void {
    this.requestDelayMs = Math.max(0, ms)
  }

  /** Change the per-request timeout used by later requests. */
  setTimeoutMs(ms: number): void {
    this.timeoutMs = Math.max(1000, ms)
  }

  /** Drop session cookies and start a new anonymous browser identity. */
  resetGuest(): void {
    const a1 = Xhshow.generateA1()
    this.jar = { a1, webId: Xhshow.generateWebId(a1) }
    this.userId = ''
  }

  /** Send a signed request, merge response cookies, and return the envelope data. */
  private async request<T>(spec: XhsRequestSpec): Promise<T> {
    await this.throttle()
    const params = spec.method === 'GET' ? cleanParams(spec.params) : undefined
    const signParams = params !== undefined && Object.keys(params).length > 0 ? params : undefined
    const body = spec.method === 'POST' ? (spec.body ?? {}) : undefined
    const signFormat = spec.signFormat ?? 'xys'
    const signUser = this.userId === '' ? undefined : this.userId
    const signHeaders = spec.method === 'GET'
      ? this.xhs.signHeadersGet(spec.path, this.jar, XHS_APP_ID, signParams, undefined, this.session, signFormat, signUser, spec.xRap === true)
      : this.xhs.signHeadersPost(spec.path, this.jar, XHS_APP_ID, body, undefined, this.session, signFormat, signUser, spec.xRap === true)
    const query = spec.method === 'GET' && signParams !== undefined ? this.xhs.buildUrl(spec.path, signParams) : spec.path
    const url = XHS_API_HOST + query
    const headers: Record<string, string> = { ...this.baseHeaders(), ...signHeaders, ...spec.headers }
    const fetchImpl = this.options.fetch ?? globalThis.fetch
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, this.timeoutMs)
    let response: Response
    try {
      response = await fetchImpl(url, {
        method: spec.method,
        headers,
        ...body === undefined ? {} : { body: JSON.stringify(body) },
        signal: controller.signal,
      })
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError'
      throw new XhsApiError(aborted ? `小红书请求超时（${this.timeoutMs}ms）。` : '小红书请求失败：网络错误或超时。', { status: 0, cause: error })
    } finally {
      clearTimeout(timer)
    }
    this.mergeSetCookies(response.headers)
    const status = response.status
    if (status === 461 || status === 471) {
      throw new XhsVerifyError(response.headers.get('verifytype') ?? 'unknown', response.headers.get('verifyuuid') ?? '', status)
    }
    const text = await response.text()
    if (status === 429) {
      throw new XhsApiError('小红书请求过于频繁（HTTP 429），请降低请求频率后重试。', { status })
    }
    if (status < 200 || status >= 300) {
      let serverMessage = ''
      try {
        const parsed = asJson(JSON.parse(text) as unknown)
        serverMessage = asText(parsed.msg)
      } catch {
        // Non-JSON error bodies add no message.
      }
      throw new XhsApiError(`小红书接口返回 HTTP ${status}${serverMessage === '' ? '' : `：${serverMessage}`}`, { status })
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text) as unknown
    } catch (error) {
      throw new XhsApiError(`小红书接口返回了非 JSON 响应（HTTP ${status}）。`, { status, cause: error })
    }
    const envelope = asJson(parsed)
    const hasEnvelopeFields = 'success' in envelope || 'code' in envelope
    if (!hasEnvelopeFields) return parsed as T
    const success = envelope.success === true || (envelope.code === 0 && envelope.success !== false)
    if (success) return (envelope.data === undefined ? {} : envelope.data) as T
    const code = typeof envelope.code === 'number' ? envelope.code : undefined
    const message = asText(envelope.msg)
    if (code === -100) {
      throw new XhsSessionExpiredError(message === '' ? undefined : `小红书登录已过期（${message}），请重新扫码登录。`)
    }
    if (code === 300012) {
      throw new XhsApiError('小红书拒绝访问（可能 IP 被限制，code=300012），请稍后再试。', { status, code, details: envelope })
    }
    if (code === 300015) {
      throw new XhsApiError('小红书签名校验失败（code=300015），请更新插件或稍后重试。', { status, code, details: envelope })
    }
    if (code === -1) {
      throw new XhsApiError(`小红书接口暂不支持该查询（code=-1${message === '' ? '' : `：${message}`}）。`, { status, code, details: envelope })
    }
    throw new XhsApiError(`小红书接口返回错误（code=${code === undefined ? '未知' : String(code)}）${message === '' ? '' : `：${message}`}`, { status, code, details: envelope })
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

  /** Browser-like headers shared by every signed request. */
  private baseHeaders(): Record<string, string> {
    return {
      'user-agent': this.userAgent,
      'content-type': 'application/json;charset=UTF-8',
      cookie: this.cookieHeader(),
      origin: 'https://www.xiaohongshu.com',
      referer: 'https://www.xiaohongshu.com/',
      accept: 'application/json, text/plain, */*',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'sec-ch-ua': '"Not:A-Brand";v="99", "Google Chrome";v="131", "Chromium";v="131"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-site',
    }
  }

  /** Serialize the cookie jar into a `Cookie` header value. */
  private cookieHeader(): string {
    return Object.entries(this.jar).map(([name, value]) => `${name}=${value}`).join('; ')
  }

  /** Merge every `Set-Cookie` response header into the jar. */
  private mergeSetCookies(headers: Headers): void {
    const withGetter = headers as Headers & { getSetCookie?: () => string[] }
    for (const line of withGetter.getSetCookie?.() ?? []) {
      const pair = line.split(';', 1)[0] ?? ''
      const index = pair.indexOf('=')
      if (index <= 0) continue
      const name = pair.slice(0, index).trim()
      const value = pair.slice(index + 1).trim()
      if (name === '') continue
      if (value === '') delete this.jar[name]
      else this.jar[name] = value
    }
  }

  /** Persist a session that a login response returned inside `login_info` or top level. */
  private applyLoginInfo(payload: XhsJson): { userId: string; sessionApplied: boolean } {
    const info = asJson(payload.login_info)
    const session = asText(payload.session) || asText(info.session) || asText(payload.web_session)
    const secure = asText(payload.secure_session) || asText(info.secure_session) || asText(payload.web_session_sec)
    let sessionApplied = false
    if (session !== '') {
      this.jar.web_session = session
      sessionApplied = true
    }
    if (secure !== '') {
      this.jar.web_session_sec = secure
      sessionApplied = true
    }
    return {
      userId: asText(info.user_id) || asText(payload.user_id) || asText(payload.userId),
      sessionApplied,
    }
  }

  /** Create or refresh an anonymous guest session and cookie pair. */
  async activate(): Promise<XhsJson> {
    const data = await this.request<XhsJson>({ method: 'POST', path: '/api/sns/web/v1/login/activate', body: {} })
    this.applyLoginInfo(data)
    return data
  }

  /** Create a login QR code for the Xiaohongshu mobile app. */
  async qrCreate(): Promise<XhsQrCreateData> {
    const data = await this.request<XhsJson>({ method: 'POST', path: '/api/sns/web/v1/login/qrcode/create', body: { qr_type: 1 } })
    const url = asText(data.url)
    const qrId = asText(data.qr_id)
    const code = asText(data.code)
    if (url === '' || qrId === '' || code === '') {
      throw new XhsApiError('小红书二维码生成失败：接口未返回完整的 url、qr_id、code。', { details: data })
    }
    return {
      url,
      qr_id: qrId,
      code,
      multi_flag: typeof data.multi_flag === 'number' ? data.multi_flag : 0,
    }
  }

  /** Poll whether the QR code was scanned or confirmed (`codeStatus` 0/1/2/3). */
  async qrPoll(qrId: string, code: string): Promise<XhsQrPollData> {
    const data = await this.request<XhsJson>({
      method: 'POST',
      path: '/api/qrcode/userinfo',
      body: { qrId, code },
      headers: { 'service-tag': 'webcn' },
    })
    const codeStatus = Number(data.codeStatus)
    return {
      codeStatus: Number.isFinite(codeStatus) ? codeStatus : -1,
      userId: asText(data.userId),
      raw: data,
    }
  }

  /** Exchange a confirmed QR code for login cookies (`login/qrcode/status` GET). */
  async qrComplete(qrId: string, code: string): Promise<XhsJson> {
    return this.request<XhsJson>({
      method: 'GET',
      path: '/api/sns/web/v1/login/qrcode/status',
      params: { qr_id: qrId, code },
    })
  }

  /**
   * Finish a confirmed QR login: exchange cookies, verify the logged-in user
   * against the confirmed id, and retry briefly while the session settles.
   * @param qrId - QR id returned by {@link qrCreate}.
   * @param code - QR code returned by {@link qrCreate}.
   * @param expectedUserId - `userId` reported by the confirmed poll, when present.
   * @param attempts - completion attempts before giving up; defaults to 5.
   * @param intervalMs - wait between attempts in milliseconds; defaults to 1000.
   * @returns the verified account identity and final completion payload.
   */
  async completeLogin(qrId: string, code: string, expectedUserId = '', attempts = 5, intervalMs = 1000): Promise<XhsLoginCompletion> {
    let last: { userId: string; data: XhsJson } = { userId: '', data: {} }
    const matches = (candidate: string): boolean => candidate !== '' && (expectedUserId === '' || candidate === expectedUserId)
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const data = await this.qrComplete(qrId, code)
      const applied = this.applyLoginInfo(data)
      const info = await this.selfInfo().catch(() => undefined)
      const selfUserId = info !== undefined && !info.guest ? info.userId : ''
      if ((applied.sessionApplied && (matches(selfUserId) || matches(applied.userId))) || (matches(selfUserId) && this.hasWebSession())) {
        const userId = matches(selfUserId) ? selfUserId : applied.userId
        this.userId = userId
        return { userId, nickname: info?.nickname ?? '', redId: info?.redId ?? '', data }
      }
      last = { userId: selfUserId !== '' ? selfUserId : applied.userId, data }
      if (attempt + 1 < attempts) await this.sleep(intervalMs)
    }
    throw new XhsApiError(`扫码已确认，但未能取得登录会话（期望用户=${expectedUserId === '' ? '未知' : expectedUserId}，实际用户=${last.userId === '' ? '未知' : last.userId}）；请重新生成二维码再试。`, {
      code: -100,
      details: { completion: last.data },
    })
  }

  /** Read the current account identity; `guest: true` means not logged in. */
  async selfInfo(): Promise<XhsSelfInfo> {
    const data = await this.request<XhsJson>({ method: 'GET', path: '/api/sns/web/v2/user/me' })
    return normalizeSelfInfo(data)
  }

  /** Search notes by keyword. Reuses one `search_id` per query within ten minutes. */
  async searchNotes(options: { keyword: string; page?: number; pageSize?: number; sort?: string; noteType?: number }): Promise<XhsSearchResult> {
    const keyword = options.keyword.trim()
    if (keyword === '') throw new XhsApiError('搜索关键词不能为空。')
    const page = Math.max(1, Math.floor(options.page ?? 1))
    const pageSize = Math.min(50, Math.max(1, Math.floor(options.pageSize ?? 20)))
    const sort = options.sort ?? 'general'
    const noteType = options.noteType ?? 0
    const key = `${keyword}\u0000${sort}\u0000${String(noteType)}`
    const now = this.now()
    let session = this.searchSessions.get(key)
    if (session === undefined || now - session.at > 10 * 60 * 1000) {
      session = { id: this.xhs.getSearchId(), at: now }
      if (this.searchSessions.size >= 64) {
        const oldest = this.searchSessions.keys().next().value
        if (oldest !== undefined) this.searchSessions.delete(oldest)
      }
      this.searchSessions.set(key, session)
    }
    const data = await this.request<XhsJson>({
      method: 'POST',
      path: '/api/sns/web/v1/search/notes',
      xRap: true,
      body: {
        keyword,
        page,
        page_size: pageSize,
        search_id: session.id,
        sort,
        note_type: noteType,
        ext_flags: [],
        filters: [
          { tags: ['general'], type: 'sort_type' },
          { tags: ['不限'], type: 'filter_note_type' },
          { tags: ['不限'], type: 'filter_note_time' },
          { tags: ['不限'], type: 'filter_note_range' },
          { tags: ['不限'], type: 'filter_pos_distance' },
        ],
        geo: '',
        image_formats: ['jpg', 'webp', 'avif'],
      },
    })
    return normalizeSearchResult(data)
  }

  /** Read one note's detail. `xsecToken` normally comes from a search result. */
  async getNote(noteId: string, xsecToken = '', xsecSource = 'pc_feed'): Promise<XhsNoteDetail> {
    const id = noteId.trim()
    if (id === '') throw new XhsApiError('笔记 ID 不能为空。')
    const data = await this.request<XhsJson>({
      method: 'POST',
      path: '/api/sns/web/v1/feed',
      xRap: true,
      body: {
        source_note_id: id,
        image_formats: ['jpg', 'webp', 'avif'],
        extra: { need_body_topic: '1' },
        xsec_source: xsecSource,
        xsec_token: xsecToken,
      },
    })
    if (asArray(data.items).length === 0) {
      throw new XhsApiError('小红书笔记详情获取失败：接口返回结果为空。请确认 note_id 正确，并尽量传入搜索结果中的 xsec_token。', { details: data })
    }
    return normalizeNoteDetail(data, id)
  }

  /** Read one page of top-level comments for a note. */
  async getComments(noteId: string, options: { cursor?: string; xsecToken?: string } = {}): Promise<XhsCommentsResult> {
    const id = noteId.trim()
    if (id === '') throw new XhsApiError('笔记 ID 不能为空。')
    const data = await this.request<XhsJson>({
      method: 'GET',
      path: '/api/sns/web/v2/comment/page',
      params: {
        note_id: id,
        cursor: options.cursor ?? '',
        top_comment_id: '',
        image_formats: 'jpg,webp,avif',
        xsec_token: options.xsecToken ?? '',
      },
    })
    return normalizeComments(data)
  }

  /** Read a user's public profile. */
  async getUser(userId: string): Promise<XhsUserInfo> {
    const id = userId.trim()
    if (id === '') throw new XhsApiError('用户 ID 不能为空。')
    const data = await this.request<XhsJson>({
      method: 'GET',
      path: '/api/sns/web/v1/user/otherinfo',
      params: { target_user_id: id },
      signFormat: 'xyw',
    })
    return normalizeUserInfo(data)
  }

  /** Read one page of notes posted by a user. */
  async getUserNotes(userId: string, options: { cursor?: string; num?: number } = {}): Promise<XhsUserNotesResult> {
    const id = userId.trim()
    if (id === '') throw new XhsApiError('用户 ID 不能为空。')
    const num = Math.min(30, Math.max(1, Math.floor(options.num ?? 30)))
    const data = await this.request<XhsJson>({
      method: 'GET',
      path: '/api/sns/web/v1/user_posted',
      params: {
        num,
        cursor: options.cursor ?? '',
        user_id: id,
        image_scenes: 'FD_WM_WEBP',
      },
      signFormat: 'xyw',
    })
    return normalizeUserNotes(data)
  }
}