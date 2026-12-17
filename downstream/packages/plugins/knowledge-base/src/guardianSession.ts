/**
 * The per-user memory guardian session: identity, lazy creation and message
 * delivery.
 *
 * A guardian is an ordinary DSH Agent in STANDARD mode. There is deliberately
 * no custom agent preset and no hidden queue:
 *
 * - the durable identity is `<memoryUsersRoot>/<userId>/guardian.json`, which
 *   stores the sessionId. The title 「记忆守护会话」 is display-only;
 * - the session is created lazily on the first message, then reused forever.
 *   One user has exactly one guardian, so memory state never forks across
 *   sessions;
 * - sending is just `agent.followup(UserMessage)`. DSH's own inbox is the
 *   queue: a busy guardian accepts the message and runs it after the current
 *   turn. This module does not build a second queue;
 * - a stale state file (session deleted, persistence lost, resume failure) is
 *   recovered by creating a fresh standard session and overwriting the state.
 *
 * All DSH types live behind {@link GuardianSessionHost}. The plugin package
 * does not depend on `@deepseek-ai/dsh-agent` / `dsh-llm`; the wiring layer
 * implements the seam with the real services (`ctx.agents`,
 * `ctx.agents`, `createUserMessage`, `agent.followup`). Keeping the seam
 * structural is what lets the identity/lazy-create/recreate rules be tested
 * without an Agent runtime.
 *
 * @module @sparkelf/dsh-knowledge-base/guardian-session
 */
