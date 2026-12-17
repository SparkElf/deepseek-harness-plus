/**
 * Per-agent personal-memory namespaces and cross-agent access grants.
 *
 * A session bound to an agent (`SessionHeader.agentId`) reads and writes the
 * memory tree `<personalScope>/agents/<agentId>/个人记忆图谱`; a session without
 * an agent id keeps the legacy `<personalScope>/个人记忆图谱` path. Each agent's
 * own tree is the default and only scope.
 *
 * Extra access is explicit and per agent: `<personalScope>/agents/<agentId>/
 * memory-access.json` holds `{ "memoryAccess": [{ "agentId": "...", "mode":
 * "read" | "shared" }] }` (a bare array is accepted too). `read` allows
 * `memory_search`/`memory_context` to read that agent's tree; `shared` also
 * allows `memory_record(targetAgentId=...)` to write it.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-agent-scope
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { KnowledgeToolError } from './knowledgeTools.ts'
import { PERSONAL_MEMORY_FOLDER } from './memoryStore.ts'

/** Directory layer that separates per-agent scopes under one user. */
export const MEMORY_AGENTS_DIR = 'agents'
/** Per-agent access-grant file beside the agent's memory tree. */
export const MEMORY_ACCESS_FILENAME = 'memory-access.json'
/** Built-in super assistant agent id; owns the legacy personal memory tree after migration. */
export const BUILTIN_SUPER_AGENT_ID = 'bot-super'

/** Access an agent grants another agent over its memory namespace. */
export type MemoryAccessMode = 'read' | 'shared'

/** One grant row in an agent's `memory-access.json`. */
export interface MemoryAccessGrant {
  agentId: string
  mode: MemoryAccessMode
}

/** One additional agent memory tree the caller may read or write. */
export interface MemoryAccessTarget {
  agentId: string
  mode: MemoryAccessMode
  memoryRoot: string
}

/**
 * Whether an id is a single safe path segment (agent ids, like user ids, may
 * not escape the scope directory).
 *
 * @param agentId - candidate agent id.
 * @returns true when the id is non-empty and contains no path separator or NUL.
 */
export function isSafeAgentId(agentId: string): boolean {
  return agentId !== '' && agentId !== '.' && agentId !== '..'
    && !agentId.includes('/') && !agentId.includes('\\') && !agentId.includes('\0')
}

/** Normalize an optional agent id; an unsafe non-empty id is rejected, not defaulted. */
function normalizedAgentId(agentId: string | undefined): string | undefined {
  if (agentId === undefined) return undefined
  const trimmed = agentId.trim()
  if (trimmed === '') return undefined
  if (!isSafeAgentId(trimmed)) {
    throw new KnowledgeToolError('forbidden', 'unsafe agent id')
  }
  return trimmed
}

/**
 * Scope root for one agent (`<personalScope>/agents/<agentId>`), or the user's
 * personal scope itself when no agent id is bound to the session.
 *
 * @param personalScopeRoot - `<actualRoot>/personal/<userId>`.
 * @param agentId - calling session's agent id, when present.
 * @returns the scope root that owns the memory tree and `.graphs/`.
 */
export function agentScopeRoot(personalScopeRoot: string, agentId?: string): string {
  const normalized = normalizedAgentId(agentId)
  return normalized === undefined
    ? personalScopeRoot
    : join(personalScopeRoot, MEMORY_AGENTS_DIR, normalized)
}

/**
 * Personal memory root for one agent: `<personalScope>/agents/<agentId>/个人记忆图谱`.
 * Without an agent id the legacy `<personalScope>/个人记忆图谱` path is returned.
 *
 * @param personalScopeRoot - `<actualRoot>/personal/<userId>`.
 * @param agentId - calling session's agent id, when present.
 * @returns the absolute personal memory root.
 */
export function personalMemoryRootFor(personalScopeRoot: string, agentId?: string): string {
  return join(agentScopeRoot(personalScopeRoot, agentId), PERSONAL_MEMORY_FOLDER)
}

/**
 * Absolute path of one agent's `memory-access.json`.
 *
 * @param personalScopeRoot - `<actualRoot>/personal/<userId>`.
 * @param agentId - agent whose grants file is addressed.
 * @returns the config file path beside the agent's memory tree.
 */
