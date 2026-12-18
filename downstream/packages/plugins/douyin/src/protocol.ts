/**
 * Douyin web API client: `abogus` request signing, cookie-jar handling, web
 * search (general search tab, without `a_bogus`), video detail, comment
 * listing, and self-profile verification. No browser or embedded webview is
 * involved.
 * @module @sparkelf/dsh-douyin/protocol
 */
import { signParams } from 'abogus'

/** Desktop Chrome user agent used for both the signing fingerprint and request headers. */
export const DOUYIN_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'

/** Host of the signed Douyin web API. */
export const DOUYIN_API_HOST = 'https://www.douyin.com'

/** Default minimum interval between requests in milliseconds. */
export const DEFAULT_REQUEST_DELAY_MS = 1500

/** Default per-request timeout in milliseconds. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 20000

/** Decoded JSON object returned by an API endpoint. */
export type DouyinJson = Record<string, unknown>

/** Sort option accepted by {@link DouyinClient.searchVideos}. */
export type DouyinSortOption = 'general' | 'most_liked' | 'latest'

/** Publish-time filter accepted by {@link DouyinClient.searchVideos}. */
export type DouyinPublishTimeOption = 'all' | 'day' | 'week' | 'half_year'

/** Video author identity. */
export interface DouyinAuthor {
  uid: string
  secUid: string
  nickname: string
  avatar: string
}

/** Engagement counters for one video. */
export interface DouyinVideoStats {
  diggCount: number
  commentCount: number
  collectCount: number
  shareCount: number
  playCount: number
}

/** One video row normalized for model consumption. */
export interface DouyinVideo {
  id: string
  desc: string
  createTime: number
  durationMs: number
  author: DouyinAuthor
  stats: DouyinVideoStats
  cover: string
  videoUrl: string
  shareUrl: string
}

/** One page of video search results. */
export interface DouyinSearchResult {
  items: DouyinVideo[]
  cursor: number
  hasMore: boolean
}

/** One top-level comment normalized for model consumption. */
export interface DouyinComment {
  id: string
  text: string
  createTime: number
  diggCount: number
  replyCount: number
  ipLabel: string
  author: DouyinAuthor
}

/** One page of comments for a video. */
export interface DouyinCommentsResult {
  comments: DouyinComment[]
  cursor: number
  hasMore: boolean
  total: number
}

/** The logged-in account identity returned by the self-profile endpoint. */
export interface DouyinSelfInfo {
  loggedIn: boolean
  uid: string
  nickname: string
  uniqueId: string
  secUid: string
}

/** Options for one {@link DouyinClient.searchVideos} call. */
export interface DouyinSearchOptions {
  /** Result page offset; 0 for the first page. */
  offset?: number
  /** Rows per page, 1-20 (default 16). */
  count?: number
  /** Sort order; `general` keeps the default ranking. */
  sort?: DouyinSortOption
  /** Publish-time filter; `all` keeps the default. */
  publishTime?: DouyinPublishTimeOption
}

/** Options for one {@link DouyinClient.getComments} call. */
export interface DouyinCommentsOptions {
  /** Paging cursor from the previous result; 0 for the first page. */
  cursor?: number
  /** Comments per page, 1-50 (default 20). */
  count?: number
}

/** A structured Douyin API failure with the HTTP status and envelope code. */
export class DouyinApiError extends Error {
  readonly status: number
  readonly code: number
  readonly details: DouyinJson

  constructor(message: string, options: { status?: number; code?: number; details?: DouyinJson; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'DouyinApiError'
    this.status = options.status ?? 0
    this.code = options.code ?? 0
    this.details = options.details ?? {}
  }
}

/**
 * A Douyin anti-bot or signature rejection: `verify_check` from the search
 * envelope, or the Argus signature block on endpoints that require the browser
 * secsdk web signature.
 */
export class DouyinVerifyError extends DouyinApiError {
  constructor(message: string, options: { status?: number; details?: DouyinJson } = {}) {
    super(message, options)
    this.name = 'DouyinVerifyError'
  }
}

const SORT_VALUES: Readonly<Record<DouyinSortOption, string>> = { general: '0', most_liked: '1', latest: '2' }
const PUBLISH_TIME_VALUES: Readonly<Record<DouyinPublishTimeOption, string>> = { all: '0', day: '1', week: '7', half_year: '180' }

/** Narrow an unknown JSON value to a record. */
function asRecord(value: unknown): DouyinJson | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as DouyinJson
}