import { randomUUID } from 'node:crypto'
import { readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { assertPathSegment, writeFileAtomic } from './memoryBindings.ts'
import { BUILTIN_SUPER_AGENT_ID } from './memoryAgentScope.ts'

/** Why a guardian message was produced. */
export type GuardianReason = 'idle' | 'compaction' | 'dream' | 'manual'

/** One message to deliver to the user's guardian session. */
export interface GuardianMessage {
  reason: GuardianReason
  /** The ordinary session that triggered this message (idle/compaction). */
  sessionId?: string
  /** The compaction transaction that triggered this message. */
  compactionId?: string
  /** Short free-form context; never a document body. */
  note?: string
}

/** Durable guardian identity. */
export interface GuardianSessionState {
  version: 1
  userId: string
  sessionId: string
  /** Display-only title; never used as the identity. */
  title: string
  createdAt: string
  updatedAt: string
  /**
   * Agent (bot) this guardian belongs to. Present on per-agent bindings stored
   * under `<usersRoot>/<userId>/agents/<agentId>/guardian.json`; absent on the
   * legacy user-level `guardian.json`.
   */
  agentId?: string
}

/** One per-agent guardian task resolved from the schedule service. */
export interface AgentGuardianTaskRef {
  /** Schedule task id that owns the guardian automation. */
  taskId: string
  /** Session id the task delivers to (reserved for `new_once`, fixed for `session`). */
  sessionId: string
  /** Agent id the task is explicitly bound to (`target.create.agentId` or Session header). */
  agentId: string
  /** Task title, used as the guardian session title. */
  title: string
  /** Creation working directory carried by a `new_once` task. */
  cwd?: string
  /** Creation preset carried by a `new_once` task. */
  agentPreset?: string
  /** True when the target is an existing `session`; false for a reserved `new_once`. */
  sessionExists: boolean
}

/** The live-agent facts this module needs. Structural on purpose. */
export interface GuardianAgentRef {
  readonly id: string
  /** `running` means a further followup is queued behind the current turn. */
  readonly status?: 'idle' | 'running'
}

/** Result of one text delivery. */
export interface GuardianDelivery {
  delivered?: boolean
  queued?: boolean
}

/** Inputs for a standard-mode session creation. */
export interface CreateGuardianAgentInput {
  sessionId: string
  /** Absolute working directory required by the DSH session boundary. */
  cwd: string
  title: string
  /**
   * Host preset composition the guardian joins so its tool registry mounts the
   * standard core tools (bash/read/…). Omitted only when the host publishes no
   * preset composition.
   */
  agentPreset?: string
  /** Agent (bot) bound to a per-agent guardian; omitted for the legacy user guardian. */
  agentId?: string
}

/** Host seam implemented by the plugin wiring against the real DSH services. */
export interface GuardianSessionHost {
  /** `<actualRoot>/.memory/users` or the configured `memoryUsersRoot`. */
  usersRoot: string
  /** Absolute session cwd; defaults to the host process cwd. */
  cwd?: string
  /**
   * Optional bound for session resolution and message delivery.
   *
   * Omitted keeps the previous unbounded behavior for embedders that already
   * impose their own timeout; the plugin passes {@link DEFAULT_GUARDIAN_TIMEOUT_MS}.
   */
  timeoutMs?: number
  /** `ctx.agents.get(sessionId)`. */
  getAgent(sessionId: string): GuardianAgentRef | undefined
  /** `ctx.agents.create({ sessionId, meta: { cwd, agentPreset } })` joining the host composition. */
  createAgent(input: CreateGuardianAgentInput): Promise<GuardianAgentRef>
  /** `ctx.agents.resume({ resumeSessionId })`; the Session's recorded preset composes the resume. */
  resumeAgent(input: { sessionId: string }): Promise<GuardianAgentRef>
  /**
   * The host's current preset composition (`ctx.get('agentPresets')?.composedPreset(ctx)`),
   * the same selection a spawned subagent inherits. The guardian joins it so its
   * tool registry mounts the standard core tools instead of only global plugin tools.
   */
  composedPreset?(): string | undefined
  /** Build a user message and call `agent.followup(...)`; report whether it queued. */
  deliverText(agent: GuardianAgentRef, text: string): Promise<GuardianDelivery> | GuardianDelivery
  /**
   * Optional title lookup used only when guardian.json is lost. The design says:
   * find a unique title match before creating another guardian.
   */
  findByTitle?(title: string): Promise<string | undefined>
  /** Test seam: deterministic session id. Defaults to `session-<uuid>`. */
  newSessionId?(): string
  /** Optional explicit rename; implementation may append `session/title`. */
  setTitle?(agent: GuardianAgentRef, title: string): Promise<void> | void
  /**
   * Resolve the guardian task/destination bound to one agent from the schedule
   * automation service. Omitting it limits per-agent routing to the durable
   * per-agent binding file and lazy creation.
   */
  resolveAgentGuardian?(agentId: string): Promise<AgentGuardianTaskRef | undefined> | AgentGuardianTaskRef | undefined
  /** Optional warning sink for routing fallbacks (legacy user guardian, super fallback). */
  warn?(message: string): void
}

/** A resolved (possibly just-created) guardian. */
export interface ResolvedGuardian {
  state: GuardianSessionState
  agent: GuardianAgentRef
  created: boolean
}

/** Outcome of {@link sendToGuardian}. */
export interface GuardianSendResult {
  /** The host accepted the message (`followup` returned without throwing). */
  delivered: boolean
  /** The agent was busy, so the message sits in the DSH inbox behind the turn. */
  queued: boolean
  /** Guardian session id the message went to. */
  sessionId: string
  /** True when this call lazily created or recreated the session. */
  created: boolean
}

/**
 * Default bound for guardian session resolution and message delivery.
 *
 * The guardian TURN itself is asynchronous (DSH's own inbox is the queue), so
 * this cannot bound model latency. What it does bound is the plugin's wait for
 * a standard-mode agent to be created/resumed or for `followup` to accept the
 * message; without it a hung agent loop can block a normal session's tool call
 * indefinitely.
 */
export const DEFAULT_GUARDIAN_TIMEOUT_MS = 30_000

/** A guardian operation exceeded its bounded wait. */
export class GuardianTimeoutError extends Error {
  override readonly name = 'GuardianTimeoutError'
  readonly code = 'unreachable'

  constructor(message: string) {
    super(message)
  }
}

/** Bound one promise without cancelling the underlying operation. */
function withGuardianTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number | undefined,
  label: string,
): Promise<T> {
  if (timeoutMs === undefined || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return operation
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new GuardianTimeoutError(`${label} timed out after ${String(timeoutMs)}ms`))
    }, timeoutMs)
    operation.then(
      value => { clearTimeout(timer); resolve(value) },
      error => { clearTimeout(timer); reject(error) },
    )
  })
}

