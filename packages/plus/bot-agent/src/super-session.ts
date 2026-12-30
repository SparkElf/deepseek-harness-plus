/**
 * The built-in super assistant's dedicated pinned session.
 *
 * One deployment carries exactly one such session, created on boot when absent
 * and greeted exactly once per session. An archived or deleted marker session
 * is rebuilt the same way: the dedicated session is archive-protected, so an
 * archived one is the leftover of a sanctioned reinitialization (or of a
 * deployment predating the protection), and boot self-heals it instead of
 * leaving the deployment without its assistant. The creation vehicle is a
 * schedule `new_once` task: the schedule service natively creates the session
 * bound to the bot through its `agentId` and agent preset, joins it to the workspace registered at the
 * creation cwd, names it after the task title, and delivers the greeting
 * prompt as a logged user message. The task is removed right after delivery —
 * the durable marker in the agents domain's global slot is the identity, so
 * no recurring task ever fires again. Pinning goes through the workspace
 * registry's global pin set, retried while the fresh session's persistence
 * catches up.
 *
 * The creation cwd is a stable deployment anchor, never the display order's
 * head: newly created workspaces prepend, and a group-chat room workspace at
 * the head would register the session where the workspace browser never shows
 * it. A marker session already registered under a room workspace is migrated
 * on setup: it is archived with its content preserved and rebuilt at the
 * stable anchor, because workspace membership follows the immutable creation
 * cwd and cannot be re-homed in place.
 *
 * The setup logic sits behind {@link SuperSessionHost} so the create/greet/pin
 * rules are testable without the schedule or workspace services; the wiring in
 * {@link ensureSuperSession} implements the seam against the live context.
 * @module @sparkelf/dsh-bot-agent/super-session
 */
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { BUILTIN_BOT_ID } from './builtin.ts'
import { agentsDomain, type Bot, type BotId, type SuperSessionMarker } from './storage.ts'

/** Delay before the first setup attempt: schedule/workspaceRegistry may not be committed at activation. */
export const SUPER_SETUP_DELAY_MS = 3_000

/** Interval between setup retries while the services or the creation are not ready. */
export const SUPER_SETUP_RETRY_MS = 2_000

/** Setup attempts before giving up with a warning. */
export const SUPER_SETUP_MAX_ATTEMPTS = 15

/** Pin attempts while the fresh session's persistence catches up with delivery. */
const SUPER_PIN_MAX_RETRIES = 8

/** Interval between pin attempts. */
const SUPER_PIN_RETRY_MS = 2_000

/**
 * The creation task's own timed occurrence. The task is deleted right after the
 * greeting delivery; a year keeps a leftover task (failed delete, crash) from
 * firing a second greeting before the next setup adopts and removes it.
 */
const SUPER_VEHICLE_AFTER_SECONDS = 365 * 24 * 60 * 60

/** Schedule's task-title cap; a longer bot name is truncated to stay creatable. */
const SUPER_TITLE_MAX_LENGTH = 120

/**
 * The task title schedule stores: trimmed and capped. Create and lookup derive
 * it identically so a renamed or long-named bot still matches its leftover task.
 * @param bot - the built-in record whose name titles the session.
 * @returns the normalized title.
 */
export function superSessionTitle(bot: Bot): string {
  return bot.name.trim().slice(0, SUPER_TITLE_MAX_LENGTH)
}

/**
 * The greeting instruction delivered as the session's first message. The agent
 * recalls the user's address and preferences through memory before greeting, so
 * the greeting is personalized without the host reading the memory store. The
 * greeting introduces the super assistant and its learning promise, then uses the
 * recalled address.
 * @param bot - the built-in record whose name titles the session.
 * @returns the model-facing prompt text.
 */
export function superSessionGreetingPrompt(bot: Bot): string {
  return [
    `你是「${bot.name}」，这是你与用户的专属会话。现在向用户发送一句开场问候。`,
    '第一步：用 memory_search 召回用户的称呼与偏好（查询词如「称呼 偏好 回复风格」）；自身画像（selfProfile）已有称呼设定时优先采用。',
    '问候要求：先自我介绍，说明「我是你的超级助手，会在与你的交互中不断学习、越来越懂你」；再带上召回到的称呼（记忆优先），没有相关记忆时用默认友好称呼；简短自然，一两句即可。',
    '只发送这一次开场问候；之后等待用户消息，不要主动重复发送问候。',
  ].join('\n')
}

/** One schedule task as this module reads it: identity, title, and delivery target. */
export interface SuperSessionTask {
  readonly id: string
  readonly title: string
  readonly target:
    | { readonly kind: 'session'; readonly sessionId: string }
    | { readonly kind: 'new_once'; readonly sessionId: string; readonly create?: { readonly agentId?: string } }
    | { readonly kind: 'new'; readonly create?: { readonly agentId?: string } }
}

