/**
 * Xiaohongshu web API client: xhshow-ts request signing, cookie jar, response
 * envelope handling, QR-code login, read endpoints, note/comment/user write
 * actions, image publishing, and own-note management. No browser or embedded
 * webview is involved.
 * @module @sparkelf/dsh-xiaohongshu/protocol
 */
import { CryptoConfig, SessionManager, Xhshow } from '@ikenxuan/xhshow-ts'
import { RED_CAPTCHA_CHECK_PATH, RED_CAPTCHA_REGISTER_PATH } from './captcha.ts'

/** Desktop Chrome user agent used for both the signing config and request headers. */
export const XHS_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** Host of the signed Xiaohongshu web API. */
export const XHS_API_HOST = 'https://edith.xiaohongshu.com'

/** Host of the Xiaohongshu creator platform API. */
export const XHS_CREATOR_HOST = 'https://creator.xiaohongshu.com'

/** App id the web client signs with. */
const XHS_APP_ID = 'xhs-pc-web'

/** App id used by creator-platform XYW signatures. */
const XHS_CREATOR_APP_ID = 'ugc'

/** Default object-storage upload host when a permit omits `uploadAddr`. */
const XHS_UPLOAD_HOST_FALLBACK = 'ros-upload.xiaohongshu.com'

/** Origin and referer sent on creator-platform requests. */
const XHS_CREATOR_HEADERS: Readonly<Record<string, string>> = {
  origin: XHS_CREATOR_HOST,
  referer: `${XHS_CREATOR_HOST}/`,
}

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

/** One topic entry resolved for publishing. */
export interface XhsTopic {
  id: string
  name: string
  type: 'topic'
}

/** One note row in the current account's own note list. */
export interface XhsMyNote {
  id: string
  title: string
  type: string
  status: string
  likedCount?: number
  collectedCount?: number
  commentCount?: number
  shareCount?: number
  viewCount?: number
  cover: string
  xsecToken: string
  createTime?: number
}

/** One page of the current account's own notes. */
export interface XhsMyNotesResult {
  notes: XhsMyNote[]
  page: number
  hasMore: boolean
  /** Which endpoint produced the rows: the creator platform or the web profile fallback. */
  source: 'creator' | 'web'
}

/** One image buffer prepared for a publish request. */
export interface XhsUploadImage {
  data: Uint8Array
  contentType: 'image/jpeg' | 'image/png'
  mimeType: string
}

/** Input for publishing an image (normal) note. */
export interface XhsPublishImageOptions {
  title: string
  desc: string
  images: readonly XhsUploadImage[]
  topics?: readonly string[]
  private?: boolean
}

/** Result of a publish request. */
export interface XhsPublishImageResult {
  noteId: string
  url: string
  title: string
  private: boolean
  imageCount: number
  fileIds: string[]
  topicNames: string[]
  raw: XhsJson
}

/** Result of a note-level write action. */
export interface XhsWriteResult {
  noteId: string
  data: XhsJson
}

/** Result of posting a comment or reply. */
export interface XhsCommentWriteResult extends XhsWriteResult {
  commentId: string
  targetCommentId: string
}

/** Result of a comment-level write action. */
export interface XhsCommentActionResult extends XhsWriteResult {
  commentId: string
}

/** Result of a follow or unfollow action. */
export interface XhsFollowResult {
  userId: string
  following: boolean
  data: XhsJson
}

/** Result of deleting one of the current account's notes. */
export interface XhsDeleteNoteResult {
  noteId: string
  deleted: boolean
  data: XhsJson
}

/** One upload permit returned by the creator upload-authorization endpoint. */
interface XhsUploadPermit {
  fileId: string
  token: string
  uploadAddr: string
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
    super(`小红书要求人机验证（verifytype=${verifyType}${verifyUuid === '' ? '' : `，verifyuuid=${verifyUuid}`}），请调用 xhs_captcha_solve 获取旋转验证码并提交角度，或降低请求频率并稍后重试。`, {
      status,
      code: status,
      details: { verifyType, verifyUuid },
    })
    this.name = 'XhsVerifyError'
    this.verifyType = verifyType
    this.verifyUuid = verifyUuid
  }
}

