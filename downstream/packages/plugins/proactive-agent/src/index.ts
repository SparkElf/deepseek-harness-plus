/**
 * Personal proactive agent: one resident heartbeat session, a filesystem
 * ledger, and the enable-switch linkage.
 *
 * The plugin owns four surfaces:
 * - the bundled `proactive-agent` skill (25 task references), whose model
 *   invocability follows the `proactive.enabled` settings key;
 * - the `proactive:` schedule set, reconciled onto one resident session
 *   (new_once reservation resumed by id, created only when truly missing),
 *   named 「超级助手后台」 and grouped under the stable default workspace;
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
  reconcileProactiveSchedules, setProactiveSchedulesActive, type ProactiveAgentProfile, type ScheduleFace,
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

/** Display title of the resident heartbeat session; a user rename pins the title and is never overwritten. */
export const RESIDENT_SESSION_TITLE = '超级助手后台'

/**
 * Agent (bot) id and agent preset the resident session binds to wear the super
 * assistant's avatar. A stable protocol id shared with bot-agent's
 * `RESIDENT_BOT_ID` (the built-in hidden resident bot, avatar `super`,
 * background persona without memory writes). Kept as a literal so this plugin
 * needs no runtime dependency on bot-agent.
 */
export const RESIDENT_PRESET = 'bot-proactive-resident'