/** Title is display-only but stable, so an operator can recognize the session. */
export const GUARDIAN_SESSION_TITLE = '记忆守护会话'

/** Skill the guardian must load before doing anything else. */
export const GUARDIAN_SKILL_NAME = 'memory'

/**
 * The preset first message. It intentionally stays product-level: read the
 * skill, check memory state, ensure the daily dream task exists.
 */
export function guardianSeedText(): string {
  return [
    '你是记忆守护会话：唯一负责个人记忆提取、合并、纠偏、遗忘和 SOP 维护的会话。',
    `第一步：阅读 ${GUARDIAN_SKILL_NAME} 技能，再按其中的指引读取 references/guardian.md，之后严格按该准则工作。`,
    '启动检查：确认个人记忆状态与待处理队列；确认每日 dream 任务存在，不存在则创建。',
    '之后只处理收到的 idle / compaction / dream 消息；串行处理，不为单条消息新建会话。',
  ].join('\n')
}

/** Render one trigger message for the guardian. */
export function renderGuardianMessage(message: GuardianMessage): string {
  const lines = [`[记忆守护] reason=${message.reason}`]
  if (message.sessionId !== undefined && message.sessionId !== '') lines.push(`sourceSession: ${message.sessionId}`)
  if (message.compactionId !== undefined && message.compactionId !== '') lines.push(`compactionId: ${message.compactionId}`)
  if (message.note !== undefined && message.note.trim() !== '') lines.push(`note: ${message.note.trim()}`)
  if (message.reason === 'dream' && dreamHasExplicitScope(message.note)) {
    lines.push(DREAM_EXPLICIT_SCOPE_DIRECTIVE)
  }
  lines.push(`请按 ${GUARDIAN_SKILL_NAME} 技能处理这条消息。`)
  return lines.join('\n')
}

/** 点名会话 id token（session-<uuid> / session-lme-* 等 haystack 前缀都算）。 */
const DREAM_NAMED_SESSION = /\bsession-[0-9a-z][0-9a-z_-]*/iu
/** 显式枚举工具名（note 里的 list_session / list_sessions / session_search 指令）。 */
const DREAM_ENUMERATION_TOOL = /list[_-]?sessions?|session[_-]?search/iu
/** 全量范围词：与枚举工具名同时出现才算显式全量枚举指令。 */
const DREAM_FULL_SCOPE = /全部|所有|全量|分页|枚举|逐个|全覆盖|每一|\ball\b|\bevery\b|\beach\b|paginat/iu

/**
 * dream note 是否含显式范围指令（评测发现 1 的覆盖修）。
 *
 * 两种形态：① 点名 session ids（一个即算）；② 枚举工具名 + 全量范围词
 * （如「list_session 分页枚举全部会话」）。命中时守护必须绕过「今天真正
 * 活跃」启发式按指令范围全量处理；无指令的默认 dream 不受影响。
 */
export function dreamHasExplicitScope(note: string | undefined): boolean {
  if (note === undefined || note.trim() === '') return false
  if (DREAM_NAMED_SESSION.test(note)) return true
  return DREAM_ENUMERATION_TOOL.test(note) && DREAM_FULL_SCOPE.test(note)
}

