/**
 * Durable bridge state over the storage-domain `wechat_bridge` domain: the
 * group whitelist with each group's session binding, the bounded inbound/outbound
 * message cache, and the poll cursor plus dedup ids. The schema is the single
 * authority; new fields default so older rows stay readable.
 * @module @sparkelf/dsh-wechat/storage
 */
import { z } from 'zod'
import { defineDomain, domainTable, type Domain } from '@deepseek-ai/dsh-storage-domain'
import { SeenIds } from './protocol.ts'

/** One whitelisted group and its persistent DSH session binding. */
export const groupSchema = z.object({
  roomId: z.string().min(1),
  name: z.string().default(''),
  /** The bound session id; empty until the first admitted message creates it. */
  sessionId: z.string().default(''),
  enabled: z.boolean().default(true),
  /** Per-group bot/agent id; empty uses the config default (or the legacy preset fallback). */
  agentId: z.string().default(''),
  /** Legacy per-group preset override; used only when agentId and the config agent id are both empty. */
  preset: z.string().default(''),
  /** Per-group working directory override; empty uses the config default. */
  cwd: z.string().default(''),
  addedAt: z.number().default(0),
}).strict()

export type GroupRecord = z.infer<typeof groupSchema>

/** One cached message, inbound or outbound. */
export const messageSchema = z.object({
  key: z.string().min(1),
  roomId: z.string().min(1),
  msgId: z.string().min(1),
  ts: z.number().default(0),
  senderWxid: z.string().default(''),
  senderName: z.string().default(''),
  text: z.string().default(''),
  direction: z.enum(['in', 'out']).default('in'),
  type: z.string().default('text'),
}).strict()

export type StoredMessage = z.infer<typeof messageSchema>

/** The singleton poll state: long-poll cursor and bounded dedup ids. */
export const stateSchema = z.object({
  cursor: z.string().default(''),
  seen: z.array(z.string()).default([]),
}).strict()

/** The domain this package owns; opened through `ctx.storageDomain`. */
export const wechatDomain = defineDomain({
  name: 'wechat_bridge',
  version: 1,
  tables: {
    groups: domainTable(groupSchema),
    messages: domainTable(messageSchema),
    state: domainTable(stateSchema),
  },
})

/** The opened handle of the domain this package owns. */
export type WechatDomainHandle = Domain<typeof wechatDomain>

const STATE_KEY = 'singleton'

/**
 * The router's store face over the domain handle. Dedup ids live in memory for
 * synchronous checks and persist on each mark; the message cache is bounded per
 * room so a busy group cannot grow the domain without limit.
 */
export class DomainStore {
  private seen: SeenIds

  constructor(private readonly domain: WechatDomainHandle, private readonly messageCachePerRoom = 200) {
    this.seen = SeenIds.from(domain.table('state').get(STATE_KEY)?.seen ?? [])
  }

  getGroup(roomId: string): GroupRecord | undefined {
    return this.domain.table('groups').get(roomId)
  }

  async putGroup(record: GroupRecord): Promise<void> {
    await this.domain.table('groups').put(record.roomId, record)
  }

  async removeGroup(roomId: string): Promise<void> {
    await this.domain.table('groups').delete(roomId)
  }

  listGroups(): GroupRecord[] {
    return [...this.domain.table('groups').entries()].map(([, record]) => record)
  }

  getCursor(): string {
    return this.domain.table('state').get(STATE_KEY)?.cursor ?? ''
  }

  async setCursor(cursor: string): Promise<void> {
    const current = this.domain.table('state').get(STATE_KEY) ?? { cursor: '', seen: [] }
    await this.domain.table('state').put(STATE_KEY, { ...current, cursor })
  }

  seenId(msgId: string): boolean {
    return this.seen.has(msgId)
  }

  async markSeen(msgId: string): Promise<void> {
    this.seen.add(msgId)
    const current = this.domain.table('state').get(STATE_KEY) ?? { cursor: '', seen: [] }
    await this.domain.table('state').put(STATE_KEY, { ...current, seen: this.seen.toArray() })
  }

  async putMessage(message: StoredMessage): Promise<void> {
    await this.domain.table('messages').put(message.key, message)
    const roomKeys = [...this.domain.table('messages').entries()]
      .filter(([, record]) => record.roomId === message.roomId)
      .sort((a, b) => a[1].ts - b[1].ts || a[0].localeCompare(b[0]))
      .map(([key]) => key)
    const overflow = roomKeys.slice(0, Math.max(0, roomKeys.length - this.messageCachePerRoom))
    if (overflow.length > 0) await this.domain.table('messages').deleteMany(overflow)
  }

  listMessages(roomId: string, limit: number): StoredMessage[] {
    return [...this.domain.table('messages').entries()]
      .map(([, record]) => record)
      .filter(record => record.roomId === roomId)
      .sort((a, b) => a.ts - b.ts || a.key.localeCompare(b.key))
      .slice(-Math.max(1, limit))
  }

  /** Uninstall cleanup: remove every record this domain holds. */
  async clearAll(): Promise<void> {
    for (const name of ['groups', 'messages', 'state'] as const) {
      const keys = [...this.domain.table(name).entries()].map(([key]) => key)
      if (keys.length > 0) await this.domain.table(name).deleteMany(keys)
    }
  }
}