/** Read a finite number from an unknown value, defaulting to `fallback`. */
function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback
}

/** Read a string from an unknown value, defaulting to an empty string. */
function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

/** Read the first string URL from a Douyin `url_list` field. */
function urlListFirst(value: unknown): string {
  const record = asRecord(value)
  const list = record?.url_list
  if (Array.isArray(list)) {
    for (const entry of list) {
      if (typeof entry === 'string' && entry !== '') return entry
    }
  }
  return ''
}

/** Normalize a Douyin author object. */
function normalizeAuthor(value: unknown): DouyinAuthor {
  const record = asRecord(value)
  return {
    uid: str(record?.uid),
    secUid: str(record?.sec_uid),
    nickname: str(record?.nickname),
    avatar: urlListFirst(record?.avatar_thumb),
  }
}

/** Normalize one Douyin aweme JSON object into a model-facing video row. */
export function normalizeAweme(value: unknown): DouyinVideo | undefined {
  const item = asRecord(value)
  if (item === undefined) return undefined
  const id = str(item.aweme_id)
  if (id === '') return undefined
  const video = asRecord(item.video)
  const stats = asRecord(item.statistics)
  const share = asRecord(item.share_info)
  return {
    id,
    desc: str(item.desc),
    createTime: num(item.create_time),
    durationMs: num(video?.duration, num(item.duration)),
    author: normalizeAuthor(item.author),
    stats: {
      diggCount: num(stats?.digg_count),
      commentCount: num(stats?.comment_count),
      collectCount: num(stats?.collect_count),
      shareCount: num(stats?.share_count),
      playCount: num(stats?.play_count),
    },
    cover: urlListFirst(video?.cover) || urlListFirst(video?.origin_cover) || urlListFirst(video?.raw_cover),
    videoUrl: urlListFirst(video?.play_addr) || urlListFirst(video?.play_addr_lowbr),
    shareUrl: str(share?.share_url),
  }
}

/**
 * Parse a search envelope from the general search tab endpoint
 * (`/aweme/v1/web/general/search/single/`) or the browser fallback
 * (`/aweme/v1/web/search/item/`). Video rows live in `data[].aweme_info`
 * (with occasional `data[].aweme_list` batches); a top-level `aweme_list` is
 * also accepted.
 * @param json - decoded search response envelope.
 * @returns normalized video rows plus the next cursor and `hasMore` flag.
 */
export function parseSearchResponse(json: unknown): DouyinSearchResult {
  const record = asRecord(json) ?? {}
  const items: DouyinVideo[] = []
  const seen = new Set<string>()
  const push = (value: unknown): void => {
    const video = normalizeAweme(value)
    if (video === undefined || seen.has(video.id)) return
    seen.add(video.id)
    items.push(video)
  }
  const data = record.data
  if (Array.isArray(data)) {
    for (const entry of data) {
      const row = asRecord(entry)
      if (row === undefined) continue
      if (row.aweme_info !== undefined) push(row.aweme_info)
      if (Array.isArray(row.aweme_list)) {
        for (const nested of row.aweme_list) push(nested)
      }
    }
  }
  if (Array.isArray(record.aweme_list)) {
    for (const nested of record.aweme_list) push(nested)
  }
  const rawMore = record.has_more
  return {
    items,
    cursor: num(record.cursor),
    hasMore: rawMore === true || rawMore === 1 || rawMore === '1',
  }
}

/**
 * Parse a comment-list envelope (`/aweme/v1/web/comment/list/`).
 * @param json - decoded comment response envelope.
 * @returns normalized comments plus `cursor`, `hasMore`, and `total`.
 */
export function parseCommentsResponse(json: unknown): DouyinCommentsResult {
  const record = asRecord(json) ?? {}
  const comments: DouyinComment[] = []
  if (Array.isArray(record.comments)) {
    for (const entry of record.comments) {
      const comment = asRecord(entry)
      if (comment === undefined) continue
      const id = str(comment.cid)
      if (id === '') continue
      comments.push({
        id,
        text: str(comment.text),
        createTime: num(comment.create_time),
        diggCount: num(comment.digg_count),
        replyCount: num(comment.reply_comment_total),
        ipLabel: str(comment.ip_label),
        author: normalizeAuthor(comment.user),
      })
    }
  }
  const rawMore = record.has_more
  return {
    comments,
    cursor: num(record.cursor),
    hasMore: rawMore === true || rawMore === 1 || rawMore === '1',
    total: num(record.total),
  }
}