/** The schedule management surface this module uses. */
export interface SuperSessionScheduleFace {
  list(request?: { limit?: number }): Promise<{ items: readonly SuperSessionTask[] }>
  create(request: {
    title: string
    prompt: string
    timing: { kind: 'after'; after_seconds: number }
    target: { kind: 'new_once'; create: { cwd: string; agentPreset: string; agentId: string } }
  }): Promise<SuperSessionTask>
  run(request: { id: string }): Promise<{ code?: string }>
  edit(request: { id: string; action: 'delete' }): Promise<unknown>
}

/** The workspace registry surface this module uses: default cwd, archive set, pin set, forced archive. */
export interface SuperSessionRegistryFace {
  list(): ReadonlyArray<{ readonly defaultEnvironmentId: string; readonly title: string; readonly sessionIds: readonly string[] }>
  /** The durable first-use default workspace, when the deployment initialized one. */
  readonly defaultWorkspace?: { readonly defaultEnvironmentId: string } | undefined
  /** The environment store that maps a Workspace's default environment to its main directory. */
  readonly environments: { mainDirectory(id: string): string }
  /** Resolve the workspace registered at an exact directory path, when the registry supports it. */
  resolveByPath?(path: string): Promise<{ readonly defaultEnvironmentId: string } | undefined>
  readonly archivedSessionIds: readonly string[]
  pinSession(sessionId: string): Promise<void>
  /** Archive one session, stopping its running work; only reinitialization and the room-workspace migration call this. */
  archiveSession(sessionId: string, options: { readonly stopActivity: true }): Promise<void>
}

/** The live facts one setup run needs. Structural on purpose. */
export interface SuperSessionHost {
  /** The built-in record; its id is the session's agentId and preset id, and its name the title. */
  bot: Bot
  schedule: SuperSessionScheduleFace
  registry: SuperSessionRegistryFace
  /** Whether the session is live or stored; a storage fault propagates to the setup retry. */
  sessionExists(sessionId: string): Promise<boolean>
  /** The agent id a Session header binds, when the Session is live or stored; absent otherwise. */
  sessionAgentId(sessionId: string): Promise<string | undefined>
  /** The durable marker in the agents domain's global slot. */
  marker: {
    read(): SuperSessionMarker
    write(value: SuperSessionMarker): Promise<void>
  }
  logger: { warn(message: string, error?: unknown): void }
  /** Test seam: deterministic pin-retry delay. Defaults to a real timer. */
  sleep?(ms: number): Promise<void>
}

/** Outcome of one setup run. */
export interface SuperSessionOutcome {
  sessionId: string
  /** True when this run created the session and delivered the greeting. */
  created: boolean
}

/**
 * Resolve the dedicated session, creating and greeting it only when absent.
 *
 * Existing marker + existing unarchived session → pin upkeep only, never a
 * second greeting. An archived marker session counts as absent and is rebuilt
 * with a fresh greeting.
 * Otherwise a leftover creation task (crash between create/run/marker/delete) is
 * adopted before creating another; a task targeting a dead marker id is skipped.
 * The marker is written before the task is removed, so a failed delete leaves an
 * adoptable task instead of an untracked session.
 * @param host - the live facts and services for this run.
 * @returns the session id and whether this run created it.
 */
