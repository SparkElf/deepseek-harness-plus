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
  if (event.type !== 'text' || event.text.trim() === '') return false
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
