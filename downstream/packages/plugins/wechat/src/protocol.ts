/**
 * The WeChatFerry bridge HTTP contract and its pure decision logic: version-pin
 * validation, inbound admission, bounded dedup, reconnect backoff, and send
 * rate limiting. Everything here is deterministic and unit-testable without a
 * network or a DSH runtime.
 * @module @sparkelf/dsh-wechat/protocol
 */

/** One status read of the Windows-side bridge service. */
export interface ServiceStatus {
  /** Service implementation name, e.g. `wechat-bridge`. */
  service: string
  /** Transport mode the service runs: WeChatFerry hook, the WeChat 4.2 hook adapter, or wxauto UI automation. */
  mode: 'wcf' | 'hook4' | 'wxauto'
  /** The WeChat PC client version the service detected. */
  wechatVersion: string
  /** The WeChatFerry SDK version the service loaded. */
  wcfVersion: string
  /** Whether the sacrificial account is logged in on the Windows client. */
  loggedIn: boolean
  /** The logged-in account's wxid; empty while logged out. */
  wxid: string
  /** The logged-in account's display name; empty while logged out. */
  nickname: string
  /** The service-side hard kill switch state. */
  killSwitch: boolean
}

/** One group chat the service can see. */
export interface GroupInfo {
  roomId: string
  name: string
  memberCount: number
}

/** Quoted-message facts exposed on an inbound appmsg when its XML carries a refermsg. */
export interface QuoteInfo {
  /** Title or text of the referenced message. */
  title: string
  /** Reference id (refermsg svrid, or the referenced sender when no svrid is present). */
  ref: string
}

/** One inbound message event the service queues for the bridge. */
export interface InboundEvent {
  /** Platform message id; the dedup key. */
  id: string
  /** Unix seconds the platform stamped the message with. */
  ts: number
  /** Group room id (`…@chatroom`); empty for a private chat. */
  roomId: string
  senderWxid: string
  senderName: string
  /** Platform message type; `text` is the only type v1 bridges. */
  type: string
  text: string
  /** wxids the message @-mentioned; empty when none. */
  atList: string[]
  /** Whether the message @-mentioned the logged-in account (not @all). */
  isAtSelf: boolean
  /** Quoted-message facts parsed from an appmsg refermsg; absent when none. */
  quote?: QuoteInfo
}

/** One long-poll page of queued events. */
export interface EventsPage {
  events: InboundEvent[]
  nextCursor: string
}

/** The result of one outbound send. */
export interface SendResult {
  ok: boolean
  msgId?: string
  error?: string
}

/** The verified version pair v1 pins (WeChatFerry v39.5.2 release notes). */
export const DEFAULT_PINS = { wechatVersion: '3.9.12.51', wcfVersion: '39.5.2' } as const

/** Normalize a version spelling: an optional leading `v` and surrounding space. */
export function normalizeVersion(value: string): string {
  return value.trim().replace(/^v/iu, '')
}

/**
 * Validate the service-reported versions against the configured pins.
 * A mismatch refuses bridging: the hook is version-fragile and a wrong pair
 * silently misreads messages.
 */
export function checkVersionPin(
  status: Pick<ServiceStatus, 'wechatVersion' | 'wcfVersion'>,
  pins: { wechatVersion: string; wcfVersion: string },
): { ok: boolean; reason?: string } {
  const wechat = normalizeVersion(status.wechatVersion)
  const wcf = normalizeVersion(status.wcfVersion)
  if (wechat !== normalizeVersion(pins.wechatVersion)) {
    return { ok: false, reason: `WeChat client ${status.wechatVersion} does not match the pinned ${pins.wechatVersion}` }
  }
  if (wcf !== normalizeVersion(pins.wcfVersion)) {
    return { ok: false, reason: `WeChatFerry SDK ${status.wcfVersion} does not match the pinned ${pins.wcfVersion}` }
  }
  return { ok: true }
}

/** Whether a room id names a group chat. */
export function isGroupRoom(roomId: string): boolean {
  return roomId.endsWith('@chatroom')
}

/**
 * Resolve the optional at_wxids list and the at_all shorthand into the
 * bridge's atWxids entries. Entries are trimmed and deduplicated in order;
 * unknown entries stay verbatim so '@all' and other bridge-side tokens pass
 * through unchanged.
 */
export function resolveAtWxids(atWxids?: readonly string[], atAll?: boolean): string[] {
  const resolved: string[] = []
  for (const value of atWxids ?? []) {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    if (trimmed !== '' && !resolved.includes(trimmed)) resolved.push(trimmed)
  }
  if (atAll === true && !resolved.includes('@all')) resolved.push('@all')
  return resolved
}

/** Decode XML entities after CDATA unwrapping; unknown entities stay verbatim. */
function decodeXmlEntities(value: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (entity, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16)
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10)
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
    }
    return named[body.toLowerCase()] ?? entity
  })
}

/** Extract one XML tag's unwrapped text; returns empty when the tag is absent. */
function extractXmlTag(xml: string, tag: string): string {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'iu')
  const match = pattern.exec(xml)
  if (match === null) return ''
  const inner = (match[1] ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, '$1')
  return decodeXmlEntities(inner.replace(/<[^>]*>/gu, '')).trim()
}