export function memoryAccessConfigPath(personalScopeRoot: string, agentId: string): string {
  const normalized = normalizedAgentId(agentId)
  if (normalized === undefined) {
    throw new KnowledgeToolError('forbidden', 'agent id is required to address a memory-access config')
  }
  return join(agentScopeRoot(personalScopeRoot, normalized), MEMORY_ACCESS_FILENAME)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Validate an already-parsed `memory-access.json` value. Duplicate agent rows
 * collapse to their strongest mode (`shared` wins over `read`), preserving the
 * first-seen order.
 *
 * @param value - parsed JSON value: `{ memoryAccess: [...] }` or a bare array.
 * @returns validated grants; an empty array means own-memory-only.
 */
export function parseMemoryAccessConfig(value: unknown): MemoryAccessGrant[] {
  const rows = Array.isArray(value)
    ? value
    : isPlainObject(value) && Array.isArray(value.memoryAccess)
      ? value.memoryAccess
      : undefined
  if (rows === undefined) {
    throw new KnowledgeToolError(
      'invalid',
      'memory-access config must be { "memoryAccess": [...] } (or a bare array of { agentId, mode })',
    )
  }
  const byAgent = new Map<string, MemoryAccessGrant>()
  for (let index = 0; index < rows.length; index += 1) {
    const raw = rows[index]
    if (!isPlainObject(raw)) {
      throw new KnowledgeToolError('invalid', `memoryAccess[${String(index)}] must be an object`)
    }
    const agentId = typeof raw.agentId === 'string' ? raw.agentId.trim() : ''
    if (agentId === '' || !isSafeAgentId(agentId)) {
      throw new KnowledgeToolError('invalid', `memoryAccess[${String(index)}].agentId is not a safe agent id`)
    }
    const mode = raw.mode
    if (mode !== 'read' && mode !== 'shared') {
      throw new KnowledgeToolError('invalid', `memoryAccess[${String(index)}].mode must be "read" or "shared"`)
    }
    const existing = byAgent.get(agentId)
    if (existing === undefined || (existing.mode === 'read' && mode === 'shared')) {
      byAgent.set(agentId, { agentId, mode })
    }
  }
  return [...byAgent.values()]
}

/**
 * Read and validate one agent's memory-access grants. A missing file is the
 * default (empty, own-memory-only); a malformed file fails loud.
 *
 * @param personalScopeRoot - `<actualRoot>/personal/<userId>`.
 * @param agentId - calling session's agent id; absent means no grants.
 * @returns validated grants.
 */
export async function readAgentMemoryAccess(
  personalScopeRoot: string,
  agentId?: string,
): Promise<MemoryAccessGrant[]> {
  const normalized = normalizedAgentId(agentId)
  if (normalized === undefined) return []
  const path = join(personalScopeRoot, MEMORY_AGENTS_DIR, normalized, MEMORY_ACCESS_FILENAME)
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return []
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new KnowledgeToolError('invalid', `memory-access config is not valid JSON: ${path}`)
  }
  return parseMemoryAccessConfig(parsed)
}

/**
 * Resolve grants into additional memory roots the caller may read, excluding
 * the caller's own agent id.
 *
 * @param personalScopeRoot - `<actualRoot>/personal/<userId>`.
 * @param ownAgentId - calling session's agent id.
 * @param grants - grants read from the caller's `memory-access.json`.
 * @returns extra targets in grant order.
 */
export function resolveMemoryAccessTargets(
  personalScopeRoot: string,
  ownAgentId: string | undefined,
  grants: readonly MemoryAccessGrant[],
): MemoryAccessTarget[] {
  const own = normalizedAgentId(ownAgentId)
  const targets: MemoryAccessTarget[] = []
  for (const grant of grants) {
    if (grant.agentId === own) continue
    targets.push({
      agentId: grant.agentId,
      mode: grant.mode,
      memoryRoot: personalMemoryRootFor(personalScopeRoot, grant.agentId),
    })
  }
  return targets
}

/**
 * Whether a calling agent may write into a target agent's memory namespace.
 * Writing to its own namespace (including the legacy no-agent scope) is always
 * allowed; another agent requires a `shared` grant.
 *
 * @param ownAgentId - calling session's agent id.
 * @param targetAgentId - target agent id; absent means own namespace.
 * @param grants - grants read from the caller's `memory-access.json`.
 * @returns true when the write is authorized.
 */
export function canWriteAgentMemory(
  ownAgentId: string | undefined,
  targetAgentId: string | undefined,
  grants: readonly MemoryAccessGrant[],
): boolean {
  const own = normalizedAgentId(ownAgentId)
  const target = normalizedAgentId(targetAgentId)
  if (target === undefined || target === own) return true
  return own !== undefined && grants.some(grant => grant.agentId === target && grant.mode === 'shared')
}

/**
 * Extract the calling session's agent id from a tool execution context:
 * `exec.agent.session.header.agentId`. Missing or blank means no agent binding
 * (legacy user-scoped path); the id is trimmed and validated by the path helper.
 *
 * @param exec - tool execution context supplied by the registry.
 * @returns the calling agent id, or undefined when the session has none.
 */
export function agentIdFromExecContext(exec: unknown): string | undefined {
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
