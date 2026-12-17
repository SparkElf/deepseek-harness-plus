/**
 * One-time, non-destructive helper to move the legacy user-wide personal memory
 * tree into the built-in super agent's namespace.
 *
 * Legacy layout: `<actualRoot>/personal/<userId>/个人记忆图谱` plus
 * `<actualRoot>/personal/<userId>/.graphs/personal-memory`.
 * Agent layout: `<actualRoot>/personal/<userId>/agents/<agentId>/个人记忆图谱`
 * plus `<actualRoot>/personal/<userId>/agents/<agentId>/.graphs/personal-memory`.
 *
 * The helper defaults to a dry-run (`apply` omitted/false) and never overwrites
 * an existing target. With `apply: true` it copies every source directory to a
 * backup under `<actualRoot>/.memory/migration-backups/` before moving it, then
 * renames the source into the agent scope. It moves only these two directories;
 * after a real move, re-run the knowledge index sync so FTS rows pick up the new
 * paths. The knowledge-base boot path applies it once for the personal deployment
 * and it is idempotent (a second run reports `skip-missing` with no backup).
 *
 * @module @sparkelf/dsh-knowledge-base/memory-agent-migration
 */
import { randomUUID } from 'node:crypto'
import { cp, mkdir, rename, stat } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { KnowledgeToolError } from './knowledgeTools.ts'
import { isSafeAgentId } from './memoryAgentScope.ts'
import { PERSONAL_MEMORY_FOLDER } from './memoryStore.ts'
import { PERSONAL_MEMORY_GRAPH_ID } from './memoryGraphWriter.ts'

/** Input for {@link migrateLegacyPersonalMemoryToAgent}. */
export interface LegacyMemoryMigrationOptions {
  /** Knowledge actual root holding `personal/<userId>`. */
  actualRoot: string
  /** User id whose legacy tree is migrated. */
  userId: string
  /** Built-in super agent id that inherits the legacy tree. */
  agentId: string
  /** Perform the moves; false (the default) only reports the plan. */
  apply?: boolean
  /** Root directory for pre-move backups; defaults to `<actualRoot>/.memory/migration-backups`. */
  backupRoot?: string
}

/** One directory move in a migration plan. */
export interface MemoryMigrationMove {
  kind: 'memory-tree' | 'personal-graph'
  from: string
  to: string
  /** `planned` (dry-run), `moved`, `skip-missing` when no legacy directory exists, or `conflict`. */
  action: 'planned' | 'moved' | 'skip-missing' | 'conflict'
  /** Pre-move backup copy created when the move was applied. */
  backupPath?: string
}

/** Result of one migration plan/run. */
export interface LegacyMemoryMigrationResult {
  applied: boolean
  userId: string
  agentId: string
  legacyScopeRoot: string
  agentScopeRoot: string
  moves: MemoryMigrationMove[]
  /** Backup directory created by an applied move; absent for dry-run or no-op runs. */
  backupDir?: string
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch (error) {
    const code = (error as { code?: unknown }).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return false
    throw error
  }
}

/**
 * Plan or apply the legacy-to-agent memory migration for one user.
 *
 * @param options - actual root, user id, target super agent id and apply flag.
 * @returns the planned or applied moves; dry-run leaves the filesystem untouched.
 */
export async function migrateLegacyPersonalMemoryToAgent(
  options: LegacyMemoryMigrationOptions,
): Promise<LegacyMemoryMigrationResult> {
  const userId = options.userId.trim()
  if (userId === '' || !isSafeAgentId(userId)) {
    throw new KnowledgeToolError('forbidden', 'unsafe user id')
  }
  const agentId = options.agentId.trim()
  if (agentId === '' || !isSafeAgentId(agentId)) {
    throw new KnowledgeToolError('forbidden', 'unsafe agent id')
  }
  const legacyScopeRoot = join(options.actualRoot, 'personal', userId)
  const agentScopeRoot = join(legacyScopeRoot, 'agents', agentId)
  const pairs = [
    {
      kind: 'memory-tree' as const,
      from: join(legacyScopeRoot, PERSONAL_MEMORY_FOLDER),
      to: join(agentScopeRoot, PERSONAL_MEMORY_FOLDER),
    },
    {
      kind: 'personal-graph' as const,
      from: join(legacyScopeRoot, '.graphs', PERSONAL_MEMORY_GRAPH_ID),
      to: join(agentScopeRoot, '.graphs', PERSONAL_MEMORY_GRAPH_ID),
    },
  ]

  const apply = options.apply === true
  const moves: MemoryMigrationMove[] = []
  for (const pair of pairs) {
    const hasSource = await pathExists(pair.from)
    if (!hasSource) {
      moves.push({ ...pair, action: 'skip-missing' })
      continue
    }
    const hasTarget = await pathExists(pair.to)
    if (hasTarget) {
      moves.push({ ...pair, action: 'conflict' })
      continue
    }
    moves.push({ ...pair, action: 'planned' })
  }

  const conflicts = moves.filter(move => move.action === 'conflict')
  if (apply && conflicts.length > 0) {
    throw new KnowledgeToolError('invalid', `migration target already exists: ${conflicts[0]!.to}`)
  }
  if (!apply) {
    return { applied: false, userId, agentId, legacyScopeRoot, agentScopeRoot, moves }
  }

  const planned = moves.filter(move => move.action === 'planned')
  if (planned.length === 0) {
    return { applied: true, userId, agentId, legacyScopeRoot, agentScopeRoot, moves }
  }

  const backupDir = join(
    options.backupRoot ?? join(options.actualRoot, '.memory', 'migration-backups'),
    `legacy-${userId}-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`,
  )
  try {
    for (const move of planned) {
      const backupPath = join(backupDir, relative(legacyScopeRoot, move.from))
      await mkdir(dirname(backupPath), { recursive: true })
      await cp(move.from, backupPath, { recursive: true, preserveTimestamps: true })
      move.backupPath = backupPath
    }
  } catch (error) {
    // Nothing has moved yet: a failed backup aborts the migration.
    throw error
  }

  const moved: MemoryMigrationMove[] = []
  try {
    for (const move of planned) {
      await mkdir(dirname(move.to), { recursive: true })
      await rename(move.from, move.to)
      move.action = 'moved'
      moved.push(move)
    }
  } catch (error) {
    // Roll back any already moved source so a partial failure leaves the legacy
    // tree in place; the backup stays available for manual recovery.
    for (const move of moved.reverse()) {
      await rename(move.to, move.from).catch(() => undefined)
      move.action = 'planned'
    }
    throw error
  }

  return { applied: true, userId, agentId, legacyScopeRoot, agentScopeRoot, moves, backupDir }
}