export async function setupSuperSession(host: SuperSessionHost): Promise<SuperSessionOutcome> {
  const title = superSessionTitle(host.bot)
  const marker = host.marker.read()
  const archived = host.registry.archivedSessionIds.includes(marker.sessionId)
  const misHomed = marker.sessionId !== '' && !archived && roomOwns(host.registry, marker.sessionId)
  if (marker.sessionId !== '' && !archived && !misHomed && await host.sessionExists(marker.sessionId)) {
    const leftover = (await host.schedule.list({ limit: 200 })).items.find(item =>
      item.target.kind !== 'new' && item.target.sessionId === marker.sessionId)
    if (leftover !== undefined) await deleteTask(host, leftover.id)
    await ensurePinned(host, marker.sessionId)
    return { sessionId: marker.sessionId, created: false }
  }
  if (misHomed) {
    host.logger.warn(
      `bot-agent: super session ${marker.sessionId} is registered under a group-chat room workspace; `
      + 'archiving it with its content preserved and rebuilding it in the deployment workspace',
    )
    await host.registry.archiveSession(marker.sessionId, { stopActivity: true })
  }
  const items = (await host.schedule.list({ limit: 200 })).items
  // A task targeting the dead marker id is a leftover of the deleted session;
  // remove it so its timed occurrence never delivers into a missing session.
  const dead = marker.sessionId === '' ? undefined : items.find(item =>
    item.target.kind !== 'new' && item.target.sessionId === marker.sessionId)
  if (dead !== undefined) await deleteTask(host, dead.id)
  let found: SuperSessionTask | undefined
  for (const item of items) {
    if (item.target.kind === 'new' || item.target.sessionId === marker.sessionId) continue
    const boundAgentId = item.target.kind === 'new_once'
      ? item.target.create?.agentId
      : await host.sessionAgentId(item.target.sessionId)
    if (boundAgentId === host.bot.id) { found = item; break }
  }
  let task: SuperSessionTask
  if (found !== undefined) {
    task = found
  } else {
    const cwd = await selectSessionCreationCwd(host.registry)
    task = await host.schedule.create({
      title,
      prompt: superSessionGreetingPrompt(host.bot),
      timing: { kind: 'after', after_seconds: SUPER_VEHICLE_AFTER_SECONDS },
      target: { kind: 'new_once', create: { cwd, agentPreset: host.bot.id, agentId: host.bot.id } },
    })
  }
  if (task.target.kind === 'new') throw new Error('bot-agent: the super session task carries an unexpected new target')
  const sessionId = task.target.sessionId
  // A `session` target means the greeting was already delivered; only a reserved
  // `new_once` target still needs the one delivery that creates the session.
  const delivered = task.target.kind === 'session'
  if (!delivered) {
    const result = await host.schedule.run({ id: task.id })
    if (result.code !== undefined) throw new Error(`bot-agent: super session delivery not admitted: ${result.code}`)
  }
  const now = new Date().toISOString()
  await host.marker.write({
    sessionId,
    greetedAt: delivered ? marker.greetedAt || now : now,
    createdAt: now,
    updatedAt: now,
  })
  await deleteTask(host, task.id)
  await ensurePinned(host, sessionId)
  return { sessionId, created: !delivered }
}

/**
 * Group-chat room workspaces are auxiliary: the group-chat plugin creates one
 * per room under `<home>/group-chat/rooms/<id>` titled `群聊·<name>`, and the
 * workspace browser hides those groups entirely (ui-workspace `tree.ts`). A
 * session registered there never renders as a top-level sidebar row, so the
 * super session is neither created nor left in one. The predicate mirrors the
 * browser's room recognition.
 * @param path - workspace directory.
 * @param title - workspace display title.
 * @returns whether the workspace is a group-chat room.
 */
function isGroupRoomWorkspace(path: string | undefined, title: string): boolean {
  return (path?.includes('/group-chat/rooms/') ?? false) || title.startsWith('群聊·')
}

/**
 * Read one Workspace's main directory through its default environment.
 * @param registry - the live workspace registry face.
 * @param workspace - a Workspace entity, or undefined when no default exists.
 * @returns the main directory, or undefined when the environment is unavailable.
 */
function workspaceDirectory(
  registry: SuperSessionRegistryFace,
  workspace: { readonly defaultEnvironmentId: string } | undefined,
): string | undefined {
  if (workspace === undefined) return undefined
  try {
    return registry.environments.mainDirectory(workspace.defaultEnvironmentId)
  } catch {
    return undefined
  }
}

/**
 * Whether a group-chat room workspace accounts the session. Membership follows
 * the immutable creation cwd, so a room-owned session cannot be re-homed in
 * place; setup rebuilds it at the stable anchor instead.
 * @param registry - the live workspace registry face.
 * @param sessionId - the marked super session.
 * @returns whether a room workspace owns the session.
 */
function roomOwns(registry: SuperSessionRegistryFace, sessionId: string): boolean {
  return registry.list().some((workspace) => {
    const path = workspaceDirectory(registry, workspace)
    return path !== undefined && isGroupRoomWorkspace(path, workspace.title) && workspace.sessionIds.includes(sessionId)
  })
}

/**
 * Resolve the stable creation cwd: the durable first-use default workspace,
 * else the workspace registered at the deployment launch directory (the same
 * anchor a workspace-less new session uses), else the first non-room workspace
 * in registry order, else the launch directory itself.
 * @param registry - the live workspace registry face.
 * @returns the directory the creation task carries.
 */
export async function selectSessionCreationCwd(registry: SuperSessionRegistryFace): Promise<string> {
  const launchDirectory = process.cwd()
  const registeredLaunch = registry.resolveByPath === undefined
    ? undefined
    : await registry.resolveByPath(launchDirectory)
  const stable = workspaceDirectory(registry, registry.defaultWorkspace) ?? workspaceDirectory(registry, registeredLaunch)
  if (stable !== undefined) return stable
  for (const workspace of registry.list()) {
    const path = workspaceDirectory(registry, workspace)
    if (path !== undefined && !isGroupRoomWorkspace(path, workspace.title)) return path
  }
  return launchDirectory
}