/** Latest HTTP 461/471 captcha challenge observed by an {@link XhsClient}. */
export interface XhsVerifyChallenge {
  /** Value of the `verifytype` response header. */
  verifyType: string
  /** Value of the `verifyuuid` response header. */
  verifyUuid: string
  /** HTTP status that carried the challenge (461 or 471). */
  status: number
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

/** Read one optional count, returning `undefined` when every candidate is absent. */
function optionalCount(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') return parseCount(value)
  }
  return undefined
}

/** First non-empty raw note array found in a creator note-list payload. */
function creatorNoteRows(data: XhsJson): unknown[] {
  for (const key of ['notes', 'note_list', 'list', 'items']) {
    const rows = asArray(data[key])
    if (rows.length > 0) return rows
  }
  return []
}

/**
 * Normalize a creator-platform `note/user/posted` payload into own-note rows.
 * @param data - response data object (an array payload is wrapped under `notes` by the caller).
 * @returns normalized rows and the server's `has_more` flag.
 */
export function normalizeCreatorNotes(data: XhsJson): { notes: XhsMyNote[]; hasMore: boolean } {
  const notes: XhsMyNote[] = []
  for (const raw of creatorNoteRows(data)) {
    const note = asJson(raw)
    const id = asText(note.note_id) || asText(note.id) || asText(note.noteId)
    if (id === '') continue
    const interact = asJson(note.interact_info ?? note.interactInfo)
    const cover = asJson(note.cover)
    const images = asArray(note.image_list ?? note.imageList)
    const row: XhsMyNote = {
      id,
      title: asText(note.title) || asText(note.display_title) || asText(note.displayTitle),
      type: asText(note.type) || asText(note.note_type) || asText(note.noteType),
      status: asText(note.status),
      cover: firstImageUrl(images) || asText(cover.url_default) || asText(cover.url),
      xsecToken: asText(note.xsec_token) || asText(note.xsecToken),
    }
    const liked = optionalCount(note.liked_count, note.likedCount, interact.liked_count, interact.likedCount)
    if (liked !== undefined) row.likedCount = liked
    const collected = optionalCount(note.collected_count, note.collectedCount, interact.collected_count, interact.collectedCount)
    if (collected !== undefined) row.collectedCount = collected
    const commented = optionalCount(note.comment_count, note.commentCount, interact.comment_count, interact.commentCount)
    if (commented !== undefined) row.commentCount = commented
    const shared = optionalCount(note.share_count, note.shareCount, interact.share_count, interact.shareCount)
    if (shared !== undefined) row.shareCount = shared
    const viewed = optionalCount(note.view_count, note.viewCount, note.read_count, note.readCount, note.reads)
    if (viewed !== undefined) row.viewCount = viewed
    const created = optionalCount(note.create_time, note.createTime, note.publish_time, note.publishTime)
    if (created !== undefined) row.createTime = created
    notes.push(row)
  }
  return {
    notes,
    hasMore: asBoolean(data.has_more) || asBoolean(data.hasMore),
  }
}

/** Convert public profile notes into own-note rows for the web fallback. */
function myNotesFromWeb(notes: readonly XhsUserNote[]): XhsMyNote[] {
  return notes.map(note => ({
    id: note.id,
    title: note.title,
    type: note.type,
    status: '',
    likedCount: note.likedCount,
    cover: note.cover,
    xsecToken: note.xsecToken,
  }))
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

/** Validate one required text parameter and return its trimmed value. */
function requireText(value: unknown, message: string): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (text === '') throw new XhsApiError(message)
  return text
}

/** Extract the created comment id from a comment/post response. */
function extractCommentId(data: XhsJson): string {
  return asText(data.comment_id) || asText(data.commentId) || asText(data.id) || asText(asJson(data.comment).id)
}

/** Extract the created note id from a note-creation response. */
function extractNoteId(data: XhsJson): string {
  const direct = asText(data.id) || asText(data.note_id) || asText(data.noteId)
  if (direct !== '') return direct
  const note = asJson(data.note)
  return asText(note.id) || asText(note.note_id)
}

/** Whether a failed creator-platform request may fall back to a web or alternate attempt. */
function isCreatorFallbackEligible(error: unknown): boolean {
  if (error instanceof XhsVerifyError) return false
  if (!(error instanceof XhsApiError)) return false
  return error.status !== 0 && error.status !== 429 && error.status !== 461 && error.status !== 471
}

