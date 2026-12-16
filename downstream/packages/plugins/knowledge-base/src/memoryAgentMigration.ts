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
 * an existing target. It moves only these two directories; after a real move,
 * re-run the knowledge index sync so FTS rows pick up the new paths. It is not
 * invoked automatically and never runs against real deployment data by itself.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-agent-migration
 */
import { mkdir, rename, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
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
}

/** One directory move in a migration plan. */
export interface MemoryMigrationMove {
  kind: 'memory-tree' | 'personal-graph'
  from: string
  to: string
  /** `planned` (dry-run), `moved`, `skip-missing` when no legacy directory exists, or `conflict`. */
  action: 'planned' | 'moved' | 'skip-missing' | 'conflict'
}

/** Result of one migration plan/run. */
export interface LegacyMemoryMigrationResult {
  applied: boolean
  userId: string
  agentId: string
  legacyScopeRoot: string
  agentScopeRoot: string
  moves: MemoryMigrationMove[]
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
      if (apply) {
        throw new KnowledgeToolError('invalid', `migration target already exists: ${pair.to}`)
      }
      moves.push({ ...pair, action: 'conflict' })
      continue
    }
    if (!apply) {
      moves.push({ ...pair, action: 'planned' })
      continue
    }
    await mkdir(dirname(pair.to), { recursive: true })
    await rename(pair.from, pair.to)
    moves.push({ ...pair, action: 'moved' })
  }

  return {
    applied: apply,
    userId,
    agentId,
    legacyScopeRoot,
    agentScopeRoot,
    moves,
  }
}