/** Extract the quote facts of one refermsg body. */
function extractReferQuote(refer: string): QuoteInfo | undefined {
  const title = extractXmlTag(refer, 'title') || extractXmlTag(refer, 'content')
  const ref = extractXmlTag(refer, 'svrid') || extractXmlTag(refer, 'fromusr')
  if (title === '' && ref === '') return undefined
  return { title, ref }
}

/**
 * Parse an appmsg (type 49) content XML into its display title and optional
 * quoted-message facts.
 * @param xml - raw appmsg content.
 * @returns the title (empty when unparseable) and quote facts when a refermsg is present.
 */
export function parseAppmsgXml(xml: string): { title: string; quote?: QuoteInfo } {
  if (!xml.includes('<')) return { title: '' }
  const referMatch = /<refermsg(?:\s[^>]*)?>([\s\S]*?)<\/refermsg>/iu.exec(xml)
  const quote = referMatch === null ? undefined : extractReferQuote(referMatch[1] ?? '')
  const withoutRefer = xml.replace(/<refermsg(?:\s[^>]*)?>[\s\S]*?<\/refermsg>/iu, '')
  const title = extractXmlTag(withoutRefer, 'title')
  return { title, ...(quote === undefined ? {} : { quote }) }
}

/**
 * Normalize one bridge event: appmsg (type 49) text becomes its XML title when
 * parseable, its refermsg becomes `quote`, and a revokemsg sysmsg becomes type
 * `revoke`. Other events pass through unchanged.
 * @param event - one inbound event as the bridge queued it.
 * @returns the normalized event.
 */
export function normalizeInboundEvent(event: InboundEvent): InboundEvent {
  if (event.type === 'revoke') return event
  if (event.type === 'sysmsg' || event.type === '10000') {
    if (!/revokemsg/iu.test(event.text)) return event
    const replace = extractXmlTag(event.text, 'replacemsg')
    return { ...event, type: 'revoke', text: replace !== '' ? replace : event.text }
  }
  if (event.type !== 'appmsg' && event.type !== '49') return event
  const parsed = parseAppmsgXml(event.text)
  const looksLikeXml = /^\s*</u.test(event.text)
  const text = parsed.title !== '' ? parsed.title : looksLikeXml ? '' : event.text
  const quote = event.quote ?? parsed.quote
  return { ...event, text, ...(quote === undefined ? {} : { quote }) }
}

/** The admission inputs one inbound event is judged against. */
export interface AdmissionRule {
  /** The master kill switch; false admits nothing. */
  enabled: boolean
  /** The logged-in account wxid; empty admits nothing. */
  selfWxid: string
  /** The whitelisted room ids; empty admits nothing. */
  whitelist: ReadonlySet<string>
}

/**
 * Admit one inbound event: group text that @-mentions the bot, in a
 * whitelisted enabled group, while the bridge is on. @all never admits.
 */
export function admitEvent(event: InboundEvent, rule: AdmissionRule): boolean {
  if (!rule.enabled || rule.selfWxid === '') return false
  if (!rule.whitelist.has(event.roomId)) return false
  // Revoke notices are admitted in whitelisted rooms only so the router can
  // cache them as type `revoke`; they never enter a session or get a reply.
  if (event.type === 'revoke') return true
  if (event.type !== 'text' && event.type !== 'appmsg' && event.type !== '49') return false
  if (event.text.trim() === '') return false
  // A whitelisted group needs an @-mention; a whitelisted one-to-one chat admits any text.
  if (!isGroupRoom(event.roomId)) return true
  return event.isAtSelf || event.atList.includes(rule.selfWxid)
}

/** Bounded FIFO message-id dedup; the oldest ids fall out at capacity. */
export class SeenIds {
  private readonly order: string[] = []
  private readonly set = new Set<string>()

  constructor(private readonly capacity = 5000) {}

  has(id: string): boolean {
    return this.set.has(id)
  }

  add(id: string): void {
    if (this.set.has(id)) return
    this.set.add(id)
    this.order.push(id)
    while (this.order.length > this.capacity) {
      const oldest = this.order.shift()
      if (oldest !== undefined) this.set.delete(oldest)
    }
  }

  /** The stored ids, oldest first; the durable snapshot shape. */
  toArray(): string[] {
    return [...this.order]
  }

  static from(ids: readonly string[], capacity = 5000): SeenIds {
    const seen = new SeenIds(capacity)
    for (const id of ids.slice(-capacity)) seen.add(id)
    return seen
  }
}

/** Exponential reconnect backoff, capped; the caller adds live jitter. */
export function nextBackoffMs(attempt: number, baseMs = 1000, maxMs = 30000): number {
  const exponent = Math.max(0, Math.min(attempt, 16))
  return Math.min(baseMs * 2 ** exponent, maxMs)
}

/**
 * Minimum-interval send rate limiter with random extra jitter. One instance
 * serializes every outbound send so a burst of group replies cannot flood the
 * account (a ban-risk reducer, not a guarantee).
 */
export class RateLimiter {
  private nextAllowed = 0

  constructor(
    private readonly minIntervalMs: number,
    private readonly jitterMs: number,
    private readonly now: () => number = Date.now,
    private readonly random: () => number = Math.random,
  ) {}

  /** Milliseconds to wait before the next send may run; reserves the slot. */
  reserve(): number {
    const current = this.now()
    const wait = Math.max(0, this.nextAllowed - current)
    const slot = Math.max(current, this.nextAllowed) + this.minIntervalMs + Math.floor(this.random() * this.jitterMs)
    this.nextAllowed = slot
    return wait
  }
}
