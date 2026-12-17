/**
 * Bot agent management — host half.
 *
 * Owns the durable `agents` domain, seeds the built-in super assistant, registers
 * one agent preset per bot (the base composition with the bot's persona), and
 * serves the CRUD routes the browser half calls. A session binds a bot through
 * the durable `agentId` header field; the bot's preset (also named by the header
 * `agentPreset` at creation) supplies the composition and persona.
 *
 * @module @sparkelf/dsh-bot-agent
 */
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
// Type-only: pull the `workspace/session-archive-admission` event merge the guard answers.
import type {} from '@deepseek-ai/dsh-workspace'
// Type-only: pull the `ctx.skills` service merge for the optional skill universe read.
import type {} from '@deepseek-ai/dsh-skill'
// Type-only: pull the `ctx.subagents` service merge for the in-session dispatch.
import type {} from '@deepseek-ai/dsh-subagent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import {
  BOT_API,
  BOT_API_PREFIX,
  SUPER_SESSION_ARCHIVE_PROTECTED,
  type BotCatalogEntryWire,
  type BotDispatchWire,
  type BotDraftWire,
  type MemoryTaskDraftWire,
} from './api.ts'
import {
  agentsDomain,
  botSchema,
  memoryTasksDomain,
  type Bot,
  type BotId,
  type MemoryTask,
  type MemoryTaskId,
} from './storage.ts'
import { BUILTIN_BOT_ID, BUILTIN_SUMMARY, RESIDENT_BOT_ID, builtinBot, isUnsetBuiltinSummary, residentBot, upgradeLegacyBuiltin } from './builtin.ts'
import { buildBotPreset, readBaseDocument } from './presets.ts'
import { matchBotPreset } from './routing.ts'
import { installPolicyEnforcement } from './policy.ts'
import { registerSelfProfileTools } from './self-profile.ts'
import {
  ensureSuperSession,
  reinitSuperSession,
  selectSessionCreationCwd,
  superSessionHost,
  SUPER_SETUP_DELAY_MS,
  SUPER_SETUP_MAX_ATTEMPTS,
  SUPER_SETUP_RETRY_MS,
  type SuperSessionRegistryFace,
  type SuperSessionOutcome,
} from './super-session.ts'
import { BUILTIN_MEMORY_TASKS, cloneMemoryTask, normalizeMemoryTaskDraft } from './memory-tasks.ts'
import {
  deleteMemoryTaskAutomations,
  pauseBotMemoryTaskAutomations,
  pauseLegacyProactiveSchedules,
  reconcileBotMemoryTasks,
  type MemoryTaskScheduleFace,
} from './memory-task-schedule.ts'
import { catalogEntries, policyView } from './composition.ts'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createSkillProviders } from './skills.ts'
// Type-only: pull the `subagent/preset-proposal` waterfall event merge this
// package answers to route a delegation to a bot preset.
import type {} from '@deepseek-ai/dsh-tool-subagent'

/** Stable cordis plugin name. */
export const name = 'bot-agent'

/** Services required before the domain, routes, presets, and policy enforcement can mount. */
export const inject = ['storageDomain', 'webServer', 'agentPresets', 'agents', 'tools', 'skills']

/** Plugin configuration. */
export interface Config {
  /** Preset whose composition each bot copies; the registry's default when omitted. */
  basePreset?: string
  /** Minimum summary coverage (0..1) for routing a delegation to a bot preset. */
  routingMinCoverage?: number
  /** Subagent provider the `@bot` dispatch spawns on; defaults to the local `spawn` backend. */
  dispatchProvider?: string
}

/** Default coverage threshold a bot's summary must reach to win a delegation. */
const DEFAULT_ROUTING_MIN_COVERAGE = 0.3