/** 显式范围指令命中时随 dream 投递下发的范围判定（优先于技能里的活跃启发式）。 */
export const DREAM_EXPLICIT_SCOPE_DIRECTIVE = [
  '范围指令（显式枚举）：本条 dream 的 note 含显式全量枚举/点名会话指令，绕过「今天真正活跃」启发式，按指令范围处理。',
  '按指令范围全量处理：list_session 分页枚举全部会话（翻完所有页，不止最近一页），或逐个读完点名会话；',
  '历史日期/看似不活跃的会话不得跳过；收尾以指令范围全覆盖为准，并在审计报告已处理数/应处理总数。',
].join('\n')

/**
 * Durable guardian state under `<memoryUsersRoot>/<userId>/guardian.json`.
 *
 * Reads tolerate a corrupt file as "state lost": the resolver then uses the
 * title fallback or creates a fresh session instead of failing every message.
 * Writes are atomic (tmp + rename) and private.
 */
export class GuardianSessionStore {
  private readonly usersRoot: string
  /** Positive identity cache for trigger filtering; never used as the source of truth. */
  private readonly knownSessions = new Set<string>()
  /** File each cached guardian session was read from or written to, for cache invalidation on replacement. */
  private readonly sessionFiles = new Map<string, string>()

  constructor(usersRoot: string) {
    if (typeof usersRoot !== 'string' || usersRoot.trim() === '') {
      throw new Error('guardian-session: usersRoot must be a non-empty path')
    }
    this.usersRoot = usersRoot
  }

  /** Absolute path of one user's guardian state file. */
  filePath(userId: string): string {
    assertPathSegment(userId, 'userId')
    return join(this.usersRoot, userId, 'guardian.json')
  }

  /** Absolute path of one agent's guardian binding file. */
  agentFilePath(userId: string, agentId: string): string {
    assertPathSegment(userId, 'userId')
    assertPathSegment(agentId, 'agentId')
    return join(this.usersRoot, userId, 'agents', agentId, 'guardian.json')
  }

  private async readStateFile(
    filePath: string,
    userId: string,
    agentId?: string,
  ): Promise<GuardianSessionState | undefined> {
    let source: string
    try {
      source = await readFile(filePath, 'utf8')
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return undefined
      throw error
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(source)
    } catch {
      return undefined
    }
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const record = parsed as Record<string, unknown>
    if (typeof record.sessionId !== 'string' || record.sessionId.trim() === '') return undefined
    if (record.userId !== undefined && record.userId !== userId) return undefined
    if (agentId !== undefined && record.agentId !== undefined && record.agentId !== agentId) return undefined
    const state: GuardianSessionState = {
      version: 1,
      userId,
      sessionId: record.sessionId,
      title: typeof record.title === 'string' && record.title.trim() !== '' ? record.title : GUARDIAN_SESSION_TITLE,
      createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
      ...(agentId === undefined ? {} : { agentId }),
    }
    this.knownSessions.add(state.sessionId)
    this.sessionFiles.set(state.sessionId, filePath)
    return state
  }

  /** Read the state file; missing or malformed state is `undefined`. */
  async read(userId: string): Promise<GuardianSessionState | undefined> {
    return await this.readStateFile(this.filePath(userId), userId)
  }

  /** Read one agent's guardian binding; missing or malformed state is `undefined`. */
  async readAgent(userId: string, agentId: string): Promise<GuardianSessionState | undefined> {
    return await this.readStateFile(this.agentFilePath(userId, agentId), userId, agentId)
  }

  /** Create or replace the binding file atomically (agent-scoped when `state.agentId` is set). */
  async write(state: GuardianSessionState): Promise<void> {
    assertPathSegment(state.userId, 'userId')
    if (typeof state.sessionId !== 'string' || state.sessionId.trim() === '') {
      throw new Error('guardian-session: sessionId must be a non-empty string')
    }
    const filePath = state.agentId === undefined
      ? this.filePath(state.userId)
      : this.agentFilePath(state.userId, state.agentId)
    for (const [knownId, knownPath] of this.sessionFiles) {
      if (knownPath === filePath && knownId !== state.sessionId) {
        this.knownSessions.delete(knownId)
        this.sessionFiles.delete(knownId)
      }
    }
    const body = `${JSON.stringify({
      version: 1,
      userId: state.userId,
      ...(state.agentId === undefined ? {} : { agentId: state.agentId }),
      sessionId: state.sessionId,
      title: state.title || GUARDIAN_SESSION_TITLE,
      createdAt: state.createdAt,
      updatedAt: state.updatedAt,
    }, null, 2)}\n`
    await writeFileAtomic(filePath, body, { mode: 0o600 })
    this.knownSessions.add(state.sessionId)
    this.sessionFiles.set(state.sessionId, filePath)
  }