/**
 * Parse the self-profile envelope (`/aweme/v1/web/user/profile/self/`).
 * @param json - decoded profile response envelope.
 * @returns the logged-in identity; `loggedIn` is false when the envelope has no `user`.
 */
export function parseSelfResponse(json: unknown): DouyinSelfInfo {
  const record = asRecord(json) ?? {}
  const user = asRecord(record.user)
  const uid = str(user?.uid)
  return {
    loggedIn: user !== undefined && uid !== '',
    uid,
    nickname: str(user?.nickname),
    uniqueId: str(user?.unique_id) || str(user?.short_id),
    secUid: str(user?.sec_uid),
  }
}

/** Options for {@link DouyinClient}. */
export interface DouyinClientOptions {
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
  /** User agent used for both the signing fingerprint and request headers. */
  userAgent?: string
  /** Web id (`webid`) query value; omitted when empty. */
  webId?: string
  /** `msToken` query value; omitted when empty and no generator is injected. */
  msToken?: string
  /** Generator for a fresh `msToken`; defaults to `abogus`'s `getMsToken`. */
  msTokenProvider?: (userAgent: string) => Promise<string>
}

/** Signed Douyin web client. */
export class DouyinClient {
  private readonly options: DouyinClientOptions
  private readonly userAgent: string
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number
  private jar: Record<string, string>
  private requestDelayMs: number
  private timeoutMs: number
  private lastRequestAt = 0
  private msToken: string
  private webId: string

