/**
 * Token-economic visibility declarations for the model-facing knowledge-base tools.
 *
 * The base-layer tools coordinator (plus disclosure patch, design B') reads
 * `group` and `disclosure` off every registered definition and installs a
 * per-session visibility mask: a `default: 'hidden'` group starts denied and
 * unlocks when the session loads a skill named in `unlockBy`, or reads a
 * reference that the skill's `sections` frontmatter binds to the group.
 * This module only DECLARES the mapping. Registration ownership, the mask
 * itself, the guardian exemption and every execute-time permission gate stay
 * where they are; a coordinator fault falls back to visible, never to a mask.
 *
 * Two disclosure layers answer two different questions:
 * - `toolDisclosure.ts` decides whether a caller may EVER use a tool
 *   (permission context, fail-closed registration).
 * - this module decides whether a tool needs a schema slot in THIS session
 *   right now (token economy, conservative fallback = visible).
 *
 * @module @sparkelf/dsh-knowledge-base/toolVisibility
 */

import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

/** Visibility groups declared to the base-layer disclosure coordinator. */
export const VISIBILITY_GROUPS = ['kb-core', 'kb-files', 'kb-admin', 'kg', 'mem-core', 'mem-write', 'workflow'] as const

/** One visibility group name. */
export type ToolVisibilityGroup = (typeof VISIBILITY_GROUPS)[number]

/** A group's default visibility and the skills that unlock it. */
export interface ToolDisclosureRule {
  /** Whether the group's schemas are assembled before any unlock. */
  readonly default: 'visible' | 'hidden'
  /** Skill ids (`skill:<name>`) whose loading unlocks the group. */
  readonly unlockBy?: readonly string[]
}

/** The registration-side declaration fields the base layer consumes. */
export interface ToolVisibilityDeclaration {
  /** Which visibility group the tool belongs to. */
  readonly group: ToolVisibilityGroup
  /** The group's default visibility and unlock skills. */
  readonly disclosure: ToolDisclosureRule
}

/** A tool definition carrying its visibility declaration. */
export type DisclosableToolDefinition = ToolDefinition & ToolVisibilityDeclaration

const KB_SKILL = 'skill:knowledge-base'
const MEMORY_SKILL = 'skill:memory'

const VISIBLE: ToolDisclosureRule = Object.freeze({ default: 'visible' })
const KB_HIDDEN: ToolDisclosureRule = Object.freeze({ default: 'hidden', unlockBy: Object.freeze([KB_SKILL]) })
const MEMORY_HIDDEN: ToolDisclosureRule = Object.freeze({ default: 'hidden', unlockBy: Object.freeze([MEMORY_SKILL]) })
// Workflow plaza tools stay hidden until the workflow-plaza reference is read:
// the knowledge-base skill's `sections` binds the group to that reference.
const WORKFLOW_HIDDEN: ToolDisclosureRule = KB_HIDDEN

/**
 * Visibility declaration for every model-facing tool this package registers.
 *
 * Group semantics (design B' §5.2 + R2):
 * - `kb-core` / `mem-core` are the retrieval entry points: always visible.
 * - `kb-files` is the document write surface; the knowledge-base skill binds
 *   it to the file references (organize/summarize) in its `sections`, so it
 *   unlocks when the model reads one of them.
 * - `kb-admin` is the upkeep/review/plaza surface; it is a whole-skill group
 *   (in `unlockBy`, absent from `sections`), unlocked by loading the skill.
 * - `kg` is the graph surface, bound to references/graph.md.
 * - `mem-write` is the guardian write surface, bound to the memory skill's
 *   guardian/reorg references. Guardian sessions skip the mask entirely at
 *   the coordinator, so their full surface is unaffected by these defaults.
 * - `workflow` is the Workflow Plaza publish/review surface, unlocked when the
 *   model reads references/workflow-plaza.md through the `skill` loader's ref
 *   parameter (the knowledge-base skill's `sections` binds this group to that
 *   reference).
 *
 * The map is the single list of what is declared; {@link declareToolVisibility}
 * rejects a definition without a declaration and a declaration without a
 * definition at assembly time, so a new tool cannot ship undeclared.
 */