  /** Remove one user's guardian identity. Idempotent. */
  async remove(userId: string): Promise<void> {
    const state = await this.read(userId).catch(() => undefined)
    if (state !== undefined) {
      this.knownSessions.delete(state.sessionId)
      this.sessionFiles.delete(state.sessionId)
    }
    await rm(this.filePath(userId), { force: true })
  }

  /** Remove one agent's guardian binding. Idempotent. */
  async removeAgent(userId: string, agentId: string): Promise<void> {
    const state = await this.readAgent(userId, agentId).catch(() => undefined)
    if (state !== undefined) {
      this.knownSessions.delete(state.sessionId)
      this.sessionFiles.delete(state.sessionId)
    }
    await rm(this.agentFilePath(userId, agentId), { force: true })
  }

  /**
   * Whether a session id belongs to any user's guardian. Negative answers are
   * not cached because a session can become a guardian later; positive answers
   * are, so the common turn-event path stays cheap.
   */
  async isGuardianSession(sessionId: string): Promise<boolean> {
    if (sessionId === '' || this.knownSessions.has(sessionId)) return this.knownSessions.has(sessionId)
    let entries: Array<{ isDirectory(): boolean; name: string }>
    try {
      entries = await readdir(this.usersRoot, { withFileTypes: true })
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return false
      throw error
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const state = await this.read(entry.name).catch(() => undefined)
      if (state?.sessionId === sessionId) return true
      let agents: Array<{ isDirectory(): boolean; name: string }>
      try {
        agents = await readdir(join(this.usersRoot, entry.name, 'agents'), { withFileTypes: true })
      } catch (error) {
        if (isErrno(error, 'ENOENT')) continue
        throw error
      }
      for (const agent of agents) {
        if (!agent.isDirectory() || agent.name.startsWith('.')) continue
        const agentState = await this.readAgent(entry.name, agent.name).catch(() => undefined)
        if (agentState?.sessionId === sessionId) return true
      }
    }
    return false
  }

  /**
   * Every user's durable guardian session id, for the system-patrol seam.
   * A missing users root yields no guardians; an unreadable state file is skipped.
   * @returns the guardian session ids in directory order.
   */
  async listSessionIds(): Promise<string[]> {
    let entries: Array<{ isDirectory(): boolean; name: string }>
    try {
      entries = await readdir(this.usersRoot, { withFileTypes: true })
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return []
      throw error
    }
    const ids: string[] = []
    const seen = new Set<string>()
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const state = await this.read(entry.name).catch(() => undefined)
      if (state !== undefined && !seen.has(state.sessionId)) {
        seen.add(state.sessionId)
        ids.push(state.sessionId)
      }
      let agents: Array<{ isDirectory(): boolean; name: string }>
      try {
        agents = await readdir(join(this.usersRoot, entry.name, 'agents'), { withFileTypes: true })
      } catch (error) {
        if (isErrno(error, 'ENOENT')) continue
        throw error
      }
      for (const agent of agents) {
        if (!agent.isDirectory() || agent.name.startsWith('.')) continue
        const agentState = await this.readAgent(entry.name, agent.name).catch(() => undefined)
        if (agentState !== undefined && !seen.has(agentState.sessionId)) {
          seen.add(agentState.sessionId)
          ids.push(agentState.sessionId)
        }
      }
    }
    return ids
  }
}