  /**
   * Create a client around a cookie jar.
   * @param options - client configuration, cookie jar, and injectable transport hooks.
   */
  constructor(options: DouyinClientOptions = {}) {
    this.options = options
    this.userAgent = options.userAgent ?? DOUYIN_USER_AGENT
    this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
    this.now = options.now ?? (() => Date.now())
    this.requestDelayMs = Math.max(0, options.requestDelayMs ?? DEFAULT_REQUEST_DELAY_MS)
    this.timeoutMs = Math.max(1000, options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS)
    this.jar = {}
    if (options.cookies !== undefined) this.setCookies(options.cookies)
    this.msToken = options.msToken ?? this.jar.msToken ?? ''
    this.webId = options.webId ?? this.jar.webid ?? ''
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

  /** Whether the jar carries a login cookie (`sessionid` or `sid_tt`). */
  hasLoginCookie(): boolean {
    return ((this.jar.sessionid ?? '') !== '') || ((this.jar.sid_tt ?? '') !== '')
  }

  /** Change the minimum request interval used by later requests. */
  setRequestDelayMs(ms: number): void {
    this.requestDelayMs = Math.max(0, ms)
  }

  /** Change the per-request timeout used by later requests. */
  setTimeoutMs(ms: number): void {
    this.timeoutMs = Math.max(1000, ms)
  }

  /** Obtain the `msToken` used in query signing, generating one on first use when possible. */
  private async resolveMsToken(): Promise<string> {
    if (this.msToken !== '') return this.msToken
    const provider = this.options.msTokenProvider ?? (async (userAgent: string) => {
      const { getMsToken } = await import('abogus')
      return getMsToken(undefined, userAgent)
    })
    try {
      this.msToken = await provider(this.userAgent)
    } catch {
      // A missing msToken only weakens the request fingerprint; the request still carries all other web params.
      this.msToken = ''
    }
    return this.msToken
  }

  /** The baseline browser web parameters included in every signed request. */
  private webParams(msToken: string): Record<string, string> {
    const uifid = this.jar.UIFID ?? this.jar.UIFID_TEMP ?? ''
    const verifyFp = this.jar.s_v_web_id ?? ''
    const params: Record<string, string> = {
      device_platform: 'webapp',
      aid: '6383',
      channel: 'channel_pc_web',
      update_version_code: '170400',
      pc_client_type: '1',
      pc_libra_divert: 'Windows',
      support_h265: '1',
      support_dash: '1',
      cpu_core_num: '16',
      version_code: '170400',
      version_name: '17.4.0',
      cookie_enabled: 'true',
      screen_width: '1440',
      screen_height: '900',
      browser_language: 'zh-CN',
      browser_platform: 'Win32',
      browser_name: 'Chrome',
      browser_version: '158.0.0.0',
      browser_online: 'true',
      engine_name: 'Blink',
      engine_version: '158.0.0.0',
      os_name: 'Windows',
      os_version: '10',
      device_memory: '32',
      platform: 'PC',
      downlink: '10',
      effective_type: '4g',
      round_trip_time: '100',
    }
    if (this.webId !== '') params.webid = this.webId
    if (uifid !== '') params.uifid = uifid
    if (msToken !== '') params.msToken = msToken
    if (verifyFp !== '') {
      params.verifyFp = verifyFp
      params.fp = verifyFp
    }
    return params
  }

  /** Build the full request URL for one endpoint; signs with `a_bogus` unless `sign` is false. */
  private async requestUrl(path: string, params: Record<string, string>, sign = true): Promise<string> {
    const msToken = await this.resolveMsToken()
    const full: Record<string, string> = { ...params, ...this.webParams(msToken) }
    if (!sign) return DOUYIN_API_HOST + path + '?' + new URLSearchParams(full).toString()
    const { searchParams, aBogus } = signParams(full, { url: DOUYIN_API_HOST + path, body: '', userAgent: this.userAgent })
    searchParams.set('a_bogus', aBogus)
    return DOUYIN_API_HOST + path + '?' + searchParams.toString()
  }

  /** Browser-like request headers for a signed API call. */
  private headers(): Record<string, string> {
    const uifid = this.jar.UIFID ?? this.jar.UIFID_TEMP ?? ''
    const headers: Record<string, string> = {
      accept: 'application/json, text/plain, */*',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      referer: `${DOUYIN_API_HOST}/`,
      'user-agent': this.userAgent,
    }
    const cookie = Object.entries(this.jar).filter(([, value]) => value !== '').map(([name, value]) => `${name}=${value}`).join('; ')
    if (cookie !== '') headers.cookie = cookie
    if (uifid !== '') headers.uifid = uifid
    return headers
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

  /** Send one GET request (signed with `a_bogus` by default) and return its decoded JSON envelope. */
  private async requestJson<T>(path: string, params: Record<string, string>, options: { sign?: boolean } = {}): Promise<T> {
    await this.throttle()
    const url = await this.requestUrl(path, params, options.sign ?? true)
    const fetchImpl = this.options.fetch ?? globalThis.fetch
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, this.timeoutMs)
    let response: Response
    try {
      response = await fetchImpl(url, { method: 'GET', headers: this.headers(), signal: controller.signal })
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError'
      throw new DouyinApiError(aborted ? `抖音请求超时（${this.timeoutMs}ms）。` : '抖音请求失败：网络错误或超时。', { status: 0, cause: error })
    } finally {
      clearTimeout(timer)
    }
    this.mergeSetCookies(response.headers)
    const status = response.status
    if (status === 429) {
      throw new DouyinApiError('抖音接口请求过于频繁（HTTP 429），请降低频率后稍后再试。', { status })
    }
    const text = await response.text()
    if (status >= 400) {
      if (text.includes('ArgusSecurityPlugin') || text.includes('Signature Not Found')) {
        throw new DouyinVerifyError(`抖音风控校验未通过（${text.trim() === '' ? 'ArgusSecurityPlugin' : text.trim().slice(0, 120)}）：该接口需要浏览器 secsdk 签名，当前连接器无法直接读取。`, { status })
      }
      throw new DouyinApiError(`抖音接口返回错误（HTTP ${String(status)}）${text === '' ? '' : `：${text.slice(0, 160)}`}`, { status })
    }
    if (text.trim() === '') {
      throw new DouyinApiError(`抖音接口返回了空响应（HTTP ${String(status)}）：页面可能要求人机校验或该接口暂不可用。`, { status })
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text) as unknown
    } catch (error) {
      throw new DouyinApiError('抖音接口返回了无法解析的响应。', { status, cause: error })
    }
    const record = asRecord(parsed)
    if (record === undefined) throw new DouyinApiError('抖音接口返回了非对象响应。', { status })
    const code = num(record.status_code)
    if (code !== 0) {
      const message = str(record.status_msg) || str(record.message)
      if (code === 8 || message.includes('登录')) {
        throw new DouyinApiError('抖音登录态无效或已过期，请在「连接器 → 抖音」页面重新导入登录 Cookie。', { status, code, details: record })
      }
      throw new DouyinApiError(`抖音接口返回错误（status_code=${String(code)}）${message === '' ? '' : `：${message}`}`, { status, code, details: record })
    }
    const nil = asRecord(record.search_nil_info)
    if (str(nil?.search_nil_type) === 'verify_check') {
      throw new DouyinVerifyError('抖音接口要求人机校验（verify_check）：搜索接口触发了风控校验或处于冷却期，请稍后再试，不要高频重试。', { status, details: record })
    }
    return parsed as T
  }

