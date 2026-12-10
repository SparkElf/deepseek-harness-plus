/**
 * Containment-edge family: write-time tree invariants for the curated scene
 * hierarchy (design: docs/design/memory-evidence-driven-reorg.md §6).
 *
 * `has_subscene` is the one reserved containment edge type today (scene⊃
 * sub-scene, parallel to `has_member`). Task⊃sub-task / topic⊃sub-topic reuse
 * the same mechanism later by adding type values to {@link CONTAINMENT_EDGE_TYPES};
 * nodes stay `topic`, no schema migration.
 *
 * Invariants enforced at WRITE time (kg_add / kg_set), never at load time —
 * legacy manifests keep loading:
 * - single parent: a child has at most one containment parent;
 * - acyclic: no containment cycle (reachability check), self-loops refused;
 * - depth soft guard: a chain deeper than {@link SCENE_TREE_MAX_DEPTH} produces
 *   a WARNING, not a refusal — a structural guard like SCENE_MAX_MEMBERS, not a
 *   semantic gate and never a reorg/forget trigger.
 *
 * The manifest stays the topology authority; a refused write changes nothing.
 * Pure functions, no I/O.
 *
 * @module @sparkelf/dsh-knowledge-base/graph-containment
 */

/** Reserved containment edge type: scene → sub-scene (from=parent, to=child). */
export const SCENE_SUBSCENE_EDGE_TYPE = 'has_subscene'

/**
 * The containment edge family. Only `has_subscene` is reserved today; add
 * `has_subtask` / `has_subtopic` here when a real need appears (same mechanism,
 * just type values — do not build three families at once).
 */
export const CONTAINMENT_EDGE_TYPES: ReadonlySet<string> = new Set([SCENE_SUBSCENE_EDGE_TYPE])

/** True when the edge type belongs to the containment family. */
export const isContainmentEdgeType = (type: string): boolean => CONTAINMENT_EDGE_TYPES.has(type)

/**
 * Soft depth guard for one containment chain (node count, root = 1). Structural
 * guardrail only: exceeding it warns so the guardian reorganizes; it never
 * refuses a write and never gates reorg/forgetting.
 */
export const SCENE_TREE_MAX_DEPTH = 8

/** The structural edge shape the validator needs (manifest or loaded edges). */
export interface ContainmentEdgeLike {
  id?: string
  from: string
  to: string
  type: string
}

export type ContainmentValidation =
  | { ok: true; warnings: string[] }
  | { ok: false; code: 'self-loop' | 'multiple-parents' | 'cycle'; message: string }

/** Parent/children projection of the containment family over one edge set. */
export interface ContainmentTree {
  /** child node id → parent node id (single parent). */
  parentOf: Map<string, string>
  /** parent node id → child node ids (insertion order). */
  childrenOf: Map<string, string[]>
}

/** Project the containment edges into a parent/children tree (no I/O). */
export function containmentTree(edges: readonly ContainmentEdgeLike[]): ContainmentTree {
  const parentOf = new Map<string, string>()
  const childrenOf = new Map<string, string[]>()
  for (const edge of edges) {
    if (!isContainmentEdgeType(edge.type) || edge.from === edge.to) continue
    // Single parent is enforced at write time; defensively keep the first.
    if (!parentOf.has(edge.to)) parentOf.set(edge.to, edge.from)
    const siblings = childrenOf.get(edge.from)
    if (siblings === undefined) childrenOf.set(edge.from, [edge.to])
    else if (!siblings.includes(edge.to)) siblings.push(edge.to)
  }
  return { parentOf, childrenOf }
}

/** Ancestor chain of one node (nearest parent first); cycle-safe. */
export function containmentAncestors(tree: ContainmentTree, nodeId: string): string[] {
  const chain: string[] = []
  const visited = new Set<string>([nodeId])
  let current = tree.parentOf.get(nodeId)
  while (current !== undefined && !visited.has(current)) {
    chain.push(current)
    visited.add(current)
    current = tree.parentOf.get(current)
  }
  return chain
}

/** Longest downward containment path below one node (edge count); cycle-safe. */
function descendantDepth(tree: ContainmentTree, nodeId: string): number {
  const visited = new Set<string>()
  const walk = (id: string): number => {
    if (visited.has(id)) return 0
    visited.add(id)
    let deepest = 0
    for (const child of tree.childrenOf.get(id) ?? []) {
      deepest = Math.max(deepest, 1 + walk(child))
    }
    visited.delete(id)
    return deepest
  }
  return walk(nodeId)
}

/**
 * Validate one containment edge against the existing edge set BEFORE writing.
 *
 * `candidate.id` (when given) excludes that edge from the existing set, so a
 * kg_set type change re-validates the same edge without fighting itself.
 * Non-containment types pass through untouched (free-form relation labels stay
 * free-form). Hard violations refuse the write; the depth guard only warns.
 */
export function validateContainmentEdge(
  edges: readonly ContainmentEdgeLike[],
  candidate: ContainmentEdgeLike,
): ContainmentValidation {
  if (!isContainmentEdgeType(candidate.type)) return { ok: true, warnings: [] }
  const { from, to } = candidate
  if (from === to) {
    return { ok: false, code: 'self-loop', message: `a containment edge cannot point at itself: ${from}` }
  }
  const existing = edges.filter(edge => isContainmentEdgeType(edge.type)
    && (candidate.id === undefined || edge.id !== candidate.id))
  const tree = containmentTree(existing)
  const parent = tree.parentOf.get(to)
  if (parent !== undefined) {
    return {
      ok: false,
      code: 'multiple-parents',
      message: `scene ${to} already has a containment parent (${parent}); a child has a single parent — move it via kg_del + kg_add, or relate across topics with an overview cross-graph link`,
    }
  }
  // Cycle: adding from→to closes a loop when `from` is already reachable from
  // `to` along containment edges (i.e. `to` is an ancestor of `from`).
  if (containmentAncestors(tree, from).includes(to)) {
    return {
      ok: false,
      code: 'cycle',
      message: `containment edge ${from} -> ${to} would create a cycle (${to} is already an ancestor of ${from}); the scene tree must stay acyclic`,
    }
  }
  const warnings: string[] = []
  const chainDepth = containmentAncestors(tree, from).length + 2 + descendantDepth(tree, to)
  if (chainDepth > SCENE_TREE_MAX_DEPTH) {
    warnings.push(
      `containment chain depth ${String(chainDepth)} exceeds the soft guard ${String(SCENE_TREE_MAX_DEPTH)}: `
      + 'a structural guardrail, not a semantic gate — consider flattening or re-hanging the subtree (no write was refused)',
    )
  }
  return { ok: true, warnings }
}