/**
 * Resolve the user's guardian, creating it lazily when needed.
 *
 * Existing live agent → reuse. Persisted agent → resume. Resume failure or a
 * missing state file → create one standard-mode session, write the identity
 * first (so a failed seed cannot orphan it), then deliver the seed message.
 */
export async function resolveOrCreateGuardian(
  host: GuardianSessionHost,
  userId: string,
): Promise<ResolvedGuardian> {
  // Idle and compaction can fire in the same tick. Single-flight the first
  // resolution per user so two messages cannot create two guardian sessions.
  const key = `${host.usersRoot}\u0000${userId}`
  const existing = pendingResolutions.get(key)
  if (existing !== undefined) return existing
  const pending = resolveOrCreateGuardianUncached(host, userId)
  pendingResolutions.set(key, pending)
  return pending.finally(() => {
    if (pendingResolutions.get(key) === pending) pendingResolutions.delete(key)
  })
}

/** Keyed by `<usersRoot>\u0000<userId>`; entries exist only while resolving. */
const pendingResolutions = new Map<string, Promise<ResolvedGuardian>>()

async function resolveOrCreateGuardianUncached(
  host: GuardianSessionHost,
  userId: string,
): Promise<ResolvedGuardian> {
  const store = new GuardianSessionStore(host.usersRoot)
  const cwd = host.cwd ?? process.cwd()
  const timestamp = (): string => new Date().toISOString()
  // Join the host composition on every create/resume so the guardian keeps the
  // standard core tools across restarts; a no-preset agent mounts only global tools.
  const agentPreset = host.composedPreset?.()

  const state = await store.read(userId)
  if (state !== undefined) {
    const live = host.getAgent(state.sessionId)
    if (live !== undefined) return { state, agent: live, created: false }
    try {
      const resumed = await host.resumeAgent({ sessionId: state.sessionId })
      return { state, agent: resumed, created: false }
    } catch {
      // The session was deleted or its persistence is gone. Fall through and
      // create a replacement; the old id is abandoned, not reused.
    }
  } else if (host.findByTitle !== undefined) {
    // State lost: adopt a unique title match before creating another guardian.
    const found = await host.findByTitle(GUARDIAN_SESSION_TITLE).catch(() => undefined)
    if (found !== undefined && found !== '') {
      const live = host.getAgent(found)
      let agent: GuardianAgentRef | undefined = live
      if (agent === undefined) {
        agent = await host.resumeAgent({ sessionId: found }).catch(() => undefined)
      }
      if (agent !== undefined) {
        const adopted: GuardianSessionState = {
          version: 1,
          userId,
          sessionId: found,
          title: GUARDIAN_SESSION_TITLE,
          createdAt: timestamp(),
          updatedAt: timestamp(),
        }
        await store.write(adopted)
        return { state: adopted, agent, created: false }
      }
    }
  }

  const sessionId = host.newSessionId?.() ?? `session-${randomUUID()}`
  const agent = await host.createAgent({ sessionId, cwd, title: GUARDIAN_SESSION_TITLE, ...(agentPreset === undefined ? {} : { agentPreset }) })
  const created: GuardianSessionState = {
    version: 1,
    userId,
    sessionId,
    title: GUARDIAN_SESSION_TITLE,
    createdAt: timestamp(),
    updatedAt: timestamp(),
  }
  // Identity before the seed: if delivery fails, the next call resumes this
  // session instead of creating a second guardian.
  await store.write(created)
  try {
    await host.setTitle?.(agent, GUARDIAN_SESSION_TITLE)
  } catch {
    // Title is display-only; a rename failure must not lose the identity.
  }
  await host.deliverText(agent, guardianSeedText())
  return { state: created, agent, created: true }
}

/**
 * Resolve the guardian bound to one agent, reusing the per-agent schedule task's
 * session identity (when a task is resolved) and the durable per-agent binding
 * file. A missing guardian is created lazily with the session header `agentId`
 * set, so its memory tools scope to that agent's namespace.
 *
 * @param host - guardian session seam, including the optional per-agent task resolver.
 * @param userId - owner of the personal memory namespace.
 * @param agentId - source session's `header.agentId`.
 * @returns the resolved guardian and whether this call created its session.
 */