  /**
   * Verify the logged-in account through the signed self-profile endpoint.
   * @returns the account identity; `loggedIn` is false for a guest session.
   */
  async selfInfo(): Promise<DouyinSelfInfo> {
    const json = await this.requestJson<DouyinJson>('/aweme/v1/web/user/profile/self/', {})
    return parseSelfResponse(json)
  }

  /**
   * Search public Douyin videos by keyword through the general search tab
   * endpoint. The endpoint takes the browser web parameters without `a_bogus`
   * and accepts up to 20 rows per page; after a couple of successful searches
   * Douyin may answer `verify_check` for a cooldown window.
   * @param keyword - search keyword.
   * @param options - offset, page size, sort, and publish-time filter.
   * @returns normalized video rows plus the next cursor and `hasMore`.
   */
  async searchVideos(keyword: string, options: DouyinSearchOptions = {}): Promise<DouyinSearchResult> {
    const clean = keyword.trim()
    if (clean === '') throw new Error('搜索关键词 keyword 不能为空。')
    const count = Math.min(20, Math.max(1, Math.floor(options.count ?? 16)))
    const offset = Math.max(0, Math.floor(options.offset ?? 0))
    const sort = options.sort ?? 'general'
    const publishTime = options.publishTime ?? 'all'
    const filtered = sort !== 'general' || publishTime !== 'all'
    const params: Record<string, string> = {
      search_channel: 'aweme_general',
      enable_history: '1',
      keyword: clean,
      search_source: 'tab_search',
      query_correct_type: '1',
      is_filter_search: filtered ? '1' : '0',
      from_group_id: '',
      disable_rs: '0',
      offset: String(offset),
      count: String(count),
      need_filter_settings: '1',
      list_type: 'multi',
      type: 'video',
    }
    if (filtered) {
      params.sort_type = SORT_VALUES[sort]
      params.publish_time = PUBLISH_TIME_VALUES[publishTime]
    }
    const json = await this.requestJson<DouyinJson>('/aweme/v1/web/general/search/single/', params, { sign: false })
    return parseSearchResponse(json)
  }

  /**
   * Read one video's detail through the web detail endpoint.
   * @param awemeId - the video/aweme id.
   * @returns the normalized video, or `undefined` when the response carries no detail.
   */
  async getVideo(awemeId: string): Promise<DouyinVideo | undefined> {
    const id = awemeId.trim()
    if (id === '') throw new Error('视频 ID aweme_id 不能为空。')
    const json = await this.requestJson<DouyinJson>('/aweme/v1/web/aweme/detail/', { aweme_id: id })
    return normalizeAweme(json.aweme_detail)
  }

  /**
   * Read one page of comments for a video.
   * @param awemeId - the video/aweme id.
   * @param options - paging cursor and page size.
   * @returns normalized comments plus `cursor`, `hasMore`, and `total`.
   */
  async getComments(awemeId: string, options: DouyinCommentsOptions = {}): Promise<DouyinCommentsResult> {
    const id = awemeId.trim()
    if (id === '') throw new Error('视频 ID aweme_id 不能为空。')
    const count = Math.min(50, Math.max(1, Math.floor(options.count ?? 20)))
    const cursor = Math.max(0, Math.floor(options.cursor ?? 0))
    const json = await this.requestJson<DouyinJson>('/aweme/v1/web/comment/list/', {
      aweme_id: id,
      cursor: String(cursor),
      count: String(count),
      item_type: '0',
    })
    return parseCommentsResponse(json)
  }
}