/** Deployment-tunable proactive behavior. */
export interface Config {
  /** Deployment fallback before the `proactive` settings namespace exists. */
  enabled: boolean
  /** Memory users root; empty resolves to `<DSH_HOME>/.memory/users`. */
  usersRoot: string
  /** Personal-scope owner id. */
  userId: string
  /**
   * Explicit working directory of the resident heartbeat session; empty
   * resolves the stable workspace anchor (default workspace first) so the
   * resident survives release switches.
   */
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
 * `resolveAgent` resumes a persisted session by id regardless of its recorded
 * cwd or started turns — the resident is reused, never re-created, across
 * restarts and release switches. `create` is only for a truly missing id: it
 * creates under the requested sessionId when no session is stored, and mints
 * a fresh id when the named one already started a turn.
 */
interface SessionControllerFace {
  create(request: {
    sessionId?: string
    cwd?: string
    agentPreset?: string
    agentId?: string
  }): Promise<{ sessionId: string; agentPreset?: string }>
  resolveAgent(sessionId: string): Promise<{ agent?: DeliveryAgentRef; error?: unknown }>
}

/** The preset composition face (same selection a spawned subagent inherits). */
interface AgentPresetsFace {
  composedPreset(ctx: Context): string | undefined
  /** The deployment default preset (`selectedDefault ?? default`); undefined when none is configured. */
  readonly defaultId: string | undefined
  presetForSession(session: unknown): string | null
  select(agent: unknown, agentPreset: string): Promise<string>
}

/** The workspace registry face that anchors, groups, and pins the resident (guardian precedent). */
interface WorkspaceRegistryFace {
  list(): Array<{ readonly defaultEnvironmentId: string; readonly title: string }>
  readonly defaultWorkspace?: { readonly defaultEnvironmentId: string } | undefined
  readonly archivedSessionIds: readonly string[]
  readonly environments: { mainDirectory(id: string): string }
  resolveByPath(path: string): Promise<{
    readonly defaultEnvironmentId: string
    attachSession(sessionId: string): Promise<void>
  } | undefined>
  pinSession(sessionId: string): Promise<void>
}

/** The session-title face that names the resident; a user-source title pins the name. */
interface SessionTitleFace {
  get(session: unknown): { title: string; source: { kind: string } } | undefined
  rename(session: unknown, title: string): unknown
}

/** One open resident turn tracked for the code-enforced round summary. */
interface ResidentTurn {
  turn: number
  /** A schedule/webhook delivery entered this turn — a heartbeat round, not compaction or a user visit. */
  heartbeatInput: boolean
  /** The model already wrote a summary through proactive_ledger this turn. */
  summaryWritten: boolean
  tokens: number
  lastText: string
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

/** Bot-agent per-agent memory policy face, read structurally when mounted. */
interface BotAgentPolicyFace {
  memoryPolicyFor?(agentId: string): { readonly proactive?: boolean } | undefined
  listProactiveAgents?(): readonly ProactiveAgentProfile[]
}

/**
 * Read the calling Session's agent binding from a tool execution context.
 * @param exec - tool execution context supplied by the registry.
 * @returns the header agentId, or undefined when the session has none.
 */
function agentIdFromExec(exec: unknown): string | undefined {
  if (typeof exec !== 'object' || exec === null) return undefined
  const agent = (exec as { agent?: unknown }).agent
  if (typeof agent !== 'object' || agent === null) return undefined
  const session = (agent as { session?: unknown }).session
  if (typeof session !== 'object' || session === null) return undefined
  const header = (session as { header?: unknown }).header
  if (typeof header !== 'object' || header === null) return undefined
  const raw = (header as { agentId?: unknown }).agentId
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  return trimmed === '' ? undefined : trimmed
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

/** One reference-bound tool group from the skill's frontmatter `sections`. */
interface SkillSectionMetadata {
  readonly ref: string
  readonly tools: readonly string[]
}

/** Whether a sections reference stays inside its skill directory. */
function isSkillRelativeRef(ref: string): boolean {
  if (ref.length === 0 || ref.startsWith('/') || ref.startsWith('\\') || /^[a-zA-Z]:/.test(ref) || ref.includes('\0')) return false
  return ref.split(/[\\/]/).every(segment => segment.length > 0 && segment !== '.' && segment !== '..')
}

/** Unquote one simple YAML scalar. */
function unquoteYaml(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

/**
 * Parse the top-level `sections` declaration from a skill's frontmatter.
 * Malformed declarations are dropped, leaving groups whole-skill.
 * @param source - full SKILL.md text.
 * @returns validated sections, or undefined when absent or malformed.
 */
function skillSectionsOf(source: string): readonly SkillSectionMetadata[] | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(source)
  if (match === null) return undefined
  const lines = (match[1] ?? '').split(/\r?\n/u)
  const start = lines.findIndex(line => /^sections\s*:/u.test(line))
  if (start < 0) return undefined
  const header = lines[start] ?? ''
  if (/^sections\s*:\s*\[\s*\]\s*$/u.test(header)) return []
  if (!/^sections\s*:\s*$/u.test(header)) return undefined
  const entries: Array<{ ref?: string; tools?: string[] }> = []
  let current: { ref?: string; tools?: string[] } | undefined
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (!/^\s/u.test(line)) break
    const item = /^\s*-\s+ref:\s*(.+?)\s*$/u.exec(line)
    if (item !== null) {
      if (current !== undefined) entries.push(current)
      current = { ref: unquoteYaml(item[1] ?? '') }
      continue
    }
    const tools = /^\s+tools:\s*\[(.*)\]\s*$/u.exec(line)
    if (tools !== null && current !== undefined) {
      const raw = tools[1] ?? ''
      const parts = raw.split(',')
      const values = parts.map(part => unquoteYaml(part)).filter(part => part !== '')
      if (raw.trim() !== '' && (values.length !== parts.length || parts.some(part => part.trim() === ''))) return undefined
      current.tools = values
      continue
    }
    return undefined
  }
  if (current !== undefined) entries.push(current)
  const sections: SkillSectionMetadata[] = []
  for (const entry of entries) {
    if (entry.ref === undefined || !isSkillRelativeRef(entry.ref) || entry.tools === undefined) return undefined
    if (!entry.tools.every(tool => tool.length > 0)) return undefined
    sections.push({ ref: entry.ref, tools: entry.tools })
  }
  return sections
}
const SKILL_FILE = join(SKILL_DIR, 'SKILL.md')

/** Outcome of a fallback round summary: the turn failure, else the model's own exit marker. */
function fallbackOutcome(reason: unknown, lastText: string): string {
  if (reason === 'error') return 'failed'
  if (/\bNO_ACTION\b/.test(lastText)) return 'no_action'
  if (/\bSLEEP\b/.test(lastText)) return 'sleep'
  return 'ok'
}

/**
 * Mount the proactive agent.
 * @param ctx - this plugin's context.
 * @param config - validated configuration.
 */
export function apply(ctx: Context, config: Config): void {
  const host = ctx as unknown as Context & HostContext
  const usersRoot = config.usersRoot.trim() === '' ? join(resolveDshHome(), '.memory', 'users') : config.usersRoot
  const directory = new ProactiveDirectory(join(usersRoot, config.userId, 'proactive-agent'))

  // Optional host services start lazily and may be absent at apply time (the
  // schedule service is one). Resolve them at call time, never capture once:
  // a captured undefined would silently disable reconciliation and delivery
  // for the whole process lifetime. Same precedent as the guardian schedule
  // setup in knowledge-base.
  const getSchedule = (): ScheduleFace | undefined => host.get('schedule') as ScheduleFace | undefined
  const getController = (): SessionControllerFace | undefined => host.get('sessionController') as SessionControllerFace | undefined
  const getAgents = (): {
    get(id: string): { status?: string; session?: unknown } | undefined
    withoutInitiator<T>(operation: () => T): T
  } | undefined => host.get('agents') as ReturnType<typeof getAgents>
  const getSessions = (): { flush(session: unknown): Promise<boolean> } | undefined =>
    host.get('sessions') as ReturnType<typeof getSessions>
  const getPresets = (): AgentPresetsFace | undefined => host.get('agentPresets') as AgentPresetsFace | undefined
  const getWorkspaceRegistry = (): WorkspaceRegistryFace | undefined => host.get('workspaceRegistry') as WorkspaceRegistryFace | undefined
  const getSessionTitle = (): SessionTitleFace | undefined => host.get('sessionTitle') as SessionTitleFace | undefined
  const getBotAgent = (): BotAgentPolicyFace | undefined => host.get('botAgent') as BotAgentPolicyFace | undefined

  // Group-chat room workspaces are auxiliary sidebar-hidden groups; the resident
  // is never anchored in one (guardian precedent).
  const workspaceDirectory = (
    registry: WorkspaceRegistryFace,
    workspace: { readonly defaultEnvironmentId: string } | undefined,
  ): string | undefined => {
    if (workspace === undefined) return undefined
    try {
      return registry.environments.mainDirectory(workspace.defaultEnvironmentId)
    } catch {
      return undefined
    }
  }
  const isRoomWorkspace = (path: string | undefined, title: string): boolean =>
    (path?.includes('/group-chat/rooms/') ?? false) || title.startsWith('群聊·')

  /**
   * The resident's stable working directory: the durable default workspace,
   * else the workspace registered at the launch directory, else the first
   * non-room workspace, else the launch directory. A release mirror path is
   * never the anchor — it changes on every switch and forks the resident.
   * An explicit config.cwd overrides the chain. Resolved lazily: at apply the
   * workspace registry may not be committed yet.
   */
  const resolveStableCwd = async (): Promise<string> => {
    if (config.cwd.trim() !== '') return config.cwd
    const launchDirectory = process.cwd()
    const registry = getWorkspaceRegistry()
    if (registry === undefined) return launchDirectory
    const registeredLaunch = await registry.resolveByPath(launchDirectory).catch(() => undefined)
    const stable = workspaceDirectory(registry, registry.defaultWorkspace) ?? workspaceDirectory(registry, registeredLaunch)
    if (stable !== undefined) return stable
    for (const workspace of registry.list()) {
      const path = workspaceDirectory(registry, workspace)
      if (path !== undefined && !isRoomWorkspace(path, workspace.title)) return path
    }
    return launchDirectory
  }

  const state = {
    enabled: config.enabled,
    stopping: false,
    heartbeatSessionId: undefined as string | undefined,
    lastUserActivityAt: undefined as string | undefined,
    reconciling: false,
    /** Archived reservation → fresh resident mapping kept for the retry passes. */
    residentReplacement: undefined as { from: string; to: string } | undefined,
    /** Open turn of the resident session, for the code-enforced round summary. */
    residentTurn: undefined as ResidentTurn | undefined,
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

  /**
   * Effective proactive switch for one calling agent: the per-agent memory
   * policy when bot-agent is mounted and knows the agent, gated by the global
   * settings kill switch; without bot-agent it is the global switch.
   */
  const agentProactiveEnabled = (agentId: string | undefined): boolean => {
    if (!state.enabled) return false
    if (agentId === undefined) return true
    const policy = getBotAgent()?.memoryPolicyFor?.(agentId)
    return typeof policy?.proactive === 'boolean' ? policy.proactive : true
  }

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
   * Resolve the resident session by id; create only when it is truly missing.
   * A live agent is reused in place; a persisted one is resumed by id regardless
   * of its recorded cwd (the guardian precedent: cwd is grouping-only), so
   * restarts and release switches never fork the resident. An archived target
   * (the cleanup lever) is replaced by a fresh resident under the stable cwd;
   * the replacement is remembered so retry passes do not leak another session.
   * Returns the effective session id, or undefined when the claim must wait.
   */
  const ensureSession = async (sessionId: string, cwd: string): Promise<string | undefined> => {
    const replacement = state.residentReplacement
    const requestedId = replacement !== undefined && replacement.from === sessionId ? replacement.to : sessionId
    const archived = getWorkspaceRegistry()?.archivedSessionIds.includes(requestedId) === true
    const controller = getController()
    if (!archived) {
      if (getAgents()?.get(requestedId) !== undefined) {
        await dressSession(requestedId, cwd)
        return requestedId
      }
      if (controller === undefined) {
        log.warn(`sessionController unavailable; heartbeat session ${requestedId} left for its first schedule delivery`)
        return undefined
      }
      const resolved = await controller.resolveAgent(requestedId)
      if (resolved.agent !== undefined) {
        await dressSession(requestedId, cwd)
        return requestedId
      }
      const code = (resolved.error as { code?: unknown } | null | undefined)?.code
      if (code !== 'session/not-found') {
        // The session exists but is busy, writer-held, or its resume failed;
        // deferring keeps the reservation instead of minting a duplicate.
        log.warn(`heartbeat session ${requestedId} not resolvable yet (${String(code ?? resolved.error)}); deferring to a later pass`)
        return undefined
      }
    }
    if (controller === undefined) {
      log.warn(`sessionController unavailable; heartbeat session ${requestedId} left for its first schedule delivery`)
      return undefined
    }
    const agentPreset = getPresets()?.composedPreset(ctx)
    const preset = agentPreset === undefined ? {} : { agentPreset }
    try {
      // Bind the resident bot directly in the Session header; the resident
      // preset is selected after creation by dressSession, so a deployment
      // without that preset still creates the session and warns once.
      const created = await controller.create({
        ...(archived ? {} : { sessionId: requestedId }), cwd, agentId: RESIDENT_PRESET, ...preset,
      })
      const effective = typeof created.sessionId === 'string' && created.sessionId !== '' ? created.sessionId : requestedId
      if (archived) {
        state.residentReplacement = { from: sessionId, to: effective }
        await recordResidentReplacement(sessionId, effective, cwd)
        await dressSession(effective, cwd)
        return effective
      }
      if (effective !== requestedId) {
        // A concurrent first delivery started the reserved turn between resolve
        // and create, so the host minted a blank session. The reservation stays
        // authoritative; the minted blank is audited for cleanup, never used.
        log.warn(`heartbeat claim minted ${effective} while ${requestedId} already started; keeping the reservation`)
        await auditResident('orphan', `认领 ${requestedId} 时宿主另铸空白会话 ${effective}（预留会话已开轮）`, `保留预留 id ${requestedId} 为 resident；空白会话 ${effective} 留档待清理裁量，不投递不删除`)
      }
      await dressSession(requestedId, cwd)
      return requestedId
    } catch (error) {
      log.warn(`claiming heartbeat session ${requestedId} failed`, error)
      return undefined
    }
  }

  /**
   * Name, group, and pin the resident session (guardian precedent). Every step
   * is display-only and best-effort: a failure warns and never blocks reuse or
   * delivery. A user-source title pins the name and is never overwritten.
   */
  const dressSession = async (sessionId: string, cwd: string): Promise<void> => {
    const agent = getAgents()?.get(sessionId)
    const session = agent?.session
    const titles = getSessionTitle()
    if (titles !== undefined && session !== undefined) {
      try {
        const snapshot = titles.get(session)
        if (snapshot === undefined || snapshot.source.kind !== 'user') titles.rename(session, RESIDENT_SESSION_TITLE)
      } catch (error) {
        log.warn(`naming resident session ${sessionId} failed`, error)
      }
    }
    // Bind the resident preset so the row wears the super assistant's avatar
    // (bot-agent resolves the avatar from the preset's bot). Only while the
    // session still runs the deployment default: a preset the user chose is
    // respected, never overwritten — the same principle as the pinned title.
    // The deployment default is the registry's `defaultId`, NOT this plugin's
    // `composedPreset(ctx)`: the plugin ctx is not mounted under a preset
    // generation, so its composed preset is undefined even when the session
    // runs the deployment default ('standard'), which silently skipped the bind.
    const presets = getPresets()
    if (presets !== undefined && agent !== undefined && session !== undefined) {
      try {
        const current = presets.presetForSession(session)
        const deploymentDefault = presets.defaultId
        if (current !== RESIDENT_PRESET && (current === null || current === deploymentDefault)) {
          await presets.select(agent, RESIDENT_PRESET)
        } else if (current !== RESIDENT_PRESET) {
          log.warn(`resident ${sessionId} keeps the user-chosen preset ${String(current)}; super avatar not bound`)
        }
      } catch (error) {
        log.warn(`binding resident preset for ${sessionId} failed`, error)
      }
    }
    const registry = getWorkspaceRegistry()
    if (registry === undefined) return
    try {
      const workspace = await registry.resolveByPath(cwd)
      await workspace?.attachSession(sessionId)
    } catch (error) {
      // A legacy resident recorded under a release mirror cwd cannot join the
      // stable workspace; archiving it is the cleanup lever, not a fork.
      log.warn(`resident ${sessionId} did not join the workspace at ${cwd}: ${String(error)}`)
    }
    void pinResident(sessionId, 0)
  }

  /** Pin the resident ahead of unpinned sessions; bounded retry like the guardian pin. */
  const pinResident = async (sessionId: string, tries: number): Promise<void> => {
    if (state.stopping) return
    const registry = getWorkspaceRegistry()
    if (registry === undefined) return
    try {
      await registry.pinSession(sessionId)
    } catch {
      // Display-only: the registry may not know the session yet; retry bounded.
      if (tries < 8) setTimeout(() => { void pinResident(sessionId, tries + 1) }, 2000)
    }
  }

  /** Persist the archived-resident replacement audit: old id archived, new id authoritative. */
  const recordResidentReplacement = async (from: string, to: string, cwd: string): Promise<void> => {
    await auditResident('replace', `心跳会话 ${from} 已进入归档集（清理裁量），不再作为 resident 复用`, `旧会话留档不删；在稳定工作目录 ${cwd} 新建认领会话 ${to}，proactive schedule 全集重指向新会话`)
  }

  /** Write one resident-identity audit summary; a write failure only warns. */
  const auditResident = async (slug: string, received: string, did: string): Promise<void> => {
    try {
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '')
      await directory.writeSummary({ task: 'resident', slug: `${slug}-${stamp}`, received, did, delivery: 'n/a', outcome: 'ok' })
    } catch (error) {
      log.warn('writing resident audit summary failed', error)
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
      const cwd = await resolveStableCwd()
      const agents = getBotAgent()?.listProactiveAgents?.()
      const result = await reconcileProactiveSchedules({
        schedule,
        ensureSession: sessionId => ensureSession(sessionId, cwd),
        cwd,
        enabledTasks: config.enabledTasks,
        enabled: state.enabled,
        ...(agents === undefined ? {} : { agents }),
        logger: log,
      })
      state.heartbeatSessionId = result.heartbeatSessionId === '' ? undefined : result.heartbeatSessionId
      return result.failed.length === 0 && (result.mode === 'per-agent' || result.heartbeatSessionId !== '')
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
    const sections = skillSectionsOf(source)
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
      ...sections === undefined ? {} : { metadata: { sections } },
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
    group: 'proactive',
    disclosure: { default: 'hidden', unlockBy: ['skill:proactive-agent'] },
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
    async execute(args: { session_id: string; text: string }, exec: { agent?: { id: string; session?: { header?: { agentId?: string } } } }) {
      if (!agentProactiveEnabled(agentIdFromExec(exec))) throw new Error('proactive-agent is disabled for this agent; delivery refused')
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
  // Writes whose filesystem names embed the task segment; a missing task must
  // fail with guidance instead of the directory's raw segment rejection.
  const taskRequiredActions = new Set(['summary', 'proposal', 'report'])
  ctx.tools.register(defineTool({
    name: 'proactive_ledger',
    group: 'proactive',
    disclosure: { default: 'hidden', unlockBy: ['skill:proactive-agent'] },
    description: 'Read and write the proactive-agent/ filesystem ledger (zero new tables). Write actions (summary/proposal/report/inbox/archive/cursor_write) are refused while proactive.enabled is off; reads and user feedback stay available so existing proposals remain queryable. Dedupe before creating: action=active checks pending proposals by task/thread_ref.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['summary', 'proposal', 'feedback', 'report', 'inbox', 'archive', 'cursor_read', 'cursor_write', 'active', 'summaries'],
        description: 'Ledger operation.',
      },
      task: { type: 'string', description: 'Task id slug segment, e.g. task=patrol. Required for summary/proposal/report writes; optional filter for active; omit for the other read actions (summaries/cursor_read/feedback).' },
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
    async execute(args: Record<string, unknown>, exec?: unknown) {
      const action = String(args.action ?? '')
      const text = (key: string): string => typeof args[key] === 'string' ? args[key] as string : ''
      if (writeActions.has(action) && !agentProactiveEnabled(agentIdFromExec(exec))) {
        throw new Error('proactive-agent is disabled for this agent; ledger writes refused (reads stay available)')
      }
      if (taskRequiredActions.has(action) && text('task') === '') {
        throw new Error(`task is required for ledger action "${action}"; pass task=<task-id>, e.g. task=patrol`)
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
          // A summary written during the resident's open turn (also by its
          // subagents) satisfies the round obligation; no fallback is due.
          if (state.residentTurn !== undefined) state.residentTurn.summaryWritten = true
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
    /** Reconcile the current per-agent or resident schedule set after bot/task changes. */
    reconcile: async (): Promise<void> => {
      await directory.ensureLayout()
      await reconcileRetrying(0)
    },
    isEnabled: (): boolean => state.enabled,
    heartbeatSessionId: (): string | undefined => state.heartbeatSessionId,
    listScheduleIds: async (): Promise<string[]> => {
      const schedule = getSchedule()
      if (schedule === undefined) return []
      const items = (await schedule.list({ limit: 500 })).items.filter(item => isProactiveTitle(item.title))
      return items.map(item => item.id)
    },
  })

  // ---- code-enforced round summary: every heartbeat round leaves a record ----
  /**
   * Track the resident's open turn so every heartbeat round leaves a summary
   * even when the model exits early (NO_ACTION/SLEEP) without writing one.
   * Only schedule/webhook-driven rounds qualify; compaction and user visits
   * are not heartbeat rounds.
   */
  const trackResidentTurn = (event: SessionEventLike): void => {
    const data = event.data as Record<string, unknown> | undefined
    switch (event.type) {
      case 'turn/start': {
        if (typeof data?.turn === 'number') {
          state.residentTurn = { turn: data.turn, heartbeatInput: false, summaryWritten: false, tokens: 0, lastText: '' }
        }
        return
      }
      case 'user/message': {
        const tracker = state.residentTurn
        if (tracker === undefined) return
        const kind = (data?.source as { kind?: unknown } | undefined)?.kind
        if (kind === 'schedule' || kind === 'webhook') tracker.heartbeatInput = true
        return
      }
      case 'assistant/message': {
        const tracker = state.residentTurn
        if (tracker === undefined || data?.turn !== tracker.turn) return
        const usage = data?.usage as {
          inputTokens?: number; outputTokens?: number; totalTokens?: number
          cacheReadTokens?: number; cacheWriteTokens?: number
        } | undefined
        if (usage !== undefined) {
          tracker.tokens += usage.totalTokens
            ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0) + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
        }
        const message = data?.message as { content?: Array<{ type?: unknown; text?: unknown }> } | undefined
        const text = (message?.content ?? [])
          .filter(block => block.type === 'text' && typeof block.text === 'string')
          .map(block => block.text as string).join('\n')
        if (text !== '') tracker.lastText = text
        return
      }
      case 'turn/end': {
        const tracker = state.residentTurn
        if (tracker === undefined || data?.turn !== tracker.turn) return
        state.residentTurn = undefined
        const reason = (data?.reason as { kind?: unknown } | undefined)?.kind
        // `interrupted` is the crash-orphan closer, not a live round end.
        if (!tracker.heartbeatInput || tracker.summaryWritten || !state.enabled || state.stopping || reason === 'interrupted') return
        void writeFallbackSummary(tracker, reason)
        return
      }
    }
  }

  /** Write the round summary the model skipped; outcome follows its last output. */
  const writeFallbackSummary = async (tracker: ResidentTurn, reason: unknown): Promise<void> => {
    try {
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '')
      await directory.writeSummary({
        task: 'heartbeat',
        // The turn number keeps same-second rounds (batch wakeups) distinct.
        slug: `fallback-t${String(tracker.turn)}-${stamp}`,
        received: `常驻会话第 ${String(tracker.turn)} 轮收尾（${String(reason ?? 'unknown')}）：模型本轮未写 summary，代码兜底登记`,
        did: tracker.lastText === '' ? '（本轮无模型文本输出）' : `模型末条输出摘录：${tracker.lastText.slice(0, 500)}`,
        tokens: tracker.tokens,
        delivery: 'n/a',
        outcome: fallbackOutcome(reason, tracker.lastText),
      })
    } catch (error) {
      log.warn('writing fallback heartbeat summary failed', error)
    }
  }

  // ---- return-briefing trigger: first user message after a ≥6h silence ----
  const onSessionEvent = (session: SessionLike, event: SessionEventLike): void => {
    const sessionId = typeof session.id === 'string' ? session.id : undefined
    if (sessionId === undefined) return
    if (sessionId === state.heartbeatSessionId) {
      trackResidentTurn(event)
      return
    }
    if (event.type !== 'user/message') return
    const data = event.data as { source?: { kind?: unknown } } | undefined
    if (data?.source?.kind !== 'user') return
    const origin = session.header?.origin
    if (origin === 'subagent' || origin === 'side') return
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