export async function resolveOrCreateAgentGuardian(
  host: GuardianSessionHost,
  userId: string,
  agentId: string,
): Promise<ResolvedGuardian> {
  const normalizedAgentId = agentId.trim()
  if (normalizedAgentId === '') throw new Error('guardian-session: agentId must be a non-empty string')
  const key = `${host.usersRoot}\u0000${userId}\u0000agent\u0000${normalizedAgentId}`
  const existing = pendingAgentResolutions.get(key)
  if (existing !== undefined) return existing
  const pending = resolveOrCreateAgentGuardianUncached(host, userId, normalizedAgentId)
  pendingAgentResolutions.set(key, pending)
  return pending.finally(() => {
    if (pendingAgentResolutions.get(key) === pending) pendingAgentResolutions.delete(key)
  })
}

/** Keyed by `<usersRoot>\u0000<userId>\u0000agent\u0000<agentId>`; entries exist only while resolving. */
const pendingAgentResolutions = new Map<string, Promise<ResolvedGuardian>>()

async function resolveOrCreateAgentGuardianUncached(
  host: GuardianSessionHost,
  userId: string,
  agentId: string,
): Promise<ResolvedGuardian> {
  const store = new GuardianSessionStore(host.usersRoot)
  const cwd = host.cwd ?? process.cwd()
  const timestamp = (): string => new Date().toISOString()
  const agentPreset = host.composedPreset?.()

  const resolveCandidate = async (candidateAgentId: string): Promise<{
    task?: AgentGuardianTaskRef
    state?: GuardianSessionState
  }> => {
    let task: AgentGuardianTaskRef | undefined
    if (host.resolveAgentGuardian !== undefined) {
      try {
        task = await host.resolveAgentGuardian(candidateAgentId)
      } catch (error) {
        host.warn?.(`memory guardian task lookup failed for agent ${candidateAgentId}: ${messageOf(error)}`)
      }
    }
    let state: GuardianSessionState | undefined
    try {
      state = await store.readAgent(userId, candidateAgentId)
    } catch (error) {
      host.warn?.(`memory guardian binding read failed for agent ${candidateAgentId}: ${messageOf(error)}`)
    }
    if (task !== undefined) {
      const title = task.title.trim() === '' ? GUARDIAN_SESSION_TITLE : task.title
      if (state === undefined || state.sessionId !== task.sessionId || state.title !== title) {
        const now = timestamp()
        state = {
          version: 1,
          userId,
          agentId: candidateAgentId,
          sessionId: task.sessionId,
          title,
          createdAt: state?.createdAt === undefined || state.createdAt === '' ? now : state.createdAt,
          updatedAt: now,
        }
        await store.write(state)
      }
    }
    return {
      ...(task === undefined ? {} : { task }),
      ...(state === undefined ? {} : { state }),
    }
  }

  let candidate = await resolveCandidate(agentId)
  if (candidate.task === undefined && candidate.state === undefined && agentId !== BUILTIN_SUPER_AGENT_ID) {
    // Agents without their own guardian automation (for example the hidden
    // proactive resident, which intentionally has no memory namespace task)
    // dispatch to the built-in super assistant's guardian when it exists.
    const superCandidate = await resolveCandidate(BUILTIN_SUPER_AGENT_ID)
    if (superCandidate.task !== undefined || superCandidate.state !== undefined) {
      host.warn?.(`no memory guardian is bound to agent ${agentId}; routing to the ${BUILTIN_SUPER_AGENT_ID} guardian`)
      candidate = superCandidate
    }
  }

  if (candidate.state === undefined) {
    const sessionId = host.newSessionId?.() ?? `session-${randomUUID()}`
    const title = GUARDIAN_SESSION_TITLE
    const resolvedAgentPreset = candidate.task?.agentPreset ?? agentPreset
    const agent = await host.createAgent({
      sessionId,
      cwd: candidate.task?.cwd ?? cwd,
      title,
      ...(resolvedAgentPreset === undefined ? {} : { agentPreset: resolvedAgentPreset }),
      agentId,
    })
    const created: GuardianSessionState = {
      version: 1,
      userId,
      agentId,
      sessionId,
      title,
      createdAt: timestamp(),
      updatedAt: timestamp(),
    }
    await store.write(created)
    try {
      await host.setTitle?.(agent, title)
    } catch {
      // Title is display-only; a rename failure must not lose the identity.
    }
    await host.deliverText(agent, guardianSeedText())
    return { state: created, agent, created: true }
  }

  const state = candidate.state
  const live = host.getAgent(state.sessionId)
  if (live !== undefined) return { state, agent: live, created: false }
  try {
    const resumed = await host.resumeAgent({ sessionId: state.sessionId })
    return { state, agent: resumed, created: false }
  } catch {
    // A reserved `new_once` session may not exist yet, or the persisted one was
    // deleted. Recreate the same session id so the schedule task target and the
    // per-agent binding stay aligned.
    const resolvedAgentPreset = candidate.task?.agentPreset ?? agentPreset
    const agent = await host.createAgent({
      sessionId: state.sessionId,
      cwd: candidate.task?.cwd ?? cwd,
      title: state.title,
      ...(resolvedAgentPreset === undefined ? {} : { agentPreset: resolvedAgentPreset }),
      agentId: state.agentId ?? agentId,
    })
    await store.write({ ...state, updatedAt: timestamp() })
    try {
      await host.setTitle?.(agent, state.title)
    } catch {
      // Title is display-only; a rename failure must not lose the identity.
    }
    await host.deliverText(agent, guardianSeedText())
    return { state, agent, created: true }
  }
}

