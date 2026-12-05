/**
 * Bot agent management — host half.
 *
 * Owns the durable `agents` domain, seeds the built-in super assistant, registers
 * one agent preset per bot (the base composition with the bot's persona), and
 * serves the CRUD routes the browser half calls. A session binds a bot by running
 * its preset: the durable `agentPreset` header records the bot id, so the binding
 * survives resume without a session-format change.
 *
 * @module @sparkelf/dsh-bot-agent
 */
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
// Type-only: pull the `ctx.skills` service merge for the optional skill universe read.
import type {} from '@deepseek-ai/dsh-skill'
import { BOT_API, BOT_API_PREFIX, type BotCatalogEntryWire, type BotDraftWire } from './api.ts'
import { agentsDomain, botSchema, type Bot, type BotId } from './storage.ts'
import { BUILTIN_BOT_ID, builtinBot } from './builtin.ts'
import { buildBotPreset, readBaseDocument } from './presets.ts'
import { matchBotPreset } from './routing.ts'
import { installPolicyEnforcement } from './policy.ts'
import { catalogEntries, policyView } from './composition.ts'
import { brandString } from '@deepseek-ai/dsh-brand'
// Type-only: pull the `subagent/preset-proposal` waterfall event merge this
// package answers to route a delegation to a bot preset.
import type {} from '@deepseek-ai/dsh-tool-subagent'

/** Stable cordis plugin name. */
export const name = 'bot-agent'

/** Services required before the domain, routes, presets, and policy enforcement can mount. */
export const inject = ['storageDomain', 'webServer', 'agentPresets', 'agents', 'tools']

/** Plugin configuration. */
export interface Config {
  /** Preset whose composition each bot copies; the registry's default when omitted. */
  basePreset?: string
  /** Minimum retrievalSummary coverage (0..1) for routing a delegation to a bot preset. */
  routingMinCoverage?: number
}

/** Default coverage threshold a bot's retrievalSummary must reach to win a delegation. */
const DEFAULT_ROUTING_MIN_COVERAGE = 0.3

/** Runtime schema for the plugin config. */
export const Config: z<Config> = z.object({
  basePreset: z.string(),
  routingMinCoverage: z.number().min(0).max(1).default(DEFAULT_ROUTING_MIN_COVERAGE),
})

/** How long boot waits for the base preset declaration before giving up on a bot's preset. */
const BASE_PRESET_DEADLINE_MS = 10_000

/** Live preset registrations and the disposed flag the background sync checks. */
interface PresetState {
  readonly disposers: Map<string, () => Promise<void>>
  disposed: boolean
}

/** Write a JSON response. */
function writeJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(Buffer.byteLength(text)) })
  res.end(text)
}

/** Read a bounded JSON request body. */
async function readJson(req: IncomingMessage, maxBytes: number): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    total += buf.length
    if (total > maxBytes) throw new Error('request body too large')
    chunks.push(buf)
  }
  if (total === 0) return {}
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('request body must be a JSON object')
  return parsed as Record<string, unknown>
}

/** One required string field. */
function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') throw new Error(`missing ${field}`)
  return value
}

/** A fresh custom bot id: kebab-case, namespaced apart from the built-in. */
function newBotId(): BotId {
  return brandString<BotId>(`bot-${randomBytes(6).toString('hex')}`)
}

/**
 * Validate a draft into a stored record, applying schema defaults.
 * @param draft - the caller's editable fields.
 * @param id - the bot identity.
 * @param createdAt - creation instant, epoch milliseconds.
 * @param builtin - whether the record is the built-in.
 * @returns the validated bot.
 */
function draftToBot(draft: BotDraftWire, id: BotId, createdAt: number, builtin: boolean): Bot {
  return botSchema.parse({
    id,
    name: draft.name,
    avatar: draft.avatar,
    preset: draft.preset ?? { identity: '', duties: '', workStyle: '', replyStyle: '' },
    retrievalSummary: draft.retrievalSummary ?? '',
    kbScope: draft.kbScope,
    skillPolicy: draft.skillPolicy,
    toolPolicy: draft.toolPolicy,
    createdAt,
    builtin,
    templateId: draft.templateId,
  })
}