/** Whether a failed topic lookup may fall back to a name-only topic entry. */
function isTopicFallbackEligible(error: unknown): boolean {
  if (error instanceof XhsVerifyError) return false
  if (!(error instanceof XhsApiError)) return false
  if (error.status === 0 || error.status === 429 || error.status === 461 || error.status === 471) return false
  if (error instanceof XhsSessionExpiredError) return false
  if (error.code === 300012 || error.code === 300015) return false
  return true
}

/** Expand every `uploadTempPermits` entry into per-file upload permits. */
function parseUploadPermits(data: XhsJson): XhsUploadPermit[] {
  const permits: XhsUploadPermit[] = []
  for (const raw of asArray(data.uploadTempPermits)) {
    const item = asJson(raw)
    const token = asText(item.token)
    if (token === '') continue
    const rawAddr = asText(item.uploadAddr)
    const uploadAddr = rawAddr === '' ? XHS_UPLOAD_HOST_FALLBACK : rawAddr
    for (const rawId of asArray(item.fileIds)) {
      const fileId = asText(rawId)
      if (fileId !== '') permits.push({ fileId, token, uploadAddr })
    }
  }
  return permits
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
  /** Target host; defaults to the edith web API host. */
  host?: 'edith' | 'creator'
  /** Signing app id; defaults to the web client's `xhs-pc-web`. */
  appId?: string
}