/**
 * Deliver one trigger message to the guardian of the source session's agent
 * (or to the legacy user guardian when the source session has no agent id),
 * reusing the resolved session. This is the ONLY send path used by the tool
 * and the triggers.
 *
 * @param host - guardian session seam.
 * @param userId - owner of the personal memory namespace.
 * @param message - trigger message to deliver.
 * @param agentId - source session's `header.agentId`; omitted keeps the legacy user guardian.
 * @returns delivery result for the resolved guardian session.
 */
export async function sendToGuardian(
  host: GuardianSessionHost,
  userId: string,
  message: GuardianMessage,
  agentId?: string,
): Promise<GuardianSendResult> {
  const normalizedAgentId = typeof agentId === 'string' && agentId.trim() !== '' ? agentId.trim() : undefined
  // A hung agent loop must not hold a normal session's tool call open forever.
  // The timeout releases the caller; the underlying resolution is left to
  // finish (or be reused by the single-flight map) rather than killed.
  let resolved: ResolvedGuardian
  if (normalizedAgentId === undefined) {
    host.warn?.('memory guardian message has no source agentId; falling back to the legacy user guardian')
    resolved = await withGuardianTimeout(
      resolveOrCreateGuardian(host, userId),
      host.timeoutMs,
      'guardian session resolution',
    )
  } else {
    resolved = await withGuardianTimeout(
      resolveOrCreateAgentGuardian(host, userId, normalizedAgentId),
      host.timeoutMs,
      'guardian session resolution',
    )
  }
  const delivery = await withGuardianTimeout(
    Promise.resolve(host.deliverText(resolved.agent, renderGuardianMessage(message))),
    host.timeoutMs,
    'guardian message delivery',
  )
  const store = new GuardianSessionStore(host.usersRoot)
  await store.write({ ...resolved.state, updatedAt: new Date().toISOString() })
  return {
    delivered: delivery.delivered !== false,
    queued: delivery.queued === true,
    sessionId: resolved.state.sessionId,
    created: resolved.created,
  }
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === code
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
