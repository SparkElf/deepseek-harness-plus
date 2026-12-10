/**
 * Personal proactive agent: one resident heartbeat session, a filesystem
 * ledger, and the enable-switch linkage.
 *
 * The plugin owns four surfaces:
 * - the bundled `proactive-agent` skill (25 task references), whose model
 *   invocability follows the `proactive.enabled` settings key;
 * - the `proactive:` schedule set, reconciled onto one resident session
 *   (new_once reservation claimed through sessionController.create);
 * - two model-facing tools: `proactive_deliver` (auto-resume-shaped delivery)
 *   and `proactive_ledger` (the gated directory operations);
 * - the `proactiveAgent` service the settings toggle calls: applyEnabled is
 *   the single linkage executor (pause/resume schedules, flip the skill flag,
 *   gate writes, record the toggle summary).
 *
 * Memory is never written here: memory processing is dispatched to the
 * guardian session through its own existing tool. The directory lives outside
 * the memory scan roots.
 *
 * @module @sparkelf/dsh-proactive-agent
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { BUNDLED_SKILL_RANK } from '@deepseek-ai/dsh-skill'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  DEFAULT_ARCHIVE_DAYS, PROPOSAL_TYPES, ProactiveDirectory, parseFrontmatter,
  type ProposalType, type ThreadArtifacts,
} from './directory.ts'
import {
  DEFAULT_ENABLED_TASKS, PROACTIVE_TITLE_PREFIX, isProactiveTitle,
  reconcileProactiveSchedules, setProactiveSchedulesActive, type ScheduleFace,
} from './schedules.ts'
import { deliverProactiveMessage, type DeliveryAgentRef, type DeliveryFace } from './delivery.ts'
import {
  SILENCE_GAP_MS, aggregateBriefing, buildDeliveryPayload, renderBriefingMarkdown,
  shouldReturnBriefing, type DueCommitment,
} from './briefing.ts'

export * from './directory.ts'
export * from './schedules.ts'
export * from './delivery.ts'
export * from './gating.ts'
export * from './briefing.ts'
export * from './planner.ts'

/** Cordis plugin name. */
export const name = 'proactive-agent'
/**
 * Directly-read services must be declared: apply registers the skill provider
 * through `ctx.skills` and both model-facing tools through `ctx.tools`. Cordis
 * refuses an undeclared property read ("cannot get property ... without
 * inject"), which left the entry inactive at boot. Optional services
 * (schedule/sessionController/agents/sessions/settings/agentPresets/
 * proactiveCommitments) stay on `ctx.get` lookups and are deliberately not
 * required here.
 */
export const inject = ['skills', 'tools']

/** Deployment-tunable proactive behavior. */
export interface Config {
  /** Deployment fallback before the `proactive` settings namespace exists. */
  enabled: boolean
  /** Memory users root; empty resolves to `<DSH_HOME>/.memory/users`. */
  usersRoot: string
  /** Personal-scope owner id. */
  userId: string
  /** Working directory of the resident heartbeat session. */
  cwd: string
  /** Enabled task ids (per-edition default + user override). */
  enabledTasks: string[]
  /** Archive window for pending proposals. */
  archiveDays: number
}

/** Proactive configuration schema. */
export const Config: z<Config> = z.object({
  enabled: z.boolean().default(true),
  usersRoot: z.string().default(''),
  userId: z.string().default('local'),
  cwd: z.string().default(''),
  enabledTasks: z.array(z.string()).default([...DEFAULT_ENABLED_TASKS]),
  archiveDays: z.number().default(DEFAULT_ARCHIVE_DAYS),
})

/** Result of one enable-switch application (the toggle-ui contract). */
export interface ToggleResult {
  changed: boolean
  paused: string[]
  resumed: string[]
  skillEnabled: boolean
}

/** The settings service face (SettingsForms). */
interface SettingsFace {
  describe(options?: { redactSecrets?: boolean }): Array<{ ns: string; value: unknown }>
}

/**
 * The session-controller face used to claim the reserved heartbeat session.
 * Mirrors the host's real `sessionController.create` surface: the reserved id
 * is a request field, and the answer names the effective session (which may
 * differ when the reserved one already started a turn). The inner
 * `agents.createSession` shape (with a `reusable` callback) is NOT this
 * service's surface; calling it here threw and silently skipped the claim.
 * An explicit-id create under a foreign cwd is refused with RemoteError
 * `session/conflict` ("session ... belongs to ..."); a create without
 * sessionId mints a fresh session under the request cwd.
 */