/** Every bot, built-in first then by creation order. */
function listBots(domain: Domain<typeof agentsDomain>): Bot[] {
  return [...domain.table('bots').entries()].map(([, bot]) => bot)
    .sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.createdAt - b.createdAt)
}

/**
 * Register or refresh one bot's agent preset.
 *
 * The previous registration is disposed first so the id is free; a live session
 * keeps the revision it composed from until it releases. A failure leaves the bot
 * stored and logs, so CRUD never depends on the preset plane being ready.
 * @param ctx - host context carrying the preset registry.
 * @param bot - the bot whose preset synchronizes.
 * @param state - the live registrations and disposed flag.
 * @param basePreset - the composition to copy, or the registry default.
 */
async function syncPreset(ctx: Context, bot: Bot, state: PresetState, basePreset?: string): Promise<void> {
  const previous = state.disposers.get(bot.id)
  if (previous !== undefined) {
    state.disposers.delete(bot.id)
    await previous()
  }
  if (state.disposed) return
  try {
    const baseId = basePreset ?? ctx.agentPresets.defaultId
    if (baseId === undefined) throw new Error('no base preset configured')
    const document = await readBaseDocument(ctx, baseId, BASE_PRESET_DEADLINE_MS)
    if (state.disposed) return
    const dispose = await ctx.agentPresets.register(buildBotPreset(document, bot))
    if (state.disposed) { await dispose(); return }
    state.disposers.set(bot.id, dispose)
  } catch (error) {
    ctx.logger.warn(`bot-agent: preset for '${bot.id}' not registered: ${String(error)}`)
  }
}

/**
 * Seed the built-in super assistant once.
 * @param domain - the open agents domain.
 * @returns the built-in record, existing or freshly seeded.
 */
async function ensureBuiltin(domain: Domain<typeof agentsDomain>): Promise<Bot> {
  const table = domain.table('bots')
  const existing = table.get(brandString<BotId>(BUILTIN_BOT_ID))
  if (existing !== undefined) return existing
  const seeded = builtinBot(Date.now())
  await table.put(seeded.id, seeded)
  return seeded
}