export const TOOL_VISIBILITY: Readonly<Record<string, ToolVisibilityDeclaration>> = Object.freeze({
  // Retrieval entry points: visible in every session.
  kb_search: { group: 'kb-core', disclosure: VISIBLE },
  kb_chunk_get: { group: 'kb-core', disclosure: VISIBLE },
  kb_outline: { group: 'kb-core', disclosure: VISIBLE },
  // Memory recall entry points: visible in every session.
  memory_search: { group: 'mem-core', disclosure: VISIBLE },
  memory_context: { group: 'mem-core', disclosure: VISIBLE },

  // Document write surface (file refs unlock it).
  kb_file_write: { group: 'kb-files', disclosure: KB_HIDDEN },
  kb_file_move: { group: 'kb-files', disclosure: KB_HIDDEN },
  kb_file_delete: { group: 'kb-files', disclosure: KB_HIDDEN },
  kb_file_mkdir: { group: 'kb-files', disclosure: KB_HIDDEN },
  kb_file_extract: { group: 'kb-files', disclosure: KB_HIDDEN },
  kb_outline_save: { group: 'kb-files', disclosure: KB_HIDDEN },
  kb_outline_rewrite: { group: 'kb-files', disclosure: KB_HIDDEN },

  // Upkeep and review (whole-skill group).
  kb_config_get: { group: 'kb-admin', disclosure: KB_HIDDEN },
  kb_config_update: { group: 'kb-admin', disclosure: KB_HIDDEN },
  kb_grant_list: { group: 'kb-admin', disclosure: KB_HIDDEN },
  kb_grant_set: { group: 'kb-admin', disclosure: KB_HIDDEN },
  kb_audit_list: { group: 'kb-admin', disclosure: KB_HIDDEN },
  kb_review_list: { group: 'kb-admin', disclosure: KB_HIDDEN },
  kb_review_decide: { group: 'kb-admin', disclosure: KB_HIDDEN },
  kb_sync: { group: 'kb-admin', disclosure: KB_HIDDEN },
  kb_index_rebuild: { group: 'kb-admin', disclosure: KB_HIDDEN },
  kb_vectorize: { group: 'kb-admin', disclosure: KB_HIDDEN },

  // Workflow plaza: unlocked by reading references/workflow-plaza.md.
  workflow_list: { group: 'workflow', disclosure: WORKFLOW_HIDDEN },
  workflow_publish: { group: 'workflow', disclosure: WORKFLOW_HIDDEN },
  workflow_update: { group: 'workflow', disclosure: WORKFLOW_HIDDEN },
  workflow_unpublish: { group: 'workflow', disclosure: WORKFLOW_HIDDEN },
  workflow_review_list: { group: 'workflow', disclosure: WORKFLOW_HIDDEN },
  workflow_review_scan: { group: 'workflow', disclosure: WORKFLOW_HIDDEN },
  workflow_review_decide: { group: 'workflow', disclosure: WORKFLOW_HIDDEN },

  // Knowledge graph (graph ref unlocks it).
  kg_add: { group: 'kg', disclosure: KB_HIDDEN },
  kg_get: { group: 'kg', disclosure: KB_HIDDEN },
  kg_set: { group: 'kg', disclosure: KB_HIDDEN },
  kg_del: { group: 'kg', disclosure: KB_HIDDEN },

  // Guardian memory write surface (memory refs unlock it).
  memory_record: { group: 'mem-write', disclosure: MEMORY_HIDDEN },
  memory_scenes: { group: 'mem-write', disclosure: MEMORY_HIDDEN },
  memory_guardian_send: { group: 'mem-write', disclosure: MEMORY_HIDDEN },
  memory_guardian_run: { group: 'mem-write', disclosure: MEMORY_HIDDEN },
  memory_rule_governance: { group: 'mem-write', disclosure: MEMORY_HIDDEN },
  memory_agents_md: { group: 'mem-write', disclosure: MEMORY_HIDDEN },
  memory_migrate: { group: 'mem-write', disclosure: MEMORY_HIDDEN },
  memory_promote_sop: { group: 'mem-write', disclosure: MEMORY_HIDDEN },
})

/** Every tool name that carries a visibility declaration. */
export const DECLARED_TOOL_NAMES: readonly string[] = Object.freeze(Object.keys(TOOL_VISIBILITY))

/**
 * Attach the visibility declarations at the registration assembly point.
 *
 * The returned definitions are the exact objects handed to the permission
 * coordinator and through it to `host.tools.register`, so the base-layer
 * coordinator reads `group`/`disclosure` off the live registration. Drift in
 * either direction (an undeclared definition, a declaration without a tool,
 * a duplicate name) throws here rather than shipping a silent gap.
 *
 * @param definitions - every model-facing tool definition this plugin registers.
 * @returns the same definitions carrying their `group` and `disclosure` fields.
 */
export function declareToolVisibility(definitions: readonly ToolDefinition[]): DisclosableToolDefinition[] {
  const seen = new Set<string>()
  const declared = definitions.map(definition => {
    const declaration = TOOL_VISIBILITY[definition.name]
    if (declaration === undefined) {
      throw new Error(`knowledge-base tool visibility: no declaration for ${definition.name}`)
    }
    if (seen.has(definition.name)) {
      throw new Error(`knowledge-base tool visibility: duplicate definition for ${definition.name}`)
    }
    seen.add(definition.name)
    return { ...definition, group: declaration.group, disclosure: declaration.disclosure }
  })
  const missing = Object.keys(TOOL_VISIBILITY).filter(name => !seen.has(name))
  if (missing.length > 0) {
    throw new Error(`knowledge-base tool visibility: declaration without a tool for ${missing.join(', ')}`)
  }
  return declared
}

/** The optional service the base-layer coordinator consults for mask exemptions. */
export interface ToolDisclosureExemptions {
  /** Whether the session keeps the full tool surface (guardian sessions do). */
  isExempt(sessionId: string): Promise<boolean>
}

/**
 * Bridge the durable guardian session ids into the coordinator's exemption
 * seam. A guardian session writes memory and needs every tool, so the
 * coordinator installs no deny mask for it; resumed guardian sessions are
 * covered because the store is durable, not per-process.
 *
 * @param listSessionIds - the durable guardian session id listing.
 * @returns the exemption service the coordinator queries at agent/created.
 */
export function createDisclosureExemptions(listSessionIds: () => Promise<readonly string[]>): ToolDisclosureExemptions {
  return {
    isExempt: async sessionId => (await listSessionIds()).includes(sessionId),
  }
}