interface SessionControllerFace {
  create(request: {
    sessionId?: string
    cwd?: string
    agentPreset?: string
  }): Promise<{ sessionId: string; agentPreset?: string }>
  resolveAgent(sessionId: string): Promise<{ agent?: DeliveryAgentRef; error?: unknown }>
}

/**
 * Whether a claim failure is the host's cwd-ownership refusal: RemoteError
 * `session/conflict` (the named session belongs to another cwd/release, or
 * records no cwd). The isolation is correct — the caller must abandon the
 * stale id and claim a fresh resident, not retry the refusal. Every other
 * failure stays a transient deferral. The message shape is the fallback for
 * wrappers that drop the code.
 * @param error - the caught create failure.
 * @returns true only for the ownership-refusal surface.
 */
export function isSessionCwdConflict(error: unknown): boolean {
  if ((error as { code?: unknown } | null | undefined)?.code === 'session/conflict') return true
  const message = error instanceof Error ? error.message : String(error)
  return /^session "[^"]+" (?:belongs to "[^"]*", not "[^"]*"|records no cwd and cannot be adopted)/.test(message)
}

/** The preset composition face (same selection a spawned subagent inherits). */
interface AgentPresetsFace {
  composedPreset(ctx: Context): string | undefined
}

/** Optional guardian-owned commitment seam; absent yields an empty briefing section. */
interface CommitmentsFace {
  listDue(): Promise<DueCommitment[]>
}

/** The session fields the event listener reads. */
interface SessionLike {
  id?: unknown
  header?: { origin?: unknown }
}

/** The session/event payload fields the event listener reads. */
interface SessionEventLike {
  type?: unknown
  data?: unknown
}

/** Logger face. */
interface LoggerFace {
  info(...args: unknown[]): void
  warn(...args: unknown[]): void
}

/** Host context surface; optional services are looked up, never required. */
interface HostContext {
  get(name: string): unknown
  on(name: string, listener: (...args: never[]) => void): () => void
  effect(setup: () => () => void, label: string): void
  provide(name: string, value: unknown): void
  logger?: LoggerFace
}

/** The skill directory shipped with this package. */
const SKILL_DIR = fileURLToPath(new URL('../skills/proactive-agent/', import.meta.url))
const SKILL_FILE = join(SKILL_DIR, 'SKILL.md')

/**
 * Mount the proactive agent.
 * @param ctx - this plugin's context.
 * @param config - validated configuration.
 */