/** Runtime schema for the plugin config. */
export const Config: z<Config> = z.object({
  basePreset: z.string(),
  routingMinCoverage: z.number().min(0).max(1).default(DEFAULT_ROUTING_MIN_COVERAGE),
  dispatchProvider: z.string().default('spawn'),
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

/** A fresh user memory task id. */
function newMemoryTaskId(): MemoryTaskId {
  return brandString<MemoryTaskId>(`task-${randomBytes(6).toString('hex')}`)
}

/** Every memory task, built-in first then user tasks by creation order. */
function listMemoryTasks(domain: Domain<typeof memoryTasksDomain>): MemoryTask[] {
  return [...domain.table('tasks').entries()].map(([, task]) => task)
    .sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.createdAt - b.createdAt)
}

/**
 * Seed or refresh the package-owned built-in memory tasks and drop stale
 * built-in rows. User tasks are never touched.
 * @param domain - the open memory-tasks domain.
 */
async function seedBuiltinMemoryTasks(domain: Domain<typeof memoryTasksDomain>): Promise<void> {
  const table = domain.table('tasks')
  const builtinIds = new Set(BUILTIN_MEMORY_TASKS.map(task => task.id))
  for (const catalogTask of BUILTIN_MEMORY_TASKS) {
    const copy = cloneMemoryTask(catalogTask)
    const id = brandString<MemoryTaskId>(copy.id)
    const stored = table.get(id)
    if (stored !== undefined && !stored.builtin) continue
    await table.put(id, { ...copy, id, builtin: true, createdAt: 0 } as MemoryTask)
  }
  for (const [id, stored] of table.entries()) {
    if (stored.builtin && !builtinIds.has(stored.id)) await table.delete(id)
  }
}

/**
 * Validate a draft into a stored record, applying schema defaults.
 * @param draft - the caller's editable fields.
 * @param id - the bot identity.
 * @param createdAt - creation instant, epoch milliseconds.
 * @param builtin - whether the record is the built-in.
 * @returns the validated bot.
 */
function draftToBot(draft: BotDraftWire, id: BotId, createdAt: number, builtin: boolean, hidden: boolean): Bot {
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
 *
 * An existing record carrying the untouched original persona upgrades to the
 * memory-first seed; a configured record is returned as stored. An empty or
 * retired seed summary reseeds to the current blurb without touching the
 * persona.
 * @param domain - the open agents domain.
 * @returns the built-in record, existing or freshly seeded.
 */
async function ensureBuiltin(domain: Domain<typeof agentsDomain>): Promise<Bot> {
  const table = domain.table('bots')
  const existing = table.get(brandString<BotId>(BUILTIN_BOT_ID))
  if (existing !== undefined) {
    const upgraded = upgradeLegacyBuiltin(existing)
    const base = upgraded ?? existing
    // The blurb is a newer field; an empty one on the built-in is unset, not a
    // user choice, and so is a retired seed value a version-skipping deployment
    // folded forward. Seed either without touching a configured persona.
    const next = isUnsetBuiltinSummary(base.summary) ? { ...base, summary: BUILTIN_SUMMARY } : base
    if (next === existing) return existing
    await table.put(next.id, next)
    return next
  }
  const seeded = builtinBot(Date.now())
  await table.put(seeded.id, seeded)
  return seeded
}

/**
 * Seed the built-in proactive resident bot once.
 *
 * A configured record is returned as stored; only a missing record is seeded.
 * The resident bot is hidden from the management list and binds the proactive
 * resident session's preset and avatar.
 * @param domain - the open agents domain.
 * @returns the resident record, existing or freshly seeded.
 */
async function ensureResidentBuiltin(domain: Domain<typeof agentsDomain>): Promise<Bot> {
  const table = domain.table('bots')
  const existing = table.get(brandString<BotId>(RESIDENT_BOT_ID))
  if (existing !== undefined) return existing
  const seeded = residentBot(Date.now())
  await table.put(seeded.id, seeded)
  return seeded
}

/** Memory task operations the routes delegate to the plugin's serialized reconciler. */
interface MemoryTaskRouteHooks {
  readonly domain: Domain<typeof memoryTasksDomain>
  readonly reconcileBot: (bot: Bot, options?: { readonly syncTaskId?: string }) => Promise<void>
  readonly syncTaskBoundBots: (task: MemoryTask) => Promise<void>
  readonly removeTaskEverywhere: (task: MemoryTask) => Promise<void>
  readonly pauseBotAutomations: (bot: Bot) => Promise<void>
}

/** The CRUD and dispatch routes over one open domain. */
function makeRoutes(
  ctx: Context,
  domain: Domain<typeof agentsDomain>,
  state: PresetState,
  basePreset: string | undefined,
  dispatchProvider: string,
  superReinit: () => Promise<SuperSessionOutcome>,
  memoryTasks: MemoryTaskRouteHooks,
): WebRoute[] {
  const table = domain.table('bots')
  const tasksTable = memoryTasks.domain.table('tasks')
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
          const bot = draftToBot(body, newBotId(), Date.now(), false, false)
          await table.put(bot.id, bot)
          await syncPreset(ctx, bot, state, basePreset)
          await memoryTasks.reconcileBot(bot)
          writeJson(res, 200, { bot })
          return
        }
        case BOT_API.update: {
          const body = await readJson(req, 1 << 20) as unknown as BotDraftWire & { id: string }
          const id = brandString<BotId>(requireString(body.id, 'id'))
          const existing = table.get(id)
          if (existing === undefined) { writeJson(res, 404, { error: 'unknown bot' }); return }
          const next = draftToBot(
            {
              ...body,
              summary: body.summary ?? existing.summary,
              selfProfile: body.selfProfile ?? existing.selfProfile,
              memoryPolicy: body.memoryPolicy ?? existing.memoryPolicy,
            },
            id, existing.createdAt, existing.builtin, existing.hidden,
          )
          await table.put(id, next)
          await syncPreset(ctx, next, state, basePreset)
          await memoryTasks.reconcileBot(next)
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
          await memoryTasks.pauseBotAutomations(existing)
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
        case BOT_API.dispatch: {
          const body = await readJson(req, 1 << 20)
          const sessionId = brandString<SessionId>(requireString(body.sessionId, 'sessionId'))
          const bot = table.get(brandString<BotId>(requireString(body.botId, 'botId')))
          if (bot === undefined) { writeJson(res, 404, { error: 'unknown bot' }); return }
          const text = requireString(body.text, 'text')
          const subagents = ctx.get('subagents')
          if (subagents === undefined) { writeJson(res, 503, { error: 'the subagent service is unavailable' }); return }
          const parent = ctx.agents.get(sessionId)
          if (parent === undefined) { writeJson(res, 409, { error: 'the dispatching session is not live' }); return }
          // The same delegation the subagent tool performs: a managed child under
          // the exact live parent, running the bot's preset, whose result notifies
          // the parent session. No new session is opened for the caller.
          const maxDepth = subagents.resolveMaxDepth(undefined)
          const started = await subagents.startActivation({
            provider: dispatchProvider,
            label: bot.name,
            prompt: [{ type: 'text', text }],
            parent,
            agentPreset: bot.id,
            agentId: bot.id,
            ...maxDepth === undefined ? {} : { maxDepth },
            signal: new AbortController().signal,
            delivery: 'parent',
          })
          const wire: BotDispatchWire = { childId: started.childId, name: started.name }
          writeJson(res, 200, wire)
          return
        }
        case BOT_API.superReinit: {
          writeJson(res, 200, await superReinit())
          return
        }
        case BOT_API.memoryTaskList:
          writeJson(res, 200, { tasks: listMemoryTasks(memoryTasks.domain) })
          return
        case BOT_API.memoryTaskCreate: {
          const body = await readJson(req, 1 << 18)
          const draft = normalizeMemoryTaskDraft(body as unknown as MemoryTaskDraftWire)
          const task = {
            ...draft,
            id: newMemoryTaskId(),
            builtin: false,
            createdAt: Date.now(),
          }
          await tasksTable.put(task.id, task)
          writeJson(res, 200, { task })
          return
        }
        case BOT_API.memoryTaskUpdate: {
          const body = await readJson(req, 1 << 18)
          const id = brandString<MemoryTaskId>(requireString(body.id, 'id'))
          const existing = tasksTable.get(id)
          if (existing === undefined) { writeJson(res, 404, { error: 'unknown memory task' }); return }
          if (existing.builtin) {
            writeJson(res, 403, { error: 'builtin memory tasks are read-only; copy it to edit' })
            return
          }
          const draft = normalizeMemoryTaskDraft({ ...existing, ...body } as unknown as MemoryTaskDraftWire)
          const next = { ...existing, ...draft, updatedAt: Date.now() }
          await tasksTable.put(next.id, next)
          await memoryTasks.syncTaskBoundBots(next)
          writeJson(res, 200, { task: next })
          return
        }
        case BOT_API.memoryTaskDelete: {
          const body = await readJson(req, 1 << 16)
          const id = brandString<MemoryTaskId>(requireString(body.id, 'id'))
          const existing = tasksTable.get(id)
          if (existing === undefined) { writeJson(res, 404, { error: 'unknown memory task' }); return }
          if (existing.builtin) {
            writeJson(res, 403, { error: 'builtin memory tasks are read-only' })
            return
          }
          await tasksTable.delete(id)
          await memoryTasks.removeTaskEverywhere(existing)
          writeJson(res, 200, { ok: true })
          return
        }
        case BOT_API.memoryTaskCopy: {
          const body = await readJson(req, 1 << 16)
          const id = brandString<MemoryTaskId>(requireString(body.id, 'id'))
          const source = tasksTable.get(id)
          if (source === undefined) { writeJson(res, 404, { error: 'unknown memory task' }); return }
          const copy = cloneMemoryTask(source)
          const task: MemoryTask = {
            ...copy,
            id: newMemoryTaskId(),
            builtin: false,
            createdAt: Date.now(),
          }
          await tasksTable.put(task.id, task)
          writeJson(res, 200, { task })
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
    const tasksDomain = await ctx.storageDomain.open(memoryTasksDomain)
    await seedBuiltinMemoryTasks(tasksDomain)
    await ensureBuiltin(domain)
    await ensureResidentBuiltin(domain)
    // Other plugins (knowledge-base, proactive-agent) read the per-agent
    // proactive switch and the visible agent list through this optional service;
    // no compile-time dependency.
    ;(ctx as unknown as { provide(name: string, value: unknown): void }).provide('botAgent', {
      memoryPolicyFor: (agentId: string) => domain.table('bots').get(brandString<BotId>(agentId))?.memoryPolicy,
      listAgents: () => listBots(domain)
        .filter(bot => !bot.hidden)
        .sort((a, b) => Number(b.builtin) - Number(a.builtin))
        .map(bot => ({ id: String(bot.id), name: bot.name })),
    })
    // Narrow each bot's tools and knowledge scope on the agents bound to it
    // (header agentId, falling back to the composed preset).
    installPolicyEnforcement(ctx, botId => domain.table('bots').get(brandString<BotId>(botId)))
    // The self-profile tools read and write the calling bot's accumulated serving
    // settings; a write refreshes the preset so new sessions compose the new profile.
    const selfProfileDisposer = registerSelfProfileTools(ctx, {
      lookupBot: botId => domain.table('bots').get(brandString<BotId>(botId)),
      saveProfile: async (bot, selfProfile) => {
        const next = { ...bot, selfProfile }
        await domain.table('bots').put(next.id, next)
        await syncPreset(ctx, next, state, config.basePreset)
      },
    })
    // The built-in's dedicated session is archive-protected: every archive path
    // (single, bulk, stopActivity) is refused with the stable Remote code the
    // browser turns into the reinitialize dialog. The closure flag admits the
    // super session's own sanctioned archives (reinitialization and the boot
    // migration of a room-registered session); the shared tail keeps boot setup
    // and reinitialization one sequential writer over the marker.
    let superArchiveAdmitted = false
    let superTail: Promise<unknown> = Promise.resolve()
    const runSuper = <T>(operation: () => Promise<T>): Promise<T> => {
      const run = superTail.then(async () => {
        superArchiveAdmitted = true
        try {
          return await operation()
        } finally {
          superArchiveAdmitted = false
        }
      })
      superTail = run.then(() => undefined, () => undefined)
      return run
    }
    const archiveGuardDisposer = ctx.on('workspace/session-archive-admission', async ({ sessionId }, next) => {
      const marker = domain.global.get()
      if (!superArchiveAdmitted && marker.sessionId !== '' && String(sessionId) === marker.sessionId) {
        throw new RemoteError(
          SUPER_SESSION_ARCHIVE_PROTECTED,
          `session '${marker.sessionId}' is the super assistant's dedicated session and cannot be archived directly; `
          + 'reinitialize it to archive it and create a fresh greeted session',
          { sessionId: marker.sessionId },
        )
      }
      await next()
    })
    const superReinit = (): Promise<SuperSessionOutcome> => runSuper(async () => {
      const host = superSessionHost(ctx, domain)
      if (host === undefined) throw new Error('bot-agent: super session reinitialization needs the schedule and workspace services')
      return await reinitSuperSession(host)
    })
    // Per-agent memory task automation: every schedulable memory task bound by
    // a bot's memory policy ensures one `new_once` automation bound through
    // target.create.agentId. All mutations share one serialized tail.
    let memoryTaskTail: Promise<void> = Promise.resolve()
    const warnLogger = { warn: (message: string, error?: unknown): void => { ctx.logger.warn(message, error) } }
    const serializeMemoryTaskWork = <T>(work: () => Promise<T>): Promise<T> => {
      const run = memoryTaskTail.then(work)
      memoryTaskTail = run.then(() => undefined, () => undefined)
      return run
    }
    const sessionAgentIdFor = async (sessionId: string): Promise<string | undefined> => {
      const live = ctx.agents.get(brandString<SessionId>(sessionId))
      if (live !== undefined) return live.session.header.agentId
      const persistence = ctx.get('sessionPersistence') as {
        stat(id: string): Promise<{ readonly header: { readonly agentId?: string } } | undefined>
      } | undefined
      if (persistence === undefined) return undefined
      return (await persistence.stat(sessionId))?.header.agentId
    }
    const resolveTaskCwd = async (): Promise<string> => {
      const registry = ctx.get('workspaceRegistry') as SuperSessionRegistryFace | undefined
      return registry === undefined ? process.cwd() : await selectSessionCreationCwd(registry)
    }
    const reconcileBot = (bot: Bot, options: { readonly syncTaskId?: string } = {}): Promise<void> => {
      if (bot.hidden) return Promise.resolve()
      return serializeMemoryTaskWork(async () => {
        const schedule = ctx.get('schedule') as MemoryTaskScheduleFace | undefined
        if (schedule === undefined) return
        try {
          const cwd = await resolveTaskCwd()
          const result = await reconcileBotMemoryTasks({
            schedule,
            bot,
            tasks: listMemoryTasks(tasksDomain),
            cwd,
            sessionAgentId: sessionAgentIdFor,
            ...(options.syncTaskId === undefined ? {} : { syncTaskId: options.syncTaskId }),
            logger: warnLogger,
          })
          if (result.failed.length > 0) {
            ctx.logger.warn(`bot-agent: memory task reconcile for '${bot.id}' left failures: ${result.failed.join(', ')}`)
          }
        } catch (error) {
          ctx.logger.warn(`bot-agent: memory task reconcile for '${bot.id}' failed`, error)
        }
      })
    }
    const syncTaskBoundBots = (task: MemoryTask): Promise<void> => serializeMemoryTaskWork(async () => {
      const schedule = ctx.get('schedule') as MemoryTaskScheduleFace | undefined
      if (schedule === undefined) return
      try {
        const cwd = await resolveTaskCwd()
        const tasks = listMemoryTasks(tasksDomain)
        for (const bot of listBots(domain)) {
          if (bot.hidden || !bot.memoryPolicy.taskIds.includes(task.id)) continue
          await reconcileBotMemoryTasks({
            schedule, bot, tasks, cwd, sessionAgentId: sessionAgentIdFor, syncTaskId: task.id, logger: warnLogger,
          })
        }
      } catch (error) {
        ctx.logger.warn(`bot-agent: memory task '${task.id}' automations not synced`, error)
      }
    })
    const removeTaskEverywhere = (task: MemoryTask): Promise<void> => serializeMemoryTaskWork(async () => {
      const bots = domain.table('bots')
      for (const bot of listBots(domain)) {
        if (!bot.memoryPolicy.taskIds.includes(task.id)) continue
        const next: Bot = {
          ...bot,
          memoryPolicy: {
            ...bot.memoryPolicy,
            taskIds: bot.memoryPolicy.taskIds.filter(id => id !== task.id),
          },
        }
        await bots.put(next.id, next)
      }
      const schedule = ctx.get('schedule') as MemoryTaskScheduleFace | undefined
      if (schedule === undefined) return
      try {
        await deleteMemoryTaskAutomations(schedule, task.id, warnLogger)
      } catch (error) {
        ctx.logger.warn(`bot-agent: memory task '${task.id}' automations not removed`, error)
      }
    })
    const pauseBotAutomations = (bot: Bot): Promise<void> => serializeMemoryTaskWork(async () => {
      const schedule = ctx.get('schedule') as MemoryTaskScheduleFace | undefined
      if (schedule === undefined) return
      try {
        await pauseBotMemoryTaskAutomations(schedule, bot.id, sessionAgentIdFor, warnLogger)
      } catch (error) {
        ctx.logger.warn(`bot-agent: automations for deleted bot '${bot.id}' not paused`, error)
      }
    })
    const routes = makeRoutes(ctx, domain, state, config.basePreset, config.dispatchProvider ?? 'spawn', superReinit, {
      domain: tasksDomain,
      reconcileBot,
      syncTaskBoundBots,
      removeTaskEverywhere,
      pauseBotAutomations,
    })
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
      const candidates = listBots(domain)
        .filter(bot => !bot.builtin && state.disposers.has(bot.id))
        .map(bot => ({ id: bot.id, summary: bot.summary }))
      const match = matchBotPreset(candidates, `${request.description}\n${request.prompt}`, minCoverage)
      return match === undefined ? next() : Promise.resolve(match)
    })
    // The built-in assistant's dedicated pinned session, created and greeted
    // once. Deferred and retried because schedule/workspaceRegistry may not be
    // committed yet at activation; the sequential chain is the single writer.
    let superTimer: ReturnType<typeof setTimeout> | undefined
    let superStopped = false
    const attemptSuperSession = (attempt: number): void => {
      if (superStopped) return
      superTimer = setTimeout(() => {
        void (async () => {
          try {
            const outcome = await runSuper(() => ensureSuperSession(ctx, domain))
            if (outcome === undefined) {
              if (attempt < SUPER_SETUP_MAX_ATTEMPTS) attemptSuperSession(attempt + 1)
              else ctx.logger.warn('bot-agent: super assistant session skipped: schedule/workspaceRegistry unavailable')
            }
          } catch (error) {
            if (attempt < SUPER_SETUP_MAX_ATTEMPTS) attemptSuperSession(attempt + 1)
            else ctx.logger.warn('bot-agent: super assistant session setup failed after retries', error)
          }
        })()
      }, attempt === 0 ? SUPER_SETUP_DELAY_MS : SUPER_SETUP_RETRY_MS)
    }
    attemptSuperSession(0)
    // Reconcile every existing bot's bound memory tasks at boot after the
    // schedule and workspace services settle. Legacy global proactive schedules
    // are paused once so they do not double-fire beside per-agent automations.
    let guardianTimer: ReturnType<typeof setTimeout> | undefined
    let guardianStopped = false
    const attemptGuardianTasks = (attempt: number): void => {
      if (guardianStopped) return
      guardianTimer = setTimeout(() => {
        void (async () => {
          if (guardianStopped) return
          const schedule = ctx.get('schedule') as MemoryTaskScheduleFace | undefined
          if (schedule === undefined) {
            if (attempt < SUPER_SETUP_MAX_ATTEMPTS) attemptGuardianTasks(attempt + 1)
            return
          }
          await serializeMemoryTaskWork(async () => {
            try {
              await pauseLegacyProactiveSchedules(schedule, warnLogger)
            } catch (error) {
              ctx.logger.warn('bot-agent: legacy proactive schedules not paused', error)
            }
          })
          const bots = listBots(domain)
          // The built-in super assistant owns the migrated legacy memory tree;
          // reconcile its memory tasks first, then every other visible bot.
          const superBot = bots.find(bot => bot.id === BUILTIN_BOT_ID)
          if (superBot !== undefined && !superBot.hidden) await reconcileBot(superBot)
          for (const bot of bots) {
            if (guardianStopped) return
            if (bot.hidden || bot.id === BUILTIN_BOT_ID) continue
            await reconcileBot(bot)
          }
        })()
      }, attempt === 0 ? SUPER_SETUP_DELAY_MS : SUPER_SETUP_RETRY_MS)
    }
    attemptGuardianTasks(0)
    return async () => {
      state.disposed = true
      superStopped = true
      guardianStopped = true
      if (superTimer !== undefined) clearTimeout(superTimer)
      if (guardianTimer !== undefined) clearTimeout(guardianTimer)
      archiveGuardDisposer()
      proposalDisposer()
      selfProfileDisposer()
      for (const dispose of routeDisposers) dispose()
      for (const dispose of state.disposers.values()) await dispose()
      state.disposers.clear()
      await memoryTaskTail
      await tasksDomain.close()
      await domain.close()
    }
  }, 'bot-agent: domain, routes, presets, routing')
  // The bundled agent-authoring skill travels with this package; the registry
  // owns disposal through the calling context's layer effect.
  for (const provider of createSkillProviders()) ctx.skills.registerProvider(() => provider)
}

export {
  DEFAULT_MEMORY_GUARDIAN_PROMPT,
  MEMORY_GUARDIAN_TASK_TITLE,
  ensureMemoryGuardianTask,
  findMemoryGuardianTask,
  memoryGuardianTaskTitle,
} from './memory-guardian.ts'
export type {
  EnsureMemoryGuardianTaskOptions,
  EnsureMemoryGuardianTaskResult,
  MemoryGuardianScheduleFace,
  MemoryGuardianTask,
  MemoryGuardianTaskTarget,
} from './memory-guardian.ts'