/** The CRUD routes over one open domain. */
function makeRoutes(ctx: Context, domain: Domain<typeof agentsDomain>, state: PresetState, basePreset?: string): WebRoute[] {
  const table = domain.table('bots')
  const handler: WebRoute['handler'] = async (req, res) => {
    const method = new URL(req.url ?? '/', 'http://dsh.internal').pathname.slice(BOT_API_PREFIX.length + 1)
    try {
      switch (method) {
        case BOT_API.list:
          writeJson(res, 200, { bots: listBots(domain) })
          return
        case BOT_API.get: {
          const body = await readJson(req, 1 << 16)
          const bot = table.get(brandString<BotId>(requireString(body.id, 'id')))
          if (bot === undefined) { writeJson(res, 404, { error: 'unknown bot' }); return }
          writeJson(res, 200, { bot })
          return
        }
        case BOT_API.create: {
          const body = await readJson(req, 1 << 20) as unknown as BotDraftWire
          const bot = draftToBot(body, newBotId(), Date.now(), false)
          await table.put(bot.id, bot)
          await syncPreset(ctx, bot, state, basePreset)
          writeJson(res, 200, { bot })
          return
        }
        case BOT_API.update: {
          const body = await readJson(req, 1 << 20) as unknown as BotDraftWire & { id: string }
          const id = brandString<BotId>(requireString(body.id, 'id'))
          const existing = table.get(id)
          if (existing === undefined) { writeJson(res, 404, { error: 'unknown bot' }); return }
          const next = draftToBot(body, id, existing.createdAt, existing.builtin)
          await table.put(id, next)
          await syncPreset(ctx, next, state, basePreset)
          writeJson(res, 200, { bot: next })
          return
        }
        case BOT_API.delete: {
          const body = await readJson(req, 1 << 16)
          const id = brandString<BotId>(requireString(body.id, 'id'))
          const existing = table.get(id)
          if (existing === undefined) { writeJson(res, 404, { error: 'unknown bot' }); return }
          if (existing.builtin) { writeJson(res, 403, { error: 'the built-in assistant cannot be deleted' }); return }
          await table.delete(id)
          const dispose = state.disposers.get(id)
          if (dispose !== undefined) { state.disposers.delete(id); await dispose() }
          writeJson(res, 200, { ok: true })
          return
        }
        case BOT_API.composition: {
          const body = await readJson(req, 1 << 16)
          const id = typeof body.id === 'string' ? body.id : undefined
          const bot = id === undefined ? undefined : table.get(brandString<BotId>(id))
          if (id !== undefined && bot === undefined) { writeJson(res, 404, { error: 'unknown bot' }); return }
          // No id reads the deployment universes under `all`, the name list the
          // scope editors offer before a bot exists.
          const toolPolicy = bot?.toolPolicy ?? { mode: 'all' as const, list: [] }
          const skillPolicy = bot?.skillPolicy ?? { mode: 'all' as const, list: [] }
          const toolDefinitions = ctx.tools.getAll()
          const toolsUniverse = [...new Set(toolDefinitions.map(tool => tool.name))]
          const toolUniverse = catalogEntries(toolDefinitions.map(tool => ({ name: tool.name, description: tool.description ?? '' })))
          const skills = ctx.get('skills')
          let skillsUniverse: string[] = []
          let skillUniverse: BotCatalogEntryWire[] = []
          if (skills !== undefined) {
            try {
              const summaries = await skills.list()
              skillsUniverse = [...new Set(summaries.map(skill => skill.name))]
              skillUniverse = catalogEntries(summaries.map(skill => ({ name: skill.name, description: skill.description })))
            } catch {
              // A skill provider failure leaves the skill list empty; the tool view still answers.
            }
          }
          writeJson(res, 200, {
            composition: {
              tools: policyView(toolPolicy, toolsUniverse),
              skills: policyView(skillPolicy, skillsUniverse),
              toolUniverse,
              skillUniverse,
            },
          })
          return
        }
        default:
          writeJson(res, 404, { error: `unknown method ${method}` })
      }
    } catch (error) {
      writeJson(res, 400, { error: error instanceof Error ? error.message : String(error) })
    }
  }
  return [{ kind: 'prefix', path: BOT_API_PREFIX, handler }]
}

/**
 * Mount the bot domain, built-in seed, presets, and CRUD routes.
 * @param ctx - host context carrying storage, the web server, and the preset registry.
 * @param config - resolved plugin config.
 */
export function apply(ctx: Context, config: Config = {}): void {
  const state: PresetState = { disposers: new Map(), disposed: false }
  ctx.effect(async () => {
    const domain = await ctx.storageDomain.open(agentsDomain)
    await ensureBuiltin(domain)
    // Narrow each bot's tools and knowledge scope on the agents that run its preset.
    installPolicyEnforcement(ctx, presetId => domain.table('bots').get(brandString<BotId>(presetId)))
    const routes = makeRoutes(ctx, domain, state, config.basePreset)
    const routeDisposers = routes.map(route => ctx.webServer.register(route))
    // Registering each bot's preset waits out the boot ordering where the base
    // declaration registers after this plugin activates. The wait polls the
    // registry rather than the Loader, so it never deadlocks this activation.
    for (const bot of listBots(domain)) {
      if (state.disposed) break
      await syncPreset(ctx, bot, state, config.basePreset)
    }
    // Route a delegation that named no preset to the best-covering custom bot.
    // The built-in is excluded and only bots whose preset registered are offered,
    // so a proposal always names a mountable preset.
    const minCoverage = config.routingMinCoverage ?? DEFAULT_ROUTING_MIN_COVERAGE
    const proposalDisposer = ctx.on('subagent/preset-proposal', (request, next) => {
      const candidates = listBots(domain).filter(bot => !bot.builtin && state.disposers.has(bot.id))
      const match = matchBotPreset(candidates, `${request.description}\n${request.prompt}`, minCoverage)
      return match === undefined ? next() : Promise.resolve(match)
    })
    return async () => {
      state.disposed = true
      proposalDisposer()
      for (const dispose of routeDisposers) dispose()
      for (const dispose of state.disposers.values()) await dispose()
      state.disposers.clear()
      await domain.close()
    }
  }, 'bot-agent: domain, routes, presets, routing')
}