/** Xiaohongshu web and creator API client with a signed cookie jar. */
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
  private verifyChallenge: XhsVerifyChallenge | undefined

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
    this.verifyChallenge = undefined
  }

  /**
   * Latest captcha challenge observed from an HTTP 461/471 response.
   * @returns a copy of the captured verifytype/verifyuuid challenge, or `undefined`.
   */
  lastVerifyChallenge(): XhsVerifyChallenge | undefined {
    return this.verifyChallenge === undefined ? undefined : { ...this.verifyChallenge }
  }

  /** Clear the stored captcha challenge after a successful check. */
  clearVerifyChallenge(): void {
    this.verifyChallenge = undefined
  }

  /**
   * Request a redcaptcha rotation challenge for a 461/471 verify response.
   * @param body - register payload built by the captcha module.
   * @returns raw register data containing `rid` and encrypted `captchaInfo`.
   */
  async redCaptchaRegister(body: XhsJson): Promise<XhsJson> {
    return this.request<XhsJson>({ method: 'POST', path: RED_CAPTCHA_REGISTER_PATH, body })
  }

  /**
   * Submit an encrypted rotation-captcha answer to the redcaptcha check endpoint.
   * @param body - check payload built by the captcha module.
   * @returns raw check data containing `result.success`.
   */
  async redCaptchaCheck(body: XhsJson): Promise<XhsJson> {
    return this.request<XhsJson>({ method: 'POST', path: RED_CAPTCHA_CHECK_PATH, body })
  }

  /** Send a signed request, merge response cookies, and return the envelope data. */
  private async request<T>(spec: XhsRequestSpec): Promise<T> {
    await this.throttle()
    const params = spec.method === 'GET' ? cleanParams(spec.params) : undefined
    const signParams = params !== undefined && Object.keys(params).length > 0 ? params : undefined
    const body = spec.method === 'POST' ? (spec.body ?? {}) : undefined
    const signFormat = spec.signFormat ?? 'xys'
    const appId = spec.appId ?? XHS_APP_ID
    const signUser = this.userId === '' ? undefined : this.userId
    const signHeaders = spec.method === 'GET'
      ? this.xhs.signHeadersGet(spec.path, this.jar, appId, signParams, undefined, this.session, signFormat, signUser, spec.xRap === true)
      : this.xhs.signHeadersPost(spec.path, this.jar, appId, body, undefined, this.session, signFormat, signUser, spec.xRap === true)
    const query = spec.method === 'GET' && signParams !== undefined ? this.xhs.buildUrl(spec.path, signParams) : spec.path
    const url = (spec.host === 'creator' ? XHS_CREATOR_HOST : XHS_API_HOST) + query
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
      const verifyType = response.headers.get('verifytype') ?? 'unknown'
      const verifyUuid = response.headers.get('verifyuuid') ?? ''
      this.verifyChallenge = { verifyType, verifyUuid, status }
      throw new XhsVerifyError(verifyType, verifyUuid, status)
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

  /** Shared implementation for note-level write actions keyed by one note id. */
  private async postNoteAction(path: string, noteId: string, key: 'note_oid' | 'note_id' | 'note_ids'): Promise<XhsWriteResult> {
    const id = requireText(noteId, '笔记 ID note_id 不能为空。')
    const data = await this.request<XhsJson>({
      method: 'POST',
      path,
      body: { [key]: id },
    })
    return { noteId: id, data }
  }

  /** Like a note. */
  async likeNote(noteId: string): Promise<XhsWriteResult> {
    return await this.postNoteAction('/api/sns/web/v1/note/like', noteId, 'note_oid')
  }

  /** Remove the like from a note. */
  async unlikeNote(noteId: string): Promise<XhsWriteResult> {
    return await this.postNoteAction('/api/sns/web/v1/note/dislike', noteId, 'note_oid')
  }

  /** Collect (bookmark) a note. */
  async collectNote(noteId: string): Promise<XhsWriteResult> {
    return await this.postNoteAction('/api/sns/web/v1/note/collect', noteId, 'note_id')
  }

  /** Remove a note from collections. */
  async uncollectNote(noteId: string): Promise<XhsWriteResult> {
    return await this.postNoteAction('/api/sns/web/v1/note/uncollect', noteId, 'note_ids')
  }

  /**
   * Post a comment on a note, or reply to an existing comment.
   * @param noteId - target note id.
   * @param content - comment text.
   * @param targetCommentId - when non-empty, the comment being replied to.
   * @returns the note id, created comment id (when returned), target id, and raw data.
   */
  async commentNote(noteId: string, content: string, targetCommentId = ''): Promise<XhsCommentWriteResult> {
    const id = requireText(noteId, '笔记 ID note_id 不能为空。')
    const text = requireText(content, '评论内容 content 不能为空。')
    const target = targetCommentId.trim()
    const body: XhsJson = { note_id: id, content: text, at_users: [] }
    if (target !== '') body.target_comment_id = target
    const data = await this.request<XhsJson>({
      method: 'POST',
      path: '/api/sns/web/v1/comment/post',
      body,
    })
    return { noteId: id, commentId: extractCommentId(data), targetCommentId: target, data }
  }

  /** Delete one of the current account's own comments on a note. */
  async deleteComment(noteId: string, commentId: string): Promise<XhsCommentActionResult> {
    const id = requireText(noteId, '笔记 ID note_id 不能为空。')
    const comment = requireText(commentId, '评论 ID comment_id 不能为空。')
    const data = await this.request<XhsJson>({
      method: 'POST',
      path: '/api/sns/web/v1/comment/delete',
      body: { note_id: id, comment_id: comment },
    })
    return { noteId: id, commentId: comment, data }
  }

  /** Shared implementation for comment-level like and unlike actions. */
  private async postCommentAction(path: string, noteId: string, commentId: string): Promise<XhsCommentActionResult> {
    const id = requireText(noteId, '笔记 ID note_id 不能为空。')
    const comment = requireText(commentId, '评论 ID comment_id 不能为空。')
    const data = await this.request<XhsJson>({
      method: 'POST',
      path,
      body: { note_id: id, comment_id: comment },
    })
    return { noteId: id, commentId: comment, data }
  }

  /** Like a comment. */
  async likeComment(noteId: string, commentId: string): Promise<XhsCommentActionResult> {
    return await this.postCommentAction('/api/sns/web/v1/comment/like', noteId, commentId)
  }

  /** Remove the like from a comment. */
  async unlikeComment(noteId: string, commentId: string): Promise<XhsCommentActionResult> {
    return await this.postCommentAction('/api/sns/web/v1/comment/dislike', noteId, commentId)
  }

  /** Follow or unfollow a user. */
  private async postFollowAction(path: string, userId: string, following: boolean): Promise<XhsFollowResult> {
    const id = requireText(userId, '用户 ID user_id 不能为空。')
    const data = await this.request<XhsJson>({
      method: 'POST',
      path,
      body: { target_user_id: id },
    })
    return { userId: id, following, data }
  }

  /** Follow a user. */
  async followUser(userId: string): Promise<XhsFollowResult> {
    return await this.postFollowAction('/api/sns/web/v1/user/follow', userId, true)
  }

  /** Unfollow a user. */
  async unfollowUser(userId: string): Promise<XhsFollowResult> {
    return await this.postFollowAction('/api/sns/web/v1/user/unfollow', userId, false)
  }

  /**
   * List the current account's own notes. Tries the creator-platform endpoint
   * (with the legacy creator path and the public profile endpoint as fallbacks).
   * @param options - creator tab and zero-based page.
   * @returns own-note rows with the source endpoint recorded.
   */
  async getMyNotes(options: { tab?: number; page?: number } = {}): Promise<XhsMyNotesResult> {
    const tab = Math.max(0, Math.floor(options.tab ?? 0))
    const page = Math.max(0, Math.floor(options.page ?? 0))
    const params = { tab, page }
    const creatorRequest = (path: string): XhsRequestSpec => ({
      method: 'GET',
      path,
      params,
      host: 'creator',
      appId: XHS_CREATOR_APP_ID,
      signFormat: 'xyw',
      headers: { ...XHS_CREATOR_HEADERS },
    })
    try {
      const data = await this.request<XhsJson | unknown[]>(creatorRequest('/api/galaxy/v2/creator/note/user/posted'))
      const payload = Array.isArray(data) ? { notes: data } : data
      return { ...normalizeCreatorNotes(payload), page, source: 'creator' }
    } catch (error) {
      if (!isCreatorFallbackEligible(error)) throw error
      if (error instanceof XhsApiError && (error.status === 404 || error.status === 405)) {
        try {
          const legacy = await this.request<XhsJson | unknown[]>(creatorRequest('/api/galaxy/creator/note/user/posted'))
          const payload = Array.isArray(legacy) ? { notes: legacy } : legacy
          return { ...normalizeCreatorNotes(payload), page, source: 'creator' }
        } catch (legacyError) {
          if (!isCreatorFallbackEligible(legacyError)) throw legacyError
        }
      }
    }
    const self = await this.selfInfo()
    if (self.guest || self.userId === '') {
      throw new XhsSessionExpiredError('小红书登录已过期，无法读取“我的笔记”，请重新扫码登录。')
    }
    const fallback = await this.getUserNotes(self.userId)
    return { notes: myNotesFromWeb(fallback.notes), page, hasMore: fallback.hasMore, source: 'web' }
  }

  /**
   * Delete one of the current account's notes through the creator-platform
   * endpoint. The endpoint is not guaranteed by Xiaohongshu; failures explain
   * that deletion is unconfirmed rather than reporting success.
   * @param noteId - note id to delete.
   * @returns the deleted note id and raw response data.
   */
  async deleteNote(noteId: string): Promise<XhsDeleteNoteResult> {
    const id = requireText(noteId, '笔记 ID note_id 不能为空。')
    try {
      const data = await this.request<XhsJson>({
        method: 'POST',
        path: '/api/galaxy/creator/note/delete',
        body: { note_id: id },
        host: 'creator',
        appId: XHS_CREATOR_APP_ID,
        signFormat: 'xyw',
        headers: { ...XHS_CREATOR_HEADERS },
      })
      return { noteId: id, deleted: true, data }
    } catch (error) {
      if (error instanceof XhsVerifyError) throw error
      if (error instanceof XhsApiError && (error.status === 0 || error.status === 429 || error.status === 461 || error.status === 471)) throw error
      const detail = error instanceof Error ? error.message : String(error)
      const missingEndpoint = error instanceof XhsApiError && (error.status === 404 || error.status === 405)
      const hint = missingEndpoint
        ? '小红书创作者平台删除接口当前不可用或已变更，笔记未被确认删除；请到小红书创作者平台网页版手动删除。'
        : '删除笔记失败，笔记可能未被删除；当前登录态可能缺少创作者平台权限，或删除接口已变更。请先用 xhs_my_notes 确认笔记是否仍存在，必要时到创作者平台网页版手动删除。'
      throw new XhsApiError(`${hint}（原始错误：${detail}）`, {
        status: error instanceof XhsApiError ? error.status : 0,
        code: error instanceof XhsApiError ? error.code : undefined,
        details: error instanceof XhsApiError ? error.details : undefined,
        cause: error,
      })
    }
  }

  /**
   * Resolve topic names through the creator topic-search endpoint.
   * @param keyword - topic keyword.
   * @returns normalized topic entries; empty keyword returns no rows.
   */
  async searchTopics(keyword: string): Promise<XhsTopic[]> {
    const kw = keyword.trim()
    if (kw === '') return []
    const data = await this.request<XhsJson | unknown[]>({
      method: 'POST',
      path: '/web_api/sns/v1/search/topic',
      body: {
        keyword: kw,
        suggest_topic_request: { title: '', desc: '' },
        page: { page_size: 20, page: 1 },
      },
    })
    const rawTopics = Array.isArray(data) ? data : asArray(data.topic_info_dtos)
    const topics: XhsTopic[] = []
    for (const raw of rawTopics) {
      const item = asJson(raw)
      const name = asText(item.name) || asText(item.topic_name)
      const id = asText(item.id) || asText(item.topic_id)
      if (name === '' && id === '') continue
      topics.push({ id, name: name === '' ? kw : name, type: 'topic' })
    }
    return topics
  }

  /** Resolve one topic name, falling back to an id-less topic entry when lookup is unavailable. */
  private async resolveTopic(name: string): Promise<XhsTopic> {
    const keyword = name.trim()
    try {
      const topics = await this.searchTopics(keyword)
      const lower = keyword.toLowerCase()
      const exact = topics.find(topic => topic.name.trim().toLowerCase() === lower)
      const match = exact ?? topics.find(topic => topic.id !== '') ?? topics[0]
      if (match !== undefined) return { id: match.id, name: keyword, type: 'topic' }
    } catch (error) {
      if (!isTopicFallbackEligible(error)) throw error
    }
    return { id: '', name: keyword, type: 'topic' }
  }

  /** Request one batch of upload permits, trying the documented host/signature variants in order. */
  private async requestUploadPermitBatch(scene: 'image' | 'video', count: number): Promise<XhsUploadPermit[]> {
    const params = { biz_name: 'spectrum', scene, file_count: count, version: '1', source: 'web' }
    const attempts: XhsRequestSpec[] = [
      {
        method: 'GET',
        path: '/api/media/v1/upload/web/permit',
        params,
        host: 'edith',
        appId: XHS_CREATOR_APP_ID,
        signFormat: 'xyw',
        headers: { ...XHS_CREATOR_HEADERS },
      },
      {
        method: 'GET',
        path: '/api/media/v1/upload/web/permit',
        params,
        host: 'creator',
        appId: XHS_CREATOR_APP_ID,
        signFormat: 'xyw',
        headers: { ...XHS_CREATOR_HEADERS },
      },
      {
        method: 'GET',
        path: '/api/media/v1/upload/web/permit',
        params,
        host: 'edith',
        headers: { ...XHS_CREATOR_HEADERS },
      },
    ]
    let lastError: unknown
    for (const spec of attempts) {
      try {
        const data = await this.request<XhsJson>(spec)
        const permits = parseUploadPermits(data)
        if (permits.length > 0) return permits
        throw new XhsApiError('小红书上传授权获取失败：接口未返回 uploadTempPermits。', { details: data })
      } catch (error) {
        if (!isCreatorFallbackEligible(error)) throw error
        lastError = error
      }
    }
    if (lastError instanceof XhsApiError && [401, 403, 404, 405, 406].includes(lastError.status)) {
      throw new XhsApiError(
        `小红书上传授权获取失败（HTTP ${String(lastError.status)}）：当前登录态可能缺少创作者平台权限，或上传接口已变更；请重新扫码登录或稍后重试。`,
        { status: lastError.status, code: lastError.code, details: lastError.details, cause: lastError },
      )
    }
    throw lastError
  }

  /** Collect `count` upload permits, requesting additional batches when a response returns fewer. */
  private async getUploadPermits(scene: 'image' | 'video', count: number): Promise<XhsUploadPermit[]> {
    const permits: XhsUploadPermit[] = []
    let attempts = 0
    while (permits.length < count && attempts < count) {
      attempts += 1
      const batch = await this.requestUploadPermitBatch(scene, count - permits.length)
      if (batch.length === 0) break
      permits.push(...batch)
    }
    if (permits.length < count) {
      throw new XhsApiError(`小红书上传授权数量不足：需要 ${String(count)} 个，实际获得 ${String(permits.length)} 个。`)
    }
    return permits.slice(0, count)
  }

  /** PUT one image to object storage using its upload permit. */
  private async uploadImageFile(permit: XhsUploadPermit, image: XhsUploadImage): Promise<void> {
    await this.throttle()
    const base = /^https?:\/\//u.test(permit.uploadAddr)
      ? permit.uploadAddr.replace(/\/+$/u, '')
      : `https://${permit.uploadAddr.replace(/\/+$/u, '')}`
    const url = `${base}/${permit.fileId}`
    const fetchImpl = this.options.fetch ?? globalThis.fetch
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, this.timeoutMs)
    let response: Response
    try {
      response = await fetchImpl(url, {
        method: 'PUT',
        headers: {
          'user-agent': this.userAgent,
          'content-type': image.contentType,
          'x-cos-security-token': permit.token,
          referer: `${XHS_CREATOR_HOST}/`,
        },
        body: Buffer.from(image.data),
        signal: controller.signal,
      })
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError'
      throw new XhsApiError(aborted ? `小红书图片上传超时（${this.timeoutMs}ms）。` : '小红书图片上传失败：网络错误或超时。', { status: 0, cause: error })
    } finally {
      clearTimeout(timer)
    }
    if (response.status < 200 || response.status >= 300) {
      const text = await response.text().catch(() => '')
      throw new XhsApiError(`小红书图片上传失败（HTTP ${String(response.status)}）${text === '' ? '' : `：${text.slice(0, 200)}`}`, { status: response.status })
    }
  }

  /**
   * Publish one image (normal) note: request upload permits, upload each image
   * to object storage, resolve topics, and create the note on the web API.
   * @param options - title, description, image buffers, optional topics and private flag.
   * @returns the created note id/URL and upload identifiers.
   */
  async publishImageNote(options: XhsPublishImageOptions): Promise<XhsPublishImageResult> {
    const title = requireText(options.title, '笔记标题 title 不能为空。')
    const desc = options.desc ?? ''
    if (options.images.length === 0) throw new XhsApiError('发布图文笔记至少需要一张图片。')
    if (options.images.length > 18) throw new XhsApiError('图文笔记最多支持 18 张图片。')
    const permits = await this.getUploadPermits('image', options.images.length)
    const fileIds: string[] = []
    for (let index = 0; index < options.images.length; index += 1) {
      const image = options.images[index]!
      const permit = permits[index]!
      await this.uploadImageFile(permit, image)
      fileIds.push(permit.fileId)
    }
    const topicNames: string[] = []
    for (const raw of options.topics ?? []) {
      const name = raw.trim().replace(/^#+/u, '')
      if (name !== '' && !topicNames.includes(name)) topicNames.push(name)
    }
    const hashTag: XhsTopic[] = []
    for (const name of topicNames) hashTag.push(await this.resolveTopic(name))
    const isPrivate = options.private === true
    const businessBinds = {
      version: 1,
      noteId: 0,
      noteOrderBind: {},
      notePostTiming: { postTime: null },
      noteCollectionBind: { id: '' },
    }
    const images = options.images.map((image, index) => ({
      file_id: fileIds[index]!,
      metadata: { source: -1 },
      stickers: { version: 2, floating: [] },
      extra_info_json: JSON.stringify({ mimeType: image.mimeType }),
    }))
    const data = await this.request<XhsJson>({
      method: 'POST',
      path: '/web_api/sns/v2/note',
      headers: { origin: XHS_CREATOR_HOST, referer: `${XHS_CREATOR_HOST}/` },
      body: {
        common: {
          type: 'normal',
          title,
          desc,
          note_id: '',
          source: '{"type":"web","ids":"","extraInfo":"{\\"subType\\":\\"official\\"}"}',
          business_binds: JSON.stringify(businessBinds),
          ats: [],
          hash_tag: hashTag,
          post_loc: {},
          privacy_info: { op_type: 1, type: isPrivate ? 1 : 0 },
        },
        image_info: { images },
        video_info: null,
      },
    })
    const noteId = extractNoteId(data)
    return {
      noteId,
      url: noteId === '' ? '' : `https://www.xiaohongshu.com/explore/${noteId}`,
      title,
      private: isPrivate,
      imageCount: options.images.length,
      fileIds,
      topicNames: hashTag.map(topic => topic.name),
      raw: data,
    }
  }
}
