/**
 * Durable bot management operations shared by the HTTP routes and the
 * model-facing bot-admin tools: listing, creating, updating, and deleting one
 * bot record plus refreshing its preset and memory-task automations.
 *
 * @module @sparkelf/dsh-bot-agent/bot-crud
 */
import { randomBytes } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type { BotDraftWire } from './api.ts'
import { botSchema, type Bot, type BotId, type agentsDomain } from './storage.ts'

/** One failed bot management operation, carrying the HTTP status the route answers. */
export class BotAdminError extends Error {
  /** HTTP status code the route reports. */
  readonly status: number

  /**
   * @param status - HTTP status code the route reports.
   * @param message - caller-facing failure message.
   */
  constructor(status: number, message: string) {
    super(message)
    this.name = 'BotAdminError'
    this.status = status
  }
}

/** One required string field. */
function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') throw new BotAdminError(400, `missing ${field}`)
  return value
}

/**
 * A fresh custom bot id: kebab-case, namespaced apart from the built-in.
 * @returns a new `bot-` prefixed identity.
 */
export function newBotId(): BotId {
  return brandString<BotId>(`bot-${randomBytes(6).toString('hex')}`)
}

/**
 * Validate a draft into a stored record, applying schema defaults.
 * @param draft - the caller's editable fields.
 * @param id - the bot identity.
 * @param createdAt - creation instant, epoch milliseconds.
 * @param builtin - whether the record is the built-in.
 * @param hidden - whether the record is hidden from the management list.
 * @returns the validated bot.
 */
export function draftToBot(draft: BotDraftWire, id: BotId, createdAt: number, builtin: boolean, hidden: boolean): Bot {
  return botSchema.parse({
    id,
    name: draft.name,
    avatar: draft.avatar,
    preset: draft.preset ?? { identity: '', duties: '', workStyle: '', replyStyle: '' },
    selfProfile: draft.selfProfile,
    summary: draft.summary ?? '',
    kbScope: draft.kbScope,
    skillPolicy: draft.skillPolicy,
    toolPolicy: draft.toolPolicy,
    createdAt,
    builtin,
    hidden,
    templateId: draft.templateId,
    ...(draft.memoryPolicy === undefined ? {} : { memoryPolicy: draft.memoryPolicy }),
  })
}

/**
 * Every bot, built-in first then by creation order.
 * @param domain - the open agents domain.
 * @returns the stored bots in list order.
 */
export function listBots(domain: Domain<typeof agentsDomain>): Bot[] {
  return [...domain.table('bots').entries()].map(([, bot]) => bot)
    .sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.createdAt - b.createdAt)
}

/** Host callbacks the CRUD operations invoke after a record change. */
export interface BotCrudDeps {
  /** The open agents domain whose `bots` table is authoritative. */
  readonly domain: Domain<typeof agentsDomain>
  /** Register or refresh one bot's agent preset. */
  readonly syncPreset: (bot: Bot) => Promise<void>
  /** Dispose one bot's live preset registration. */
  readonly disposePreset: (id: BotId) => Promise<void>
  /** Ensure the bot's bound memory-task automations after create or update. */
  readonly reconcileBot: (bot: Bot) => Promise<void>
  /** Pause the deleted bot's memory-task automations. */
  readonly pauseBotAutomations: (bot: Bot) => Promise<void>
}

/** Bot management operations shared by the routes and model tools. */
export interface BotCrud {
  /** Every bot, built-in first then by creation order. */
  list(): Bot[]
  /** Validate and persist one new custom bot. */
  create(body: unknown): Promise<Bot>
  /** Full-update one bot's editable fields and refresh its preset. */
  update(body: unknown): Promise<Bot>
  /** Delete one custom bot; built-ins are refused. */
  remove(body: unknown): Promise<void>
}

/**
 * Create the shared bot management operations over one opened agents domain.
 * @param deps - domain and the preset/automation hooks.
 * @returns the operations routes and model tools call.
 */
export function createBotCrud(deps: BotCrudDeps): BotCrud {
  const table = deps.domain.table('bots')

  return {
    list: () => listBots(deps.domain),
    async create(body: unknown): Promise<Bot> {
      const draft = body as BotDraftWire
      const bot = draftToBot(draft, newBotId(), Date.now(), false, false)
      await table.put(bot.id, bot)
      await deps.syncPreset(bot)
      await deps.reconcileBot(bot)
      return bot
    },
    async update(body: unknown): Promise<Bot> {
      const draft = body as BotDraftWire & { id: string }
      const id = brandString<BotId>(requireString(draft.id, 'id'))
      const existing = table.get(id)
      if (existing === undefined) throw new BotAdminError(404, 'unknown bot')
      const next = draftToBot(
        {
          ...draft,
          summary: draft.summary ?? existing.summary,
          selfProfile: draft.selfProfile ?? existing.selfProfile,
          memoryPolicy: draft.memoryPolicy ?? existing.memoryPolicy,
        },
        id, existing.createdAt, existing.builtin, existing.hidden,
      )
      await table.put(id, next)
      await deps.syncPreset(next)
      await deps.reconcileBot(next)
      return next
    },
    async remove(body: unknown): Promise<void> {
      const id = brandString<BotId>(requireString((body as { id?: unknown }).id, 'id'))
      const existing = table.get(id)
      if (existing === undefined) throw new BotAdminError(404, 'unknown bot')
      if (existing.builtin) throw new BotAdminError(403, 'the built-in assistant cannot be deleted')
      await table.delete(id)
      await deps.disposePreset(id)
      await deps.pauseBotAutomations(existing)
    },
  }
}