/**
 * Reinitialize the dedicated session: archive the current one with its work
 * stopped, then run the setup that creates, greets, pins, and marks a fresh
 * session. A marker whose session no longer exists skips the archive — there
 * is nothing left to archive. The caller admits this one archive to the
 * protection guard; every other archive of the marked session is refused.
 * @param host - the live facts and services for this run.
 * @returns the fresh session id and whether this run created it.
 */
export async function reinitSuperSession(host: SuperSessionHost): Promise<SuperSessionOutcome> {
  const marker = host.marker.read()
  if (marker.sessionId !== '' && await host.sessionExists(marker.sessionId)) {
    await host.registry.archiveSession(marker.sessionId, { stopActivity: true })
  }
  return await setupSuperSession(host)
}

/**
 * Remove one creation task; the marker is already durable, so a failure only
 * logs and the next setup adopts and removes the leftover.
 * @param host - the live facts and services for this run.
 * @param id - the task to delete.
 */
async function deleteTask(host: SuperSessionHost, id: string): Promise<void> {
  try {
    await host.schedule.edit({ id, action: 'delete' })
  } catch (error) {
    host.logger.warn(`bot-agent: super session creation task ${id} was not removed`, error)
  }
}

/**
 * Pin the session into the registry-global pin set, retrying while the fresh
 * session's persistence catches up. An archived session is left alone: pinning
 * and archival are mutually exclusive; setup rebuilds an archived marker
 * session before pinning, so this skip only guards a mid-run archival.
 * @param host - the live facts and services for this run.
 * @param sessionId - the session to pin.
 */
async function ensurePinned(host: SuperSessionHost, sessionId: string): Promise<void> {
  if (host.registry.archivedSessionIds.includes(sessionId)) return
  const sleep = host.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) }))
  for (let attempt = 0; ; attempt += 1) {
    try {
      await host.registry.pinSession(sessionId)
      return
    } catch (error) {
      if (attempt >= SUPER_PIN_MAX_RETRIES) {
        host.logger.warn(`bot-agent: super session ${sessionId} was not pinned after retries`, error)
        return
      }
      host.logger.warn(`bot-agent: super session ${sessionId} pin attempt ${String(attempt + 1)} failed`, error)
      await sleep(SUPER_PIN_RETRY_MS)
    }
  }
}

/**
 * Build the live host for one setup or reinitialization run. Only the built-in
 * assistant is served; custom bots never create sessions here.
 * @param ctx - host context carrying the schedule, workspace, and persistence services.
 * @param domain - the open agents domain holding the bot records and the marker.
 * @returns the host, or undefined while schedule/workspaceRegistry are absent.
 */
export function superSessionHost(
  ctx: Context,
  domain: Domain<typeof agentsDomain>,
): SuperSessionHost | undefined {
  const schedule = ctx.get('schedule') as SuperSessionScheduleFace | undefined
  const registry = ctx.get('workspaceRegistry') as SuperSessionRegistryFace | undefined
  if (schedule === undefined || registry === undefined) return undefined
  const bot = domain.table('bots').get(brandString<BotId>(BUILTIN_BOT_ID))
  if (bot === undefined) throw new Error('bot-agent: the built-in assistant is not seeded')
  const persistence = ctx.get('sessionPersistence') as {
    stat(id: string): Promise<{ readonly header: { readonly agentId?: string } } | undefined>
  } | undefined
  return {
    bot,
    schedule,
    registry,
    sessionExists: async (sessionId) => {
      if (ctx.agents.get(brandString<SessionId>(sessionId)) !== undefined) return true
      if (persistence === undefined) return false
      return await persistence.stat(sessionId) !== undefined
    },
    sessionAgentId: async (sessionId) => {
      const live = ctx.agents.get(brandString<SessionId>(sessionId))
      if (live !== undefined) return live.session.header.agentId
      if (persistence === undefined) return undefined
      return (await persistence.stat(sessionId))?.header.agentId
    },
    marker: {
      read: () => domain.global.get(),
      write: value => domain.global.set(value),
    },
    logger: ctx.logger,
  }
}

/**
 * Build the host from the live context and run one setup.
 * @param ctx - host context carrying the schedule, workspace, and persistence services.
 * @param domain - the open agents domain holding the bot records and the marker.
 * @returns the setup outcome, or undefined while schedule/workspaceRegistry are absent.
 */
export async function ensureSuperSession(
  ctx: Context,
  domain: Domain<typeof agentsDomain>,
): Promise<SuperSessionOutcome | undefined> {
  const host = superSessionHost(ctx, domain)
  return host === undefined ? undefined : await setupSuperSession(host)
}