export function apply(ctx: Context, config: Config): void {
  const host = ctx as unknown as Context & HostContext
  const usersRoot = config.usersRoot.trim() === '' ? join(resolveDshHome(), '.memory', 'users') : config.usersRoot
  const directory = new ProactiveDirectory(join(usersRoot, config.userId, 'proactive-agent'))
  const cwd = config.cwd.trim() === '' ? process.cwd() : config.cwd

  // Optional host services start lazily and may be absent at apply time (the
  // schedule service is one). Resolve them at call time, never capture once:
  // a captured undefined would silently disable reconciliation and delivery
  // for the whole process lifetime. Same precedent as the guardian schedule
  // setup in knowledge-base.
  const getSchedule = (): ScheduleFace | undefined => host.get('schedule') as ScheduleFace | undefined
  const getController = (): SessionControllerFace | undefined => host.get('sessionController') as SessionControllerFace | undefined
  const getAgents = (): {
    get(id: string): { status?: string } | undefined
    withoutInitiator<T>(operation: () => T): T
  } | undefined => host.get('agents') as ReturnType<typeof getAgents>
  const getSessions = (): { flush(session: unknown): Promise<boolean> } | undefined =>
    host.get('sessions') as ReturnType<typeof getSessions>
  const getPresets = (): AgentPresetsFace | undefined => host.get('agentPresets') as AgentPresetsFace | undefined

  const state = {
    enabled: config.enabled,
    stopping: false,
    heartbeatSessionId: undefined as string | undefined,
    lastUserActivityAt: undefined as string | undefined,
    reconciling: false,
    /** Stale reservation → fresh resident mapping kept for the retry passes. */
    residentReplacement: undefined as { from: string; to: string } | undefined,
  }

  /** Read the authoritative `proactive.enabled` settings key; absent namespace falls back to config. */
  const readSettingsEnabled = (): boolean => {
    const settings = host.get('settings') as SettingsFace | undefined
    if (settings === undefined) return config.enabled
    try {
      const ns = settings.describe({ redactSecrets: true }).find(entry => entry.ns === 'proactive')
      const value = ns?.value as { enabled?: unknown } | undefined
      return typeof value?.enabled === 'boolean' ? value.enabled : config.enabled
    } catch {
      return config.enabled
    }
  }
  state.enabled = readSettingsEnabled()

  // The cordis logger buffers in-process and the web host registers no disk
  // exporter, so plugin warns never reach runtime.log through it alone. The
  // console sink is the channel the supervisor captures into runtime.log
  // (llm-deepseek host precedent); failures are written to both.
  const log = {
    info: (message: string): void => {
      host.logger?.info(message)
      console.info('[proactive-agent]', message)
    },
    warn: (message: string, error?: unknown): void => {
      host.logger?.warn(message, error)
      if (error === undefined) console.warn('[proactive-agent]', message)
      else console.warn('[proactive-agent]', message, error)
    },
  }

  /**
   * Claim the reserved heartbeat session id through the host's real create
   * surface; idempotent. Returns the effective session id, or undefined when
   * the claim failed (the caller defers session-targeted work to a later pass).
   * A cwd-ownership refusal (cross-release switch: the persisted reservation
   * names a session owned by another release) abandons the stale id and claims
   * a fresh resident under this release's cwd; the old session stays archived
   * in its own release, never deleted. The replacement is recorded in summary/
   * and remembered so retry passes reuse it instead of leaking new sessions.
   */
  const ensureSession = async (sessionId: string): Promise<string | undefined> => {
    if (getAgents()?.get(sessionId) !== undefined) return sessionId
    const controller = getController()
    if (controller === undefined) {
      log.warn(`sessionController unavailable; heartbeat session ${sessionId} left for its first schedule delivery`)
      return undefined
    }
    const agentPreset = getPresets()?.composedPreset(ctx)
    const preset = agentPreset === undefined ? {} : { agentPreset }
    const claim = async (request: { sessionId?: string }): Promise<string | undefined> => {
      const created = await controller.create({ ...request, cwd, ...preset })
      return typeof created.sessionId === 'string' && created.sessionId !== '' ? created.sessionId : request.sessionId
    }
    // A previous pass already replaced this stale reservation; reuse that
    // fresh resident instead of claiming another new session on every retry.
    const replacement = state.residentReplacement
    const requestedId = replacement !== undefined && replacement.from === sessionId ? replacement.to : sessionId
    try {
      return await claim({ sessionId: requestedId })
    } catch (error) {
      if (!isSessionCwdConflict(error)) {
        log.warn(`claiming heartbeat session ${requestedId} failed`, error)
        return undefined
      }
      log.warn(`heartbeat session ${requestedId} belongs to another release cwd; claiming a fresh resident session (old session left archived)`, error)
      try {
        const fresh = await claim({})
        if (fresh === undefined || fresh === requestedId) {
          log.warn('fresh heartbeat claim answered no new session id; resident replacement deferred')
          return undefined
        }
        state.residentReplacement = { from: sessionId, to: fresh }
        await recordResidentReplacement(sessionId, fresh, error)
        return fresh
      } catch (freshError) {
        log.warn('claiming fresh heartbeat session failed', freshError)
        return undefined
      }
    }
  }

  /** Persist the resident replacement audit: old id archived, new id authoritative. */
  const recordResidentReplacement = async (from: string, to: string, cause: unknown): Promise<void> => {
    try {
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '')
      await directory.writeSummary({
        task: 'resident',
        slug: `replace-${stamp}`,
        received: `认领心跳会话 ${from} 被宿主拒绝（跨 release 归属）：${cause instanceof Error ? cause.message : String(cause)}`,
        did: `弃用旧 id ${from}（旧会话留档不删），在当前 release cwd 新建认领会话 ${to}；proactive schedule 全集重指向新会话`,
        delivery: 'n/a',
        outcome: 'ok',
      })
    } catch (error) {
      log.warn('writing resident replacement summary failed', error)
    }
  }

  /** Reconcile the schedule set onto the resident session; true when the pass completed. */
  const reconcile = async (): Promise<boolean> => {
    if (state.reconciling) return false
    const schedule = getSchedule()
    if (schedule === undefined) {
      log.warn('schedule service unavailable; proactive schedules not reconciled')
      return false
    }
    state.reconciling = true
    try {
      const result = await reconcileProactiveSchedules({
        schedule,
        ensureSession,
        cwd,
        enabledTasks: config.enabledTasks,
        enabled: state.enabled,
        logger: log,
      })
      state.heartbeatSessionId = result.heartbeatSessionId === '' ? undefined : result.heartbeatSessionId
      return result.heartbeatSessionId !== '' && result.failed.length === 0
    } catch (error) {
      log.warn('schedule reconciliation failed', error)
      return false
    } finally {
      state.reconciling = false
    }
  }

  /**
   * One reconcile pass plus bounded retries: boot-time services can lag the
   * schedule service, and a transient store failure must not leave the set
   * incomplete until the next toggle or restart.
   */
  const reconcileRetrying = async (attempt: number): Promise<void> => {
    if (state.stopping) return
    const complete = await reconcile()
    if (!complete && attempt < 15) {
      setTimeout(() => { void reconcileRetrying(attempt + 1) }, 2000)
    }
  }

  /** Record one toggle change; the switch's own audit is written in both directions. */
  const writeToggleSummary = async (enabled: boolean, paused: string[], resumed: string[]): Promise<void> => {
    try {
      // HHmmss suffix keeps same-day same-direction toggles distinct: a fixed
      // on/off slug would overwrite the earlier file while the index appended a
      // second row, losing audit history. Matches the toggle-ui fallback naming.
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '')
      await directory.writeSummary({
        task: 'toggle',
        slug: `${enabled ? 'on' : 'off'}-${stamp}`,
        received: `proactive.enabled → ${String(enabled)}`,
        did: enabled
          ? `恢复 proactive schedule ${resumed.length} 条，技能启用，恢复 proposals/summary 写入`
          : `暂停 proactive schedule ${paused.length} 条（含 30m 巡检），技能禁用，停止 proposals/summary 写入；已存保留可查不投递`,
        delivery: 'n/a',
        outcome: 'toggle',
      })
    } catch (error) {
      log.warn('writing toggle summary failed', error)
    }
  }

  /** The single linkage executor the settings toggle calls. */
  const applyEnabled = async (enabled: boolean): Promise<ToggleResult> => {
    const changed = state.enabled !== enabled
    state.enabled = enabled
    if (!changed) return { changed: false, paused: [], resumed: [], skillEnabled: enabled }
    let paused: string[] = []
    let resumed: string[] = []
    const schedule = getSchedule()
    if (schedule === undefined) {
      log.warn('schedule service unavailable; toggle cannot pause/resume proactive schedules')
    } else {
      try {
        const ids = await setProactiveSchedulesActive(schedule, enabled)
        if (enabled) resumed = ids
        else paused = ids
      } catch (error) {
        log.warn('schedule pause/resume failed', error)
      }
    }
    if (enabled) {
      try {
        await directory.ensureLayout()
        await reconcileRetrying(0)
      } catch (error) {
        log.warn('re-enable reconcile failed', error)
      }
    }
    await writeToggleSummary(enabled, paused, resumed)
    log.info(`enabled=${String(enabled)} (paused ${paused.length}, resumed ${resumed.length})`)
    return { changed: true, paused, resumed, skillEnabled: enabled }
  }

  // ---- bundled skill registration (model invocability follows the switch) ----
  const skillEntry = async () => {
    const source = await readFile(SKILL_FILE, 'utf8')
    const { fields } = parseFrontmatter(source)
    return {
      name: 'proactive-agent',
      description: fields.description ?? '',
      summary: fields.summary ?? '',
      invocation: { modelInvocable: state.enabled, userInvocable: true },
      provider: 'proactive-agent',
      source: 'bundled',
      resourceBase: { kind: 'directory', path: SKILL_DIR },
      rank: BUNDLED_SKILL_RANK,
      locator: new URL('../skills/proactive-agent/SKILL.md', import.meta.url),
      path: SKILL_FILE,
    } as const
  }
  ctx.skills.registerProvider(() => ({
    name: 'proactive-agent',
    list: async () => [await skillEntry()],
    async get() {
      return { ...(await skillEntry()), content: await readFile(SKILL_FILE, 'utf8') }
    },
  }))

  // ---- model-facing tools ----
  const getDeliveryFace = (): DeliveryFace | undefined => {
    const controller = getController()
    const sessions = getSessions()
    if (controller === undefined || sessions === undefined) return undefined
    return {
      withoutInitiator: operation => getAgents()?.withoutInitiator(operation) ?? operation(),
      resolveAgent: sessionId => controller.resolveAgent(sessionId),
      flush: session => sessions.flush(session),
      logger: log,
    }
  }

  ctx.tools.register(defineTool({
    name: 'proactive_deliver',
    description: 'Deliver one proactive-agent decision/briefing text to another session (typically the super-assistant user session) through the official auto-resume shape: resolveAgent → followup(agent-message) → flush. Refused while proactive.enabled is off. NO_ACTION results are never delivered.',
    parameters: {
      session_id: { type: 'string', required: true, description: 'Target session id (the super-assistant user session).' },
      text: { type: 'string', required: true, description: 'The delivery text: unified payload markdown/JSON per the skill delivery section.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          outcome: { type: 'string', required: true },
        },
      },
      render: (_args: unknown, value: { outcome: string }) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args: { session_id: string; text: string }, exec: { agent?: { id: string } }) {
      if (!state.enabled) throw new Error('proactive-agent is disabled (proactive.enabled=false); delivery refused')
      const deliveryFace = getDeliveryFace()
      if (deliveryFace === undefined) throw new Error('proactive_deliver requires sessionController and sessions services')
      const senderSessionId = exec.agent?.id ?? state.heartbeatSessionId
      if (senderSessionId === undefined) throw new Error('proactive_deliver has no sender session (heartbeat not reconciled yet)')
      const result = await deliverProactiveMessage(deliveryFace, {
        sessionId: args.session_id,
        text: args.text,
        kind: 'agent-message',
        senderSessionId,
        superseded: () => state.stopping,
      })
      return { outcome: result.outcome }
    },
  }))

  const writeActions = new Set(['summary', 'proposal', 'report', 'inbox', 'archive', 'cursor_write'])
  ctx.tools.register(defineTool({
    name: 'proactive_ledger',
    description: 'Read and write the proactive-agent/ filesystem ledger (zero new tables). Write actions (summary/proposal/report/inbox/archive/cursor_write) are refused while proactive.enabled is off; reads and user feedback stay available so existing proposals remain queryable. Dedupe before creating: action=active checks pending proposals by task/thread_ref.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['summary', 'proposal', 'feedback', 'report', 'inbox', 'archive', 'cursor_read', 'cursor_write', 'active', 'summaries'],
        description: 'Ledger operation.',
      },
      task: { type: 'string', description: 'Task id (summary/proposal/report/active filter).' },
      type: { type: 'string', enum: [...PROPOSAL_TYPES], description: 'Proposal type (proposal action).' },
      thread_ref: { type: 'string', description: 'Thread/scene reference (proposal/active filter).' },
      slug: { type: 'string', description: 'Filename slug (summary/proposal/report/inbox).' },
      id: { type: 'string', description: 'Proposal id (feedback).' },
      feedback: { type: 'string', description: 'User feedback value, e.g. adopted/ignored/edited (feedback).' },
      body: { type: 'string', description: 'Markdown body; source_refs belong here (proposal/report/inbox).' },
      title: { type: 'string', description: 'Report title (report).' },
      source: { type: 'string', description: 'External source name (inbox).' },
      received: { type: 'string', description: 'What this round received (summary).' },
      did: { type: 'string', description: 'What this round did (summary).' },
      delivery: { type: 'string', description: 'Delivery status text (summary).' },
      outcome: { type: 'string', description: 'ok|failed|no_action|sleep|toggle|briefing (summary).' },
      tokens: { type: 'number', description: 'Tokens consumed this round (summary).' },
      artifacts: { type: 'string', description: 'JSON array of {thread, links:[{label, relPath}]} groups (summary).' },
      timestamp: { type: 'string', description: 'ISO cursor value = last processed event time (cursor_write).' },
      since: { type: 'string', description: 'ISO lower bound on created_at (summaries).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          result: { type: 'string', required: true },
        },
      },
      render: (_args: unknown, value: { ok: boolean; result: string }) => [{ type: 'text', text: value.result }],
    },
    async execute(args: Record<string, unknown>) {
      const action = String(args.action ?? '')
      const text = (key: string): string => typeof args[key] === 'string' ? args[key] as string : ''
      if (writeActions.has(action) && !state.enabled) {
        throw new Error('proactive-agent is disabled (proactive.enabled=false); ledger writes refused (reads stay available)')
      }
      switch (action) {
        case 'summary': {
          let artifacts: ThreadArtifacts[] | undefined
          if (typeof args.artifacts === 'string' && args.artifacts !== '') artifacts = JSON.parse(args.artifacts) as ThreadArtifacts[]
          const relPath = await directory.writeSummary({
            task: text('task'),
            slug: text('slug') === '' ? undefined : text('slug'),
            received: text('received'),
            did: text('did'),
            artifacts,
            tokens: typeof args.tokens === 'number' ? args.tokens : undefined,
            delivery: text('delivery'),
            outcome: text('outcome') === '' ? undefined : text('outcome'),
          })
          return { ok: true, result: relPath }
        }
        case 'proposal': {
          const proposal = await directory.writeProposal({
            task: text('task'),
            type: text('type') as ProposalType,
            threadRef: text('thread_ref'),
            slug: text('slug'),
            body: text('body'),
          })
          return { ok: true, result: JSON.stringify({ id: proposal.frontmatter.id, path: proposal.relPath }) }
        }
        case 'feedback': {
          // User disposition of an existing proposal stays available while off.
          const proposal = await directory.applyFeedback(text('id'), text('feedback'))
          if (proposal === undefined) throw new Error(`proposal "${text('id')}" not found in the pending set`)
          return { ok: true, result: JSON.stringify({ id: proposal.frontmatter.id, path: proposal.relPath }) }
        }
        case 'report': {
          const relPath = await directory.writeReport({ task: text('task'), slug: text('slug'), title: text('title'), body: text('body') })
          return { ok: true, result: relPath }
        }
        case 'inbox': {
          const relPath = await directory.writeInbox({ source: text('source'), slug: text('slug'), content: text('body') })
          return { ok: true, result: relPath }
        }
        case 'archive': {
          const moved = await directory.archiveExpired(new Date(), config.archiveDays)
          return { ok: true, result: JSON.stringify(moved) }
        }
        case 'cursor_read': {
          const cursor = await directory.readCursor()
          return { ok: true, result: JSON.stringify({ cursor: cursor ?? null }) }
        }
        case 'cursor_write': {
          await directory.writeCursor(text('timestamp'))
          return { ok: true, result: text('timestamp') }
        }
        case 'active': {
          const active = await directory.activeProposals()
          const filtered = active.filter(proposal =>
            (text('task') === '' || proposal.frontmatter.task === text('task'))
            && (text('thread_ref') === '' || proposal.frontmatter.thread_ref === text('thread_ref')))
          return { ok: true, result: JSON.stringify(filtered.map(proposal => ({ ...proposal.frontmatter, path: proposal.relPath }))) }
        }
        case 'summaries': {
          const since = text('since')
          const records = (await directory.listSummaries()).filter(record => since === '' || record.meta.created_at >= since)
          return { ok: true, result: JSON.stringify(records.map(record => ({ ...record.meta, path: record.relPath }))) }
        }
        default:
          throw new Error(`unknown ledger action "${action}"`)
      }
    },
  }))

  // ---- the service the settings toggle calls ----
  host.provide('proactiveAgent', {
    applyEnabled,
    isEnabled: (): boolean => state.enabled,
    heartbeatSessionId: (): string | undefined => state.heartbeatSessionId,
    listScheduleIds: async (): Promise<string[]> => {
      const schedule = getSchedule()
      if (schedule === undefined) return []
      const items = (await schedule.list({ limit: 500 })).items.filter(item => isProactiveTitle(item.title))
      return items.map(item => item.id)
    },
  })

  // ---- return-briefing trigger: first user message after a ≥6h silence ----
  const onSessionEvent = (session: SessionLike, event: SessionEventLike): void => {
    if (event.type !== 'user/message') return
    const data = event.data as { source?: { kind?: unknown } } | undefined
    if (data?.source?.kind !== 'user') return
    const sessionId = typeof session.id === 'string' ? session.id : undefined
    if (sessionId === undefined) return
    const origin = session.header?.origin
    if (origin === 'subagent' || origin === 'side') return
    if (sessionId === state.heartbeatSessionId) return
    const now = new Date()
    const previous = state.lastUserActivityAt
    state.lastUserActivityAt = now.toISOString()
    if (!state.enabled || previous === undefined) return
    const gap = now.getTime() - Date.parse(previous)
    if (!Number.isFinite(gap) || gap < SILENCE_GAP_MS) return
    void (async () => {
      try {
        const summaries = await directory.listSummaries()
        const lastBrief = summaries.filter(record => record.meta.task === 'briefing').at(-1)
        const trigger = shouldReturnBriefing({
          now,
          lastUserActivityAt: previous,
          firstUserTurn: true,
          userOnline: false,
          lastBriefDate: lastBrief?.meta.created_at.slice(0, 10),
        })
        if (trigger !== 'brief') return
        const commitments = await (host.get('proactiveCommitments') as CommitmentsFace | undefined)?.listDue().catch(() => []) ?? []
        const aggregate = aggregateBriefing({ proposals: await directory.activeProposals(), commitments, patrolAlerts: [] })
        if (aggregate.items.length === 0) return
        const payload = buildDeliveryPayload({
          intentType: 'digest',
          urgency: 'medium',
          userLoad: 'idle',
          title: '回归简报：你不在时攒下的事',
          whyNow: `静默 ${Math.round(gap / 3_600_000)} 小时后回来，一页收口`,
          bodyMarkdown: renderBriefingMarkdown(aggregate),
          sourceRefs: aggregate.items.map(item => item.ref),
          actions: ['查看详情', '全部稍后处理'],
          now,
        })
        let outcome = 'skipped:no-delivery-face'
        const deliveryFace = getDeliveryFace()
        if (deliveryFace !== undefined && state.heartbeatSessionId !== undefined) {
          const result = await deliverProactiveMessage(deliveryFace, {
            sessionId,
            text: `【回归简报】\n${payload.payload.body_markdown}`,
            kind: 'agent-message',
            senderSessionId: state.heartbeatSessionId,
            summary: payload.payload.title,
            superseded: () => state.stopping,
          })
          outcome = result.outcome
        }
        await directory.writeSummary({
          task: 'briefing',
          received: `用户回归 ${sessionId}（静默 ${Math.round(gap / 3_600_000)}h）`,
          did: `聚合活跃 proposals ${aggregate.counts.proposals} 项/到期承诺 ${commitments.length} 项，一页 L2 载荷`,
          artifacts: [{
            thread: 'return-briefing',
            links: aggregate.items.filter(item => item.kind === 'proposal').map(item => ({ label: item.label, relPath: item.ref })),
          }],
          delivery: outcome,
          outcome: 'briefing',
          now,
        })
      } catch (error) {
        log.warn('return briefing failed', error)
      }
    })()
  }

  const onSettingsUpdated = (ns: string): void => {
    if (ns !== 'proactive') return
    void applyEnabled(readSettingsEnabled()).catch(error => {
      log.warn('applying settings change failed', error)
    })
  }

  ctx.effect(() => {
    const offSession = host.on('session/event', onSessionEvent as (...args: never[]) => void)
    const offSettings = host.on('settings/document-updated', onSettingsUpdated as (...args: never[]) => void)
    // Startup: an enabled deployment reconciles the schedule set; a disabled
    // one only pauses whatever a previous run left active. No directory writes
    // happen while disabled. The schedule service starts lazily, so retry
    // until it is ready (guardian-schedule precedent) instead of giving up
    // silently on the first miss.
    const setupSchedules = async (attempt: number): Promise<void> => {
      if (state.stopping) return
      const schedule = getSchedule()
      if (schedule === undefined) {
        if (attempt < 15) {
          setTimeout(() => { void setupSchedules(attempt + 1) }, 2000)
          return
        }
        log.warn('schedule service unavailable after retries; proactive schedules not reconciled')
        return
      }
      if (state.enabled) {
        try {
          await directory.ensureLayout()
        } catch (error) {
          log.warn('creating directory layout failed', error)
        }
        await reconcileRetrying(0)
      } else {
        await setProactiveSchedulesActive(schedule, false).catch(error => {
          log.warn('startup pause failed', error)
        })
      }
    }
    void setupSchedules(0)
    return () => {
      state.stopping = true
      offSession()
      offSettings()
    }
  }, 'proactive-agent: schedules, skill flag, delivery gating, return briefing')
}
