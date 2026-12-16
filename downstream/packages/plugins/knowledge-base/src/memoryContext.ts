/**
 * Runtime memory context: what the model may see from one user's personal graph.
 *
 * The personal graph is a projection, not a second copy:
 *
 * - a `subscribe` binding is resolved LIVE from the current department/global
 *   graph. The resolver reads the document body from disk on every call and
 *   prefers the live frontmatter, so a published change reaches the model
 *   without waiting for the guardian or for a binding refresh;
 * - an `internalize` binding is read from the user's own branch at
 *   `<usersRoot>/<userId>/memory/<graphId>/<sourceId>.md`. That branch does not
 *   follow the source; `stale` / `revoked` come from the binding so the runtime
 *   can down-rank or hide it;
 * - visibility is decided per graph through `canViewGraph`. A graph, node or
 *   edge the viewer cannot see is omitted, never partially projected;
 * - approved department/global shared memory (`记忆共享/` + `shared-memory`
 *   graph) is read directly. It needs no binding; it stays advisory and yields
 *   to redline/canonical entries;
 * - every entry carries the public orthogonal dimensions mapped from its
 *   stored authority: `strength` (must/reference) and `channel`
 *   (agents-md/retrieval); `kind`/`enforced` stay as internal backing. The
 *   per-user governance state overlays promotion and auto-enforcement
 *   decisions on top of the mapping as AGENTS.md curation evidence;
 * - redlines are marked `nonOverridable` with an explicit marker. The character
 *   budget drops advisory material first and never drops a redline;
 * - query recall is two-stage: round 1 returns hit SCENE SUMMARIES
 *   (id/title/cues/member count from `has_member` edges) plus keyword-hit
 *   entry snippets — never expanded scene-member text; round 2 reads members
 *   through `memory_scenes(action=get)` / kg. Universal (strength=must) rules
 *   are resident in AGENTS.md, so the search tool excludes them from default
 *   recall (`includeUniversal=true` pulls them back);
 * - pausing personal memory removes the caller's own store and internalized
 *   branches, not department/global policy or shared memory.
 *
 * Ordering is deterministic (priority tier, graph id, source type, source id),
 * so two identical inputs produce the same prompt prefix.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-context
 */
import { readFile, readdir } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join } from 'node:path'
import type { GraphManifest, LoadedGraph, MemoryAuthority, MemoryOrigin, MemoryReviewStatus } from './graphModel.ts'
import { canViewGraph, type GraphScopeDescriptor, type GraphViewer } from './graphPolicy.ts'
import { memoryChannel, memoryStrength, ruleDimensions, type MemoryChannel, type MemoryKind, type MemoryStrength } from './memoryPolicy.ts'
import { RuleGovernanceStore, type RuleGovernanceRecord } from './ruleGovernance.ts'
import { trigramWindows } from './ftsIndex.ts'
import {
  BindingStore,
  memoryFilePath,
  parseSimpleYaml,
  type BindingSourceType,
  type BindingStatus,
  type PersonalBinding,
} from './memoryBindings.ts'
import { MemoryStore, entryIsActive, type ListedMemoryEntry, type MemoryMetaSeam } from './memoryStore.ts'
import { pathInGlobSet } from './memoryGlobs.ts'
import { memoryEntryContent, memoryEntryTitle, memoryEntryUpdatedAt } from './memoryDisplay.ts'
import { MEMORY_SCENES_DIR, PERSONAL_MEMORY_GRAPH_ID, SCENE_MEMBER_EDGE_TYPE, SCENE_SUBSCENE_EDGE_TYPE } from './memoryGraphWriter.ts'
import { containmentTree } from './graphContainment.ts'
import { readSharedMemoryCandidates, type SharedMemoryCandidate } from './memoryShared.ts'
import { SHARED_MEMORY_GRAPH_ID } from './memoryPromotion.ts'
import type { Privacy } from './memoryTypes.ts'
import { splitFrontMatter } from './memoryGuardian.ts'

/** Default prompt budget for the resolved context. */
export const DEFAULT_MEMORY_CONTEXT_MAX_CHARS = 8000

/** Marker the runtime must treat as above personal memory and preferences. */
export const SYSTEM_POLICY_MARKER = 'system policy overrides personal memory'

/**
 * How a memory entry reaches the personal graph.
 *
 * `personal` is the user's own `MemoryStore` snapshot (per-entry `preference/`,
 * `lesson/`, `fact/` files, `SOP/`, daily logs). It has no binding and no graph-side authority:
 * it is always advisory, so it can never outrank a department/global redline.
 *
 * `shared` is an approved department/global promotion read from the scope's
 * `记忆共享/` graph. It needs no binding either, but unlike personal memory it is
 * published policy-shaped content: still advisory, still below redline/canonical,
 * yet kept when the user pauses personal memory.
 *
 * `scene` is a derived scene SUMMARY for query recall (round 1): id, title,
 * cues and member count, never expanded member text. Members are read in
 * round 2 through `memory_scenes(action=get)` / kg.
 */
export type MemoryContextMode = 'subscribe' | 'internalize' | 'personal' | 'shared' | 'scene'

/** Where one resolved context entry came from. */
export type MemoryContextSourceType = BindingSourceType | 'entry' | 'scene'

/** One resolved node/edge/memory the runtime may inject. */
export interface MemoryContextEntry {
  mode: MemoryContextMode
  graphId: string
  sourceType: MemoryContextSourceType
  sourceId: string
  title: string
  /** Node type, relation type, or memory type. */
  type: string
  /** Stored authority backing; the public dimensions below are mapped from it. */
  authority: MemoryAuthority
  /** Internal kind backing (authority compatibility); the public dimension is `strength`. */
  kind: MemoryKind
  /** Public strength: `must` = general-must candidate (AGENTS.md), `reference` = advisory. */
  strength: MemoryStrength
  /** Effective enforcement: redline mapping OR a governance enforcement decision. */
  enforced: boolean
  /** Delivery channel: general-must candidates ride AGENTS.md curation; reference stays in retrieval. */
  channel: MemoryChannel
  /** Effective governance miss count; present when a governance record exists. */
  missCount?: number
  /** Effective governance violation count; present when a governance record exists. */
  violationCount?: number
  origin: MemoryOrigin
  reviewStatus: MemoryReviewStatus
  /** True for a redline (direct or inherited): personal memory must not override it. */
  nonOverridable: boolean
  /** Set together with `nonOverridable`. */
  policyNote?: string
  status: BindingStatus
  sourceVersion: number
  sourceCommit?: string
  /** Live source path for a proxy; personal branch path for an internalized copy. */
  path?: string
  /** Relation endpoints, when the source is an edge. */
  from?: string
  to?: string
  /** Personal-memory privacy label; absent on graph bindings. */
  privacy?: Privacy
  /**
   * Source agent when the entry was read through a cross-agent `memoryAccess`
   * grant; absent when the entry came from the caller's own tree or bindings.
   */
  agentId?: string
  /** `global` or `department:<code>` for a shared-memory document. */
  scope?: string
  /** Last update of a personal entry; absent on graph bindings. */
  updatedAt?: string
  /** query 召回时个人 entry 的 BM25 名次（1 起）；无 query 浏览时缺省。 */
  ftsRank?: number
  /**
   * Scene summary only: the cue matched through trigram windows alone, no
   * whole query token. Partial hits rank below personal BM25 hits so an
   * exact-match entry is never buried under fuzzy scene navigation.
   */
  queryPartialHit?: boolean
  /** Scene summary only: number of member documents (`has_member` edges). */
  memberCount?: number
  /** True when `body` is a query-recall snippet window, not the full entry text. */
  snippet?: boolean
  body: string
  /** Budget cost used by this resolver (title + body + fixed metadata overhead). */
  chars: number
}

/** One entry omitted only because the character budget ran out. */
export interface MemoryContextDrop {
  graphId: string
  sourceType: MemoryContextSourceType
  sourceId: string
  mode: MemoryContextMode
  chars: number
  reason: 'budget'
}

/** The resolver output. */
export interface MemoryContextResult {
  userId: string
  entries: MemoryContextEntry[]
  dropped: MemoryContextDrop[]
  charCount: number
  maxChars: number
  redlineCount: number
  /** Number of selected entries that came from the caller's own `MemoryStore`. */
  personalCount: number
  /** Number of selected entries read from a department/global `记忆共享/` graph. */
  sharedCount: number
  /** Non-empty when at least one redline is present. */
  systemPolicy: string
  /** Total entries before pagination (present when the tool paginates). */
  total?: number
  /** Page window start (present when paginated). */
  offset?: number
  /** Page window size (present when paginated). */
  limit?: number
  /** Whether more entries remain past this page (present when paginated). */
  hasMore?: boolean
  /** Offset to fetch the next page (present only when hasMore). */
  nextOffset?: number
  /**
   * Whether universal (strength=must) entries are included. Set by the search
   * tool: false = default recall (must rules stay resident in AGENTS.md).
   */
  includeUniversal?: boolean
}

/** One additional agent memory tree the caller may read. */
export interface MemoryContextExtraRoot {
  agentId: string
  memoryRoot: string
  /** Metadata authority for this root; falls back to the own-root seam when omitted. */
  memoryMeta?: MemoryMetaSeam
}

/** Resolver input. All roots and graphs are injected; no global config is read. */
export interface MemoryContextInput {
  viewer: GraphViewer
  usersRoot: string
  userId: string
  graphs: LoadedGraph[]
  /** Pre-read bindings, for callers that already listed them. Omit to rebuild from disk. */
  bindings?: PersonalBinding[]
  /**
   * Absolute root of the caller's own personal memory tree
   * (`<actualRoot>/personal/<userId>/个人记忆图谱`).
   *
   * The Host builds this from the authenticated user id; this resolver never
   * searches sibling user roots. Omit to keep bindings-only behavior (for
   * example a paused memory setting).
   */
  personalMemoryRoot?: string
  /**
   * Additional agent memory trees the caller may read through its
   * `memory-access.json` grants (read/shared). Their entries are attributed to
   * the source `agentId` and deduplicated against the caller's own entries.
   */
  extraMemoryRoots?: readonly MemoryContextExtraRoot[]
  /**
   * Personal memory is paused for this caller.
   *
   * Design §22.2: pausing stops personal memory from influencing answers, but
   * department/global policy — and every redline — still applies. The resolver
   * therefore skips the caller's internalized branches and personal store while
   * keeping department/global subscriptions and shared memory.
   */
  paused?: boolean
  /** Prompt budget; defaults to {@link DEFAULT_MEMORY_CONTEXT_MAX_CHARS}. */
  maxChars?: number
  /**
   * 可选召回查询。非空时个人记忆走 FTS/BM25（与 kb_search 同套），只返回命中的
   * entry 并按相关性排序；缺省/空串保持现有全量分页浏览。
   */
  query?: string
  /**
   * 个人记忆 FTS 召回 seam：给定记忆根与查询，返回按 BM25 相关性排序的 entry id。
   * 由 Host 注入（searchMemoryIndex）；缺省时 query 模式退化为对全量 entry 的包含匹配。
   * filters 是记忆根相对路径 GLOB 集（exclude 优先），FTS 侧做 path GLOB 预过滤。
   */
  searchPersonalMemory?: (memoryRoot: string, query: string, filters?: MemoryGlobFilters) => Promise<string[]>
  /**
   * 检索三参的文件集（dims 已由工具层展开成 `主动感知/0N-*` 并入 include）：
   * include OR 命中、exclude 优先排除；缺省不限制。读取面与 FTS 侧同构预过滤。
   */
  includeGlobs?: string[]
  excludeGlobs?: string[]
  /**
   * 个人记忆元信息权威 seam（SQLite kb_memory_meta）。注入后读取面以 SQLite 为权威
   * join 干净 md 正文，未迁移文件回退 frontmatter；缺省保持文件读取（兼容）。
   */
  memoryMeta?: MemoryMetaSeam
  /**
   * 治理计数权威索引库路径。注入后 RuleGovernanceStore 读 SQLite kb_rule_governance，
   * rule-governance.json 仅兼容回退；缺省保持 JSON 权威（兼容）。
   */
  governanceIndexPath?: string
}

interface DocumentText {
  frontMatter: string | null
  body: string
}

/** 检索三参的文件集过滤（记忆根相对路径 GLOB；exclude 优先于 include）。 */
export interface MemoryGlobFilters {
  includeGlobs?: string[]
  excludeGlobs?: string[]
}

interface DocumentAttributes {
  title?: string
  type?: string
  authority?: MemoryAuthority
  origin?: MemoryOrigin
  reviewStatus?: MemoryReviewStatus
}

/** The fixed per-entry metadata overhead included in `chars`. */
const ENTRY_METADATA_CHARS = 32
const AUTHORITY_RANK: Record<MemoryAuthority, number> = { advisory: 0, canonical: 1, redline: 2 }
const AUTHORITIES: readonly MemoryAuthority[] = ['canonical', 'advisory', 'redline']
const ORIGINS: readonly MemoryOrigin[] = ['human', 'ai', 'mixed']
const REVIEW_STATUSES: readonly MemoryReviewStatus[] = ['draft', 'reviewed', 'approved']

/**
 * Adapt a loaded graph manifest to the visibility descriptor `canViewGraph`
 * expects. `scope` is the machine scope (`global`, `department:<code>`,
 * `personal:<uid>`); `owner` is the private-graph owner when present.
 */
export function graphScopeDescriptor(manifest: GraphManifest): GraphScopeDescriptor {
  const scope = manifest.scope ?? ''
  const departmentPrefix = 'department:'
  const personalPrefix = 'personal:'
  const departmentCode = scope.startsWith(departmentPrefix) ? scope.slice(departmentPrefix.length) : undefined
  const ownerId = manifest.visibility === 'private'
    ? manifest.owner ?? (scope.startsWith(personalPrefix) ? scope.slice(personalPrefix.length) : undefined)
    : undefined
  return { visibility: manifest.visibility, ownerId, departmentCode }
}

/**
 * Resolve the caller's personal memory context.
 *
 * @param input - viewer, roots, user id, loaded graphs and optional budget.
 * @returns Priority-ordered entries, budget drops and redline counters.
 */
export async function resolveMemoryContext(input: MemoryContextInput): Promise<MemoryContextResult> {
  const maxChars = normalizeMaxChars(input.maxChars)
  const graphById = new Map<string, LoadedGraph>()
  for (const graph of input.graphs) {
    if (!graphById.has(graph.manifest.id)) graphById.set(graph.manifest.id, graph)
  }

  const bindings = input.bindings ?? await new BindingStore(input.usersRoot).list(input.userId)
  // Governance decisions (promotion / auto-enforcement) are per-user local
  // state beside the bindings. Missing or unreadable state means no decisions:
  // every entry keeps the dimensions mapped from its stored authority.
  const governance = await new RuleGovernanceStore(input.usersRoot, {
    ...(input.governanceIndexPath === undefined ? {} : { indexPath: input.governanceIndexPath }),
  }).read(input.userId).catch(() => undefined)
  const governanceBySource = new Map<string, RuleGovernanceRecord>()
  for (const record of governance?.rules ?? []) {
    governanceBySource.set(`${record.graphId}\u0000${record.ruleId}`, record)
  }
  const entries: MemoryContextEntry[] = []
  const bindingIds = new Set<string>()
  const bindingContent = new Set<string>()
  const paused = input.paused === true

  for (const binding of bindings) {
    if (binding.userId !== input.userId) continue
    if (binding.mode !== 'subscribe' && binding.mode !== 'internalize') continue
    // A paused user keeps department/global subscriptions (including redlines) but
    // loses every personal copy. The branch under `usersRoot/<uid>/memory/…` is
    // personal memory even when its source is a department document.
    if (paused && binding.mode === 'internalize') continue
    const graph = graphById.get(binding.graphId)
    if (graph === undefined) continue
    // Fail closed: an invisible graph contributes nothing, even if a binding exists.
    if (!canViewGraph(input.viewer, graphScopeDescriptor(graph.manifest))) continue

    const entry = binding.mode === 'subscribe'
      ? await resolveSubscribedEntry(binding, graph, governanceBySource)
      : await resolveInternalizedEntry(binding, graph, input.usersRoot, governanceBySource)
    if (entry === undefined) continue
    entries.push(entry)
    bindingIds.add(entry.sourceId)
    bindingContent.add(contentFingerprint(entry.title, entry.body))
  }

  // Department/global shared memory has no binding: a promotion publishes it for
  // the whole scope. It is read from the visible `shared-memory` graphs the Host
  // loaded (own department chain plus global), never by scanning sibling scopes.
  // Global and department shared graphs share the graph id, so identity is
  // scope + root rather than id.
  const seenSharedGraphs = new Set<string>()
  for (const graph of input.graphs) {
    const graphKey = `${graph.manifest.scope ?? ''}\u0000${graph.root}`
    if (seenSharedGraphs.has(graphKey)) continue
    if (!canViewGraph(input.viewer, graphScopeDescriptor(graph.manifest))) continue
    const candidates = await readSharedMemoryCandidates(graph)
    if (candidates.length === 0) continue
    seenSharedGraphs.add(graphKey)
    for (const candidate of candidates) {
      const fingerprint = contentFingerprint(candidate.title, candidate.body)
      if (bindingIds.has(candidate.id) || bindingContent.has(fingerprint)) continue
      bindingIds.add(candidate.id)
      bindingContent.add(fingerprint)
      entries.push(finalizeSharedEntry(candidate, governanceBySource))
    }
  }

  // The caller's own `MemoryStore` is a second, binding-free source. It is read
  // only when the Host supplies the caller's root; a paused setting passes no
  // root, so personal memory stays out while department/global policy remains.
  const personalMemoryRoot = input.personalMemoryRoot?.trim() ?? ''
  if (!paused && personalMemoryRoot !== '') {
    entries.push(...await resolvePersonalMemoryEntries(
      personalMemoryRoot, bindingIds, bindingContent, input.query, input.searchPersonalMemory, input.memoryMeta,
      { includeGlobs: input.includeGlobs, excludeGlobs: input.excludeGlobs },
    ))
    // Two-stage recall round 1: a query also surfaces hit scene SUMMARIES
    // (id/title/cues/member count); scene member full text is never expanded.
    const sceneQuery = input.query?.trim() ?? ''
    if (sceneQuery !== '') {
      entries.push(...await resolveSceneSummaries(personalMemoryRoot, input.graphs, sceneQuery))
    }
  }

  for (const extra of input.extraMemoryRoots ?? []) {
    const extraEntries = await resolvePersonalMemoryEntries(
      extra.memoryRoot, bindingIds, bindingContent, input.query, input.searchPersonalMemory,
      extra.memoryMeta ?? input.memoryMeta,
      { includeGlobs: input.includeGlobs, excludeGlobs: input.excludeGlobs },
    )
    const seenIds = new Set(entries.map(entry => entry.sourceId))
    const seenContent = new Set(entries.map(entry => contentFingerprint(entry.title, entry.body)))
    for (const entry of extraEntries) {
      const fingerprint = contentFingerprint(entry.title, entry.body)
      if (seenIds.has(entry.sourceId) || seenContent.has(fingerprint)) continue
      seenIds.add(entry.sourceId)
      seenContent.add(fingerprint)
      entries.push({ ...entry, agentId: extra.agentId })
    }
  }

  const queryActive = (input.query?.trim() ?? '') !== ''
  entries.sort((left, right) => compareEntries(left, right, queryActive))
  // No custom size truncation: return every entry in priority order (redline
  // first) and let the Host's generic tool-output spill/truncation handle an
  // oversized result. Ordering keeps redlines at the head, so a tail cut or a
  // spill reference never loses them.
  const selected = entries
  const dropped: MemoryContextDrop[] = []
  const charCount = selected.reduce((total, entry) => total + entry.chars, 0)

  const redlineCount = selected.filter(entry => entry.nonOverridable).length
  const personalCount = selected.filter(entry => entry.mode === 'personal').length
  const sharedCount = selected.filter(entry => entry.mode === 'shared').length
  return {
    userId: input.userId,
    entries: selected,
    dropped,
    charCount,
    maxChars,
    redlineCount,
    personalCount,
    sharedCount,
    systemPolicy: redlineCount > 0 ? SYSTEM_POLICY_MARKER : '',
  }
}

/** Render a resolved context for a model-facing text tool result. */
export function renderMemoryContextMarkdown(result: MemoryContextResult): string {
  const mustCount = result.entries.filter(entry => entry.strength === 'must').length
  const enforcedCount = result.entries.filter(entry => entry.enforced).length
  const lines: string[] = [
    `# Memory context (${result.userId})`,
    '',
    `- entries: ${result.entries.length}; chars: ${result.charCount}; must: ${mustCount} (enforced: ${enforcedCount}); personal: ${result.personalCount}; shared: ${result.sharedCount}`,
  ]
  if (result.includeUniversal === false) {
    lines.push('- universal (strength=must) rules are resident in AGENTS.md and excluded from default recall; pass includeUniversal=true to include them')
  }
  if (result.total !== undefined) {
    const from = (result.offset ?? 0) + 1
    const to = (result.offset ?? 0) + result.entries.length
    lines.push(`- showing ${from}-${to} of ${result.total}; has_more: ${result.hasMore === true}`)
    if (result.hasMore === true && result.nextOffset !== undefined) {
      lines.push(`- next: call again with offset=${result.nextOffset} to continue`)
    }
  }
  if (result.systemPolicy !== '') lines.push(`- ${result.systemPolicy}`)

  for (const entry of result.entries) {
    // Model-facing vocabulary is strength (must/reference), not the stored
    // authority labels or a sibling `rule` category; the nonOverridable marker
    // stays for compatibility with existing prompts.
    const marker = entry.strength === 'must'
      ? entry.enforced ? '[MUST enforced] ' : '[MUST] '
      : entry.mode === 'scene'
        ? '[SCENE] '
        : entry.mode === 'personal'
          ? entry.snippet === true ? '[PERSONAL snippet] ' : '[PERSONAL] '
          : entry.mode === 'shared'
            ? '[SHARED] '
            : ''
    lines.push('', `## ${marker}${entry.title}`, '')
    const dimensions = `strength: ${entry.strength}; enforced: ${String(entry.enforced)}; channel: ${entry.channel}`
      + (entry.missCount === undefined ? '' : `; missCount: ${String(entry.missCount)}; violationCount: ${String(entry.violationCount ?? 0)}`)
    if (entry.mode === 'scene') {
      // A scene summary is navigation, not content: cues + member count, and
      // the round-2 path that reads the members in full.
      lines.push(`- mode: scene; sceneId: ${entry.sourceId}; members: ${String(entry.memberCount ?? 0)}`)
      lines.push(`- summary only; read members in full via memory_scenes(action=get, sceneId=${entry.sourceId}) or kg`)
      if (entry.path !== undefined) lines.push(`- path: ${entry.path}`)
    } else if (entry.mode === 'personal') {
      // A personal entry has no binding, graph authority or source version. Show
      // only what the model needs to weigh it: type, privacy, and its document.
      lines.push(`- mode: personal; type: ${entry.type}; privacy: ${entry.privacy ?? 'private'}`)
      if (entry.agentId !== undefined) lines.push(`- agent: ${entry.agentId}`)
      if (entry.snippet === true) {
        lines.push('- snippet only (query recall); full text: browse without query, or memory_scenes(action=get) for scene members')
      }
      if (entry.path !== undefined) lines.push(`- path: ${entry.path}`)
    } else if (entry.mode === 'shared') {
      // A shared entry is published by the scope, not subscribed by the caller.
      // State where it applies and its public dimensions.
      lines.push(`- mode: shared; scope: ${entry.scope ?? 'department'}; type: ${entry.type}; privacy: ${entry.privacy ?? 'normal'}`)
      lines.push(`- ${dimensions}; origin: ${entry.origin}; review: ${entry.reviewStatus}; source version: ${entry.sourceVersion}`)
      if (entry.path !== undefined) lines.push(`- path: ${entry.path}`)
    } else {
      lines.push(`- mode: ${entry.mode}; source: ${entry.sourceType} \`${entry.sourceId}\` in graph \`${entry.graphId}\``)
      lines.push(`- status: ${entry.status}; ${dimensions}; origin: ${entry.origin}; review: ${entry.reviewStatus}`)
      lines.push(`- source version: ${entry.sourceVersion}${entry.sourceCommit === undefined ? '' : ` (${entry.sourceCommit})`}`)
      if (entry.path !== undefined) lines.push(`- path: ${entry.path}`)
      if (entry.from !== undefined && entry.to !== undefined) lines.push(`- relation: ${entry.from} -> ${entry.to}`)
    }
    if (entry.nonOverridable) lines.push(`- ${SYSTEM_POLICY_MARKER}`)
    lines.push('', entry.body)
  }

  if (result.dropped.length > 0) {
    lines.push('', '## Dropped by budget')
    for (const drop of result.dropped) {
      lines.push(`- ${drop.mode} ${drop.sourceType} \`${drop.sourceId}\` in graph \`${drop.graphId}\` (${drop.chars} chars)`)
    }
  }

  return `${lines.join('\n')}\n`
}

// ---------------------------------------------------------------------------
// Entry resolution
// ---------------------------------------------------------------------------

async function resolveSubscribedEntry(
  binding: PersonalBinding,
  graph: LoadedGraph,
  governanceBySource: ReadonlyMap<string, RuleGovernanceRecord>,
): Promise<MemoryContextEntry | undefined> {
  const graphId = graph.manifest.id
  const sourceVersion = graph.manifest.version
  const sourceCommit = graphCommit(graph) ?? binding.sourceCommit

  if (binding.sourceType === 'node') {
    const node = graph.nodes.find(candidate => candidate.id === binding.sourceId)
    if (node === undefined || node.missing) return undefined
    const document = await readGraphDocument(graph.root, node.path)
    if (document === undefined) return undefined
    const live = readDocumentAttributes(document.frontMatter)
    const title = live.title ?? node.title ?? node.id
    const body = document.body.trim()
    return finalizeEntry({
      mode: 'subscribe',
      graphId,
      sourceType: 'node',
      sourceId: node.id,
      title,
      type: live.type ?? node.type,
      authority: live.authority ?? node.authority,
      origin: live.origin ?? node.origin,
      reviewStatus: live.reviewStatus ?? node.reviewStatus,
      status: binding.status,
      sourceVersion,
      ...(sourceCommit === undefined ? {} : { sourceCommit }),
      path: node.path,
      body,
    }, governanceBySource)
  }

  const edge = graph.edges.find(candidate => candidate.id === binding.sourceId)
  if (edge === undefined || edge.missing) return undefined
  const from = graph.nodes.find(node => node.id === edge.from)
  const to = graph.nodes.find(node => node.id === edge.to)
  if (from === undefined || to === undefined) return undefined
  const document = await readGraphDocument(graph.root, edge.docPath)
  if (document === undefined) return undefined
  const live = readDocumentAttributes(document.frontMatter)
  // A relation inherits the stricter endpoint policy. The live frontmatter may
  // not downgrade an endpoint redline.
  const authority = strictestAuthority(live.authority ?? edge.authority, from.authority, to.authority)
  const body = document.body.trim()
  return finalizeEntry({
    mode: 'subscribe',
    graphId,
    sourceType: 'edge',
    sourceId: edge.id,
    title: live.title ?? edge.title ?? edge.id,
    type: live.type ?? edge.type,
    authority,
    origin: live.origin ?? edge.origin,
    reviewStatus: live.reviewStatus ?? edge.reviewStatus,
    status: binding.status,
    sourceVersion,
    ...(sourceCommit === undefined ? {} : { sourceCommit }),
    ...(edge.docPath === undefined ? {} : { path: edge.docPath }),
    from: edge.from,
    to: edge.to,
    body,
  }, governanceBySource)
}

async function resolveInternalizedEntry(
  binding: PersonalBinding,
  graph: LoadedGraph,
  usersRoot: string,
  governanceBySource: ReadonlyMap<string, RuleGovernanceRecord>,
): Promise<MemoryContextEntry | undefined> {
  let source: string
  try {
    source = await readFile(memoryFilePath(usersRoot, binding.userId, binding.graphId, binding.sourceId), 'utf8')
  } catch {
    // The binding points at a branch that is not on disk: fail closed.
    return undefined
  }

  const document = splitFrontMatter(source)
  const local = readDocumentAttributes(document.frontMatter)
  const current = currentSourcePolicy(binding, graph)

  // The branch content is the user's; its policy is the source's. A source that
  // became redline after the fork still makes every copy non-overridable.
  const authority = strictestAuthority(local.authority ?? 'advisory', current.authority)
  const body = document.body.trim()
  return finalizeEntry({
    mode: 'internalize',
    graphId: binding.graphId,
    sourceType: binding.sourceType,
    sourceId: binding.sourceId,
    title: local.title ?? current.title ?? binding.sourceId,
    type: local.type ?? current.type,
    authority,
    origin: local.origin ?? current.origin,
    reviewStatus: local.reviewStatus ?? current.reviewStatus,
    status: binding.status,
    sourceVersion: binding.sourceVersion,
    ...(binding.sourceCommit === undefined ? {} : { sourceCommit: binding.sourceCommit }),
    path: binding.localPath ?? `memory/${binding.graphId}/${binding.sourceId}.md`,
    ...(current.from === undefined ? {} : { from: current.from }),
    ...(current.to === undefined ? {} : { to: current.to }),
    body,
    nonOverridable: current.authority === 'redline',
  }, governanceBySource)
}

// ---------------------------------------------------------------------------
// Personal MemoryStore entries
// ---------------------------------------------------------------------------

/**
 * Privacy levels that may enter a model-facing context.
 *
 * The resolver only reads the caller's own root, so `normal` and `private` stay
 * owner-scoped. `sensitive` is deliberately excluded: the design says owner-only
 * *and* redacted in logs/telemetry, and a tool result is part of the session
 * transcript. `secret` is a credential pointer, not memory content; the model
 * does not need it. Both remain readable on the memory page.
 */
const CONTEXT_PRIVACY: ReadonlySet<Privacy> = new Set<Privacy>(['normal', 'private'])

/**
 * Resolve the caller's current `MemoryStore` entries as advisory context.
 *
 * Current aggregate snapshots and SOPs are the effective memory; daily-log
 * entries are included as episodic history but rank below the aggregates. An
 * entry that another entry `supersedes` is historical and is skipped, as is an
 * entry already represented by a binding.
 *
 * @param memoryRoot - the caller's own `<scope>/个人记忆图谱` directory.
 * @param bindingIds - source ids already resolved from bindings.
 * @param bindingContent - title+body fingerprints already resolved from bindings.
 */
async function resolvePersonalMemoryEntries(
  memoryRoot: string,
  bindingIds: ReadonlySet<string>,
  bindingContent: ReadonlySet<string>,
  query?: string,
  searchSeam?: (memoryRoot: string, query: string, filters?: MemoryGlobFilters) => Promise<string[]>,
  memoryMeta?: MemoryMetaSeam,
  filters?: MemoryGlobFilters,
): Promise<MemoryContextEntry[]> {
  const store = new MemoryStore(memoryRoot, memoryMeta === undefined ? {} : { meta: memoryMeta })
  let listed: ListedMemoryEntry[]
  try {
    listed = await store.listEntries()
  } catch {
    // Fail soft: a broken personal tree must not hide department/global
    // redlines. The memory page still reports the parse issues.
    return []
  }

  // `listEntries` dedupes by id but keeps superseded history in daily logs. The
  // replacement names the old id, so drop the old value here.
  const superseded = new Set<string>()
  for (const entry of listed) {
    if (entry.supersedes !== undefined && entry.supersedes !== '') superseded.add(entry.supersedes)
  }

  const seenIds = new Set<string>(bindingIds)
  const seenContent = new Set<string>(bindingContent)
  const entries: MemoryContextEntry[] = []

  for (const entry of listed) {
    if (superseded.has(entry.id)) continue
    // A SOP's `status` is its lifecycle (draft/testing/…), not the row lifecycle.
    if (entry.type !== 'sop' && !entryIsActive(entry)) continue
    if (!CONTEXT_PRIVACY.has(entry.privacy)) continue
    // A promoted/dropped SOP is terminal and should not be re-injected.
    if (entry.type === 'sop' && (entry.status === 'dropped' || entry.status === 'promoted')) continue

    const title = memoryEntryTitle(entry)
    const body = personalEntryBody(entry)
    if (title.trim() === '' || body.trim() === '') continue

    const fingerprint = contentFingerprint(title, body)
    if (seenIds.has(entry.id) || seenContent.has(fingerprint)) continue
    seenIds.add(entry.id)
    seenContent.add(fingerprint)
    entries.push(finalizePersonalEntry(entry, title, body))
  }

  // 三参文件集预过滤（browse 与 query 同用）：exclude 优先于 include；
  // query 模式 FTS 侧另有 path GLOB 预过滤，二者同构（SQLite GLOB 语义）。
  const inSet = filters === undefined
    ? entries
    : entries.filter(entry => pathInGlobSet(entry.path ?? '', filters.includeGlobs, filters.excludeGlobs))

  const trimmed = query?.trim() ?? ''
  if (trimmed === '') return inSet
  // query 模式：FTS/BM25 召回（与 kb_search 同套），只返回命中 entry 并按相关性排名。
  let rankedIds: string[]
  if (searchSeam !== undefined) {
    rankedIds = await searchSeam(memoryRoot, trimmed, filters)
  } else {
    // 无索引 seam 时退化为检索文本包含匹配，仍只返回命中项。
    const terms = trimmed.toLowerCase().split(/\s+/u).filter(term => term !== '')
    rankedIds = inSet
      .filter(entry => {
        const hay = `${entry.title}\n${entry.body}`.toLowerCase()
        return terms.some(term => hay.includes(term))
      })
      .map(entry => entry.sourceId)
  }
  const rank = new Map(rankedIds.map((id, index) => [id, index + 1]))
  const terms = queryTerms(trimmed)
  return inSet
    .filter(entry => rank.has(entry.sourceId))
    .map(entry => {
      // Round 1 shows a snippet window around the match, not the full text;
      // round 2 reads the entry in full (no-query browse / scene get / source).
      const body = snippetAround(entry.body, terms)
      return {
        ...entry,
        body,
        snippet: true,
        ftsRank: rank.get(entry.sourceId)!,
        chars: entry.title.length + body.length + ENTRY_METADATA_CHARS,
      }
    })
    .sort((left, right) => (left.ftsRank ?? 0) - (right.ftsRank ?? 0))
}

// ---------------------------------------------------------------------------
// Two-stage query recall: snippets and scene summaries
// ---------------------------------------------------------------------------

/** Query-recall snippet budget: a window around the match, not the full text. */
const SNIPPET_MAX_CHARS = 240
const SNIPPET_LEAD_CHARS = 60

/**
 * Match terms of one recall query: whitespace tokens plus, for a single token,
 * the same CJK trigram windows the FTS relaxation uses — a long Chinese query
 * rarely appears verbatim in a cue line, but its fragments do.
 */
function queryTerms(query: string): string[] {
  const tokens = query.trim().toLowerCase().split(/\s+/u).filter(term => term !== '')
  const terms = new Set(tokens)
  if (tokens.length === 1) {
    for (const window of trigramWindows(tokens[0]!)) terms.add(window)
  }
  return [...terms]
}

/** One snippet window around the earliest matched term; short bodies stay whole. */
function snippetAround(body: string, terms: readonly string[]): string {
  if (body.length <= SNIPPET_MAX_CHARS) return body
  const lower = body.toLowerCase()
  let at = -1
  for (const term of terms) {
    const index = lower.indexOf(term)
    if (index >= 0 && (at < 0 || index < at)) at = index
  }
  const start = at < 0 ? 0 : Math.max(0, at - SNIPPET_LEAD_CHARS)
  const end = Math.min(body.length, start + SNIPPET_MAX_CHARS)
  return `${start > 0 ? '…' : ''}${body.slice(start, end)}${end < body.length ? '…' : ''}`
}

/**
 * Resolve hit scene summaries for query recall (two-stage design, round 1).
 *
 * A scene is a derived topic document under `<memoryRoot>/scenes/`; its body is
 * the bilingual cues. When a query term appears in the title/cues the scene is
 * returned as a SUMMARY entry — id, title, cues and member count — ranked by
 * how many query terms it matches (the scene boost). Member full text is never
 * expanded here; round 2 reads members through `memory_scenes(action=get)` / kg.
 *
 * Membership comes from the personal-memory graph's `has_member` edges. The
 * graph is identified by id + root equal to the caller's own personal scope
 * (the Host builds `personalMemoryRoot` from the authenticated user, so the
 * root match is itself owner-scoped). Without a loaded graph the scene
 * document's `sourceRefs` is the member-count fallback. Archived scenes
 * (`status: archived`, the sync's empty-scene retirement mark) never surface
 * in recall; a guardian `memory_scenes(update)` revives them.
 *
 * HIERARCHY ROUTING (curated `has_subscene` overlay, design §6): matching is
 * top-down with ANCESTOR-CUE INHERITANCE — a scene's effective retrieval text
 * is its own title/cues plus every non-archived ancestor's title/cues, so a
 * child whose cues lack a query term is still reached through the parent's
 * bilingual aliases. A query that hits a root therefore shortlists its whole
 * live subtree as SUMMARIES (never member text); the searching agent (guardian
 * LLM) prunes irrelevant branches semantically and drills down via
 * `memory_scenes(action=get)` / kg — round 1 only exposes the tree position
 * (ancestor chain + direct sub-scenes) and the hit source so that pruning is
 * possible. Subtrees with no lexical connection to the query never surface.
 * Without containment edges this degrades to the flat cue matching above.
 */
async function resolveSceneSummaries(
  personalMemoryRoot: string,
  graphs: readonly LoadedGraph[],
  query: string,
): Promise<MemoryContextEntry[]> {
  const scenesDir = join(personalMemoryRoot, MEMORY_SCENES_DIR)
  let names: string[]
  try {
    names = (await readdir(scenesDir, { withFileTypes: true }))
      .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
      .map(entry => entry.name).sort()
  } catch {
    // No scene layer yet (or an unreadable directory): recall still works.
    return []
  }
  if (names.length === 0) return []

  const terms = queryTerms(query)
  // Whole query tokens (no trigram windows): a cue containing one is a
  // confident navigation hit; trigram-only matches are fuzzy fallbacks.
  const wholeTerms = query.trim().toLowerCase().split(/\s+/u).filter(term => term !== '')
  const folder = basename(personalMemoryRoot)
  const scopeRoot = dirname(personalMemoryRoot)
  const graph = graphs.find(candidate => candidate.manifest.id === PERSONAL_MEMORY_GRAPH_ID
    && (candidate.root === scopeRoot || candidate.root === personalMemoryRoot))
  const nodeByPath = new Map((graph?.nodes ?? []).map(node => [node.path, node] as const))
  const memberCountOf = (sceneId: string, sourceRefs: readonly string[]): number => {
    const sceneNode = nodeByPath.get(`${folder}/${MEMORY_SCENES_DIR}/${sceneId}.md`)
      ?? nodeByPath.get(`${MEMORY_SCENES_DIR}/${sceneId}.md`)
    if (graph !== undefined && sceneNode !== undefined) {
      const memberIds = new Set(graph.edges
        .filter(edge => edge.type === SCENE_MEMBER_EDGE_TYPE && edge.from === sceneNode.id)
        .map(edge => edge.to))
      return [...memberIds].filter(id => graph.nodes.some(node => node.id === id && node.missing !== true)).length
    }
    return sourceRefs.length
  }

  // Read every scene document once: the tree walk needs ancestors/children too.
  interface SceneDoc {
    sceneId: string
    name: string
    title: string
    cues: string
    archived: boolean
    origin: MemoryOrigin
    reviewStatus: MemoryReviewStatus
    sourceRefs: string[]
  }
  const docs = new Map<string, SceneDoc>()
  for (const name of names) {
    const sceneId = name.slice(0, -3)
    let text: string
    try {
      text = await readFile(join(scenesDir, name), 'utf8')
    } catch {
      continue
    }
    const document = splitFrontMatter(text)
    const attributes = readDocumentAttributes(document.frontMatter)
    const front = document.frontMatter === null || document.frontMatter.trim() === ''
      ? {}
      : parseSimpleYaml(document.frontMatter)
    const sourceRefs = Array.isArray(front.sourceRefs)
      ? (front.sourceRefs as unknown[]).filter((value): value is string => typeof value === 'string')
      : []
    docs.set(sceneId, {
      sceneId,
      name,
      title: attributes.title ?? sceneId,
      cues: document.body.trim(),
      archived: front.status === 'archived',
      origin: attributes.origin ?? 'ai',
      reviewStatus: attributes.reviewStatus ?? 'draft',
      sourceRefs,
    })
  }

  // Containment tree (has_subscene) projected from manifest node ids to scene ids.
  const sceneIdByNodeId = new Map<string, string>()
  for (const node of graph?.nodes ?? []) {
    for (const prefix of [`${folder}/${MEMORY_SCENES_DIR}/`, `${MEMORY_SCENES_DIR}/`]) {
      if (node.path.startsWith(prefix) && node.path.toLowerCase().endsWith('.md')) {
        sceneIdByNodeId.set(node.id, node.path.slice(prefix.length).slice(0, -3))
        break
      }
    }
  }
  const tree = containmentTree((graph?.edges ?? []).filter(edge => edge.type === SCENE_SUBSCENE_EDGE_TYPE))
  const parentOfScene = new Map<string, string>()
  const childrenOfScene = new Map<string, string[]>()
  for (const [childNodeId, parentNodeId] of tree.parentOf) {
    const child = sceneIdByNodeId.get(childNodeId)
    const parent = sceneIdByNodeId.get(parentNodeId)
    if (child === undefined || parent === undefined) continue
    parentOfScene.set(child, parent)
    const siblings = childrenOfScene.get(parent)
    if (siblings === undefined) childrenOfScene.set(parent, [child])
    else siblings.push(child)
  }

  const hits: Array<{ entry: MemoryContextEntry; score: number; ownScore: number; wholeScore: number }> = []
  for (const doc of docs.values()) {
    if (doc.archived) continue
    const ownHay = `${doc.title}\n${doc.cues}`.toLowerCase()
    const ownScore = terms.filter(term => ownHay.includes(term)).length
    // Ancestor-cue inheritance: walk up the single-parent chain; a retired
    // (archived) ancestor stops the inheritance — its cues no longer boost.
    const ancestors: SceneDoc[] = []
    const visited = new Set<string>([doc.sceneId])
    let parentId = parentOfScene.get(doc.sceneId)
    while (parentId !== undefined && !visited.has(parentId)) {
      visited.add(parentId)
      const parentDoc = docs.get(parentId)
      if (parentDoc === undefined || parentDoc.archived) break
      ancestors.push(parentDoc)
      parentId = parentOfScene.get(parentId)
    }
    const ancestorHay = ancestors.map(ancestor => `${ancestor.title}\n${ancestor.cues}`).join('\n').toLowerCase()
    const score = terms.filter(term => ownHay.includes(term) || ancestorHay.includes(term)).length
    if (score === 0) continue
    const wholeScore = wholeTerms.filter(term => ownHay.includes(term) || ancestorHay.includes(term)).length
    const viaAncestor = ownScore === 0
      ? ancestors.find(ancestor => terms.some(term => `${ancestor.title}\n${ancestor.cues}`.toLowerCase().includes(term)))?.sceneId
      : undefined
    // Navigation lines let the searching agent prune top-down: tree position,
    // direct sub-scenes (drill-down candidates) and the hit source.
    const navLines: string[] = []
    if (ancestors.length > 0) {
      navLines.push(`树位置（tree）: ${[...ancestors].reverse().map(ancestor => ancestor.title).join(' → ')} → ${doc.title}`)
    }
    const children = (childrenOfScene.get(doc.sceneId) ?? [])
      .map(childId => docs.get(childId))
      .filter((child): child is SceneDoc => child !== undefined && !child.archived)
    if (children.length > 0) {
      navLines.push(`子场景（subscenes）: ${children.map(child => `${child.title} (${child.sceneId})`).join('、')}`)
    }
    if (viaAncestor !== undefined) {
      navLines.push(`命中来源: 祖先 cues 继承（${viaAncestor}），本场景自身 cues 未命中`)
    }
    const body = navLines.length === 0 ? doc.cues : `${doc.cues}\n${navLines.join('\n')}`
    const memberCount = memberCountOf(doc.sceneId, doc.sourceRefs)
    hits.push({
      score,
      ownScore,
      wholeScore,
      entry: {
        mode: 'scene',
        graphId: PERSONAL_MEMORY_GRAPH_ID,
        sourceType: 'scene',
        sourceId: doc.sceneId,
        title: doc.title,
        type: 'topic',
        authority: 'advisory',
        kind: 'memory',
        strength: 'reference',
        enforced: false,
        channel: 'retrieval',
        origin: doc.origin,
        reviewStatus: doc.reviewStatus,
        status: 'active',
        sourceVersion: 1,
        path: `${MEMORY_SCENES_DIR}/${doc.name}`,
        privacy: 'private',
        memberCount,
        ...(wholeScore === 0 ? { queryPartialHit: true } : {}),
        body,
        nonOverridable: false,
        chars: doc.title.length + body.length + ENTRY_METADATA_CHARS,
      },
    })
  }
  // Scene boost: more matched query terms = more relevant scene; an own-cue hit
  // outranks an inherited-only hit at equal score; id breaks remaining ties.
  // Whole-token hits lead trigram-only hits so confident navigation stays on top.
  hits.sort((left, right) => (right.wholeScore > 0 ? 1 : 0) - (left.wholeScore > 0 ? 1 : 0)
    || right.score - left.score || right.ownScore - left.ownScore
    || compareText(left.entry.sourceId, right.entry.sourceId))
  return hits.map((hit, index) => ({ ...hit.entry, ftsRank: index + 1 }))
}

/** Map one store entry to the context shape; personal memory is always advisory. */
function finalizePersonalEntry(
  entry: ListedMemoryEntry,
  title: string,
  body: string,
): MemoryContextEntry {
  return {
    mode: 'personal',
    graphId: PERSONAL_MEMORY_GRAPH_ID,
    sourceType: 'entry',
    sourceId: entry.id,
    title,
    type: entry.type,
    authority: 'advisory',
    kind: 'memory',
    strength: 'reference',
    enforced: false,
    channel: 'retrieval',
    origin: entry.origin === 'explicit' ? 'mixed' : 'ai',
    reviewStatus: 'draft',
    status: 'active',
    sourceVersion: entry.type === 'sop' ? entry.version : 1,
    path: entry.path,
    privacy: entry.privacy,
    updatedAt: memoryEntryUpdatedAt(entry),
    body,
    nonOverridable: false,
    chars: title.length + body.length + ENTRY_METADATA_CHARS,
  }
}

/** Map one shared document to the context shape; the document keeps its authority. */
function finalizeSharedEntry(
  candidate: SharedMemoryCandidate,
  governanceBySource: ReadonlyMap<string, RuleGovernanceRecord>,
): MemoryContextEntry {
  const dimensions = ruleDimensions(candidate.authority)
  const record = governanceBySource.get(`${SHARED_MEMORY_GRAPH_ID}\u0000${candidate.id}`)
  const enforced = dimensions.enforced || record?.enforced === true
  return {
    mode: 'shared',
    graphId: SHARED_MEMORY_GRAPH_ID,
    sourceType: 'node',
    sourceId: candidate.id,
    title: candidate.title,
    type: candidate.type,
    authority: candidate.authority,
    kind: dimensions.kind,
    strength: memoryStrength(candidate.authority),
    enforced,
    channel: memoryChannel(dimensions.kind, enforced, record?.promoted === true),
    ...(record === undefined ? {} : { missCount: record.missCount, violationCount: record.violationCount }),
    origin: candidate.origin,
    reviewStatus: candidate.reviewStatus,
    status: 'active',
    sourceVersion: candidate.version,
    path: candidate.path,
    privacy: candidate.privacy,
    scope: candidate.scope,
    body: candidate.body,
    nonOverridable: candidate.authority === 'redline',
    ...(candidate.authority === 'redline' ? { policyNote: SYSTEM_POLICY_MARKER } : {}),
    chars: candidate.title.length + candidate.body.length + ENTRY_METADATA_CHARS,
  }
}

/**
 * Model-facing body for one entry.
 *
 * Only user content is rendered: `sourceSession`, `evidence`, `credentialRef`
 * and other internal pointers are deliberately absent.
 */
function personalEntryBody(entry: ListedMemoryEntry): string {
  const content = memoryEntryContent(entry).trim()
  switch (entry.type) {
    case 'preference': {
      const lines: string[] = []
      if (entry.app !== undefined && entry.app !== '') lines.push(`app: ${entry.app}`)
      lines.push(`topic: ${entry.topic}`, content)
      return lines.join('\n')
    }
    case 'lesson': {
      const lines = [
        `error: ${entry.errorSignature}`,
        `context: ${entry.context}`,
        `solution: ${content}`,
      ]
      if (entry.appliesTo !== undefined && entry.appliesTo.length > 0) {
        lines.push(`applies to: ${entry.appliesTo.join(', ')}`)
      }
      if (entry.aliases !== undefined && entry.aliases.length > 0) {
        lines.push(`aliases: ${entry.aliases.join(', ')}`)
      }
      return lines.join('\n')
    }
    case 'fact': {
      const lines: string[] = []
      if (entry.scope !== undefined && entry.scope !== '') lines.push(`scope: ${entry.scope}`)
      lines.push(`key: ${entry.key}`, `statement: ${content}`)
      return lines.join('\n')
    }
    case 'episodic': {
      const lines = [`summary: ${content}`]
      if (entry.request !== undefined && entry.request !== '') lines.push(`request: ${entry.request}`)
      if (entry.outcome !== undefined && entry.outcome !== '') lines.push(`outcome: ${entry.outcome}`)
      return lines.join('\n')
    }
    case 'sop': {
      const lines = [
        `status: ${entry.status}; version: ${String(entry.version)}`,
        `trigger: ${entry.trigger}`,
        'steps:',
        content,
      ]
      if (entry.successCriteria !== undefined && entry.successCriteria.length > 0) {
        lines.push('success criteria:', ...entry.successCriteria.map(item => `- ${item}`))
      }
      if (entry.tools !== undefined && entry.tools.length > 0) lines.push(`tools: ${entry.tools.join(', ')}`)
      return lines.join('\n')
    }
  }
}

/** Identity of content used to avoid injecting the same memory twice. */
function contentFingerprint(title: string, body: string): string {
  const normalize = (value: string): string => value.replace(/\s+/gu, ' ').trim()
  return `${normalize(title)}\u0000${normalize(body)}`
}

interface CurrentSourcePolicy {
  authority: MemoryAuthority
  title?: string
  type: string
  origin: MemoryOrigin
  reviewStatus: MemoryReviewStatus
  from?: string
  to?: string
}

/** Current graph-side policy for a binding's source; absent source falls back to advisory. */
function currentSourcePolicy(binding: PersonalBinding, graph: LoadedGraph): CurrentSourcePolicy {
  if (binding.sourceType === 'node') {
    const node = graph.nodes.find(candidate => candidate.id === binding.sourceId)
    if (node === undefined) {
      return { authority: 'advisory', type: 'fact', origin: 'human', reviewStatus: 'draft' }
    }
    return {
      authority: node.authority,
      title: node.title,
      type: node.type,
      origin: node.origin,
      reviewStatus: node.reviewStatus,
    }
  }
  const edge = graph.edges.find(candidate => candidate.id === binding.sourceId)
  if (edge === undefined) {
    return { authority: 'advisory', type: 'relates_to', origin: 'human', reviewStatus: 'draft' }
  }
  const from = graph.nodes.find(node => node.id === edge.from)
  const to = graph.nodes.find(node => node.id === edge.to)
  return {
    authority: strictestAuthority(edge.authority, from?.authority, to?.authority),
    title: edge.title,
    type: edge.type,
    origin: edge.origin,
    reviewStatus: edge.reviewStatus,
    from: edge.from,
    to: edge.to,
  }
}

function finalizeEntry(input: {
  mode: MemoryContextMode
  graphId: string
  sourceType: BindingSourceType
  sourceId: string
  title: string
  type: string
  authority: MemoryAuthority
  origin: MemoryOrigin
  reviewStatus: MemoryReviewStatus
  status: BindingStatus
  sourceVersion: number
  sourceCommit?: string
  path?: string
  from?: string
  to?: string
  body: string
  nonOverridable?: boolean
}, governanceBySource: ReadonlyMap<string, RuleGovernanceRecord>): MemoryContextEntry {
  const nonOverridable = input.nonOverridable ?? input.authority === 'redline'
  const dimensions = ruleDimensions(input.authority)
  const record = governanceBySource.get(`${input.graphId}\u0000${input.sourceId}`)
  // A governance decision may enforce a canonical rule; the stored authority
  // stays the backing and the public dimensions carry the effective state.
  const enforced = dimensions.enforced || record?.enforced === true
  return {
    ...input,
    kind: dimensions.kind,
    strength: memoryStrength(input.authority),
    enforced,
    channel: memoryChannel(dimensions.kind, enforced, record?.promoted === true),
    ...(record === undefined ? {} : { missCount: record.missCount, violationCount: record.violationCount }),
    nonOverridable,
    ...(nonOverridable ? { policyNote: SYSTEM_POLICY_MARKER } : {}),
    chars: input.title.length + input.body.length + ENTRY_METADATA_CHARS,
  }
}

// ---------------------------------------------------------------------------
// Document reading
// ---------------------------------------------------------------------------

/** Read a graph-relative document body and frontmatter; missing bodies fail closed. */
async function readGraphDocument(root: string, relPath: string | undefined): Promise<DocumentText | undefined> {
  // A topology-only relation has no document and no body; that is not a failure.
  if (relPath === undefined || relPath === '') return { frontMatter: null, body: '' }

  const candidates: string[] = []
  if (isAbsolute(relPath)) {
    candidates.push(relPath)
  } else {
    if (relPath.split('/').some(segment => segment === '..' || segment === '')) return undefined
    candidates.push(join(root, relPath))
    // Also accept a graph-directory root (`<scope>/.graphs/<id>`).
    candidates.push(join(root, '..', '..', relPath))
  }

  for (const candidate of candidates) {
    try {
      return splitFrontMatter(await readFile(candidate, 'utf8'))
    } catch {
      // try the next candidate
    }
  }
  return undefined
}

/** Parse the attributes the runtime injection reads, tolerating extra keys. */
function readDocumentAttributes(frontMatter: string | null): DocumentAttributes {
  if (frontMatter === null || frontMatter.trim() === '') return {}
  const record = parseSimpleYaml(frontMatter)
  const text = (key: string): string | undefined => {
    const value = record[key]
    return typeof value === 'string' && value !== '' ? value : undefined
  }
  const authority = text('authority')
  const origin = text('origin')
  const reviewStatus = text('reviewStatus')
  return {
    ...(text('title') === undefined ? {} : { title: text('title')! }),
    ...(text('type') === undefined ? {} : { type: text('type')! }),
    ...(authority !== undefined && AUTHORITIES.includes(authority as MemoryAuthority)
      ? { authority: authority as MemoryAuthority }
      : {}),
    ...(origin !== undefined && ORIGINS.includes(origin as MemoryOrigin)
      ? { origin: origin as MemoryOrigin }
      : {}),
    ...(reviewStatus !== undefined && REVIEW_STATUSES.includes(reviewStatus as MemoryReviewStatus)
      ? { reviewStatus: reviewStatus as MemoryReviewStatus }
      : {}),
  }
}

// ---------------------------------------------------------------------------
// Ordering and budget
// ---------------------------------------------------------------------------

/**
 * Priority tiers: enforced rules (redline or governance-enforced), other
 * rules, hit scene summaries (query recall), advisory proxies, personal
 * effective memory, shared advisory + personal episodic history, advisory
 * internalized.
 *
 * Department/global rules and advisory sources outrank personal memory so a
 * department rule or definition wins a conflict. Shared memory is published for
 * the whole scope but has no subscription and stays advisory unless its
 * document says otherwise; it ranks beside raw personal episodic history and
 * is one of the first tiers a tight prompt budget gives up. An enforced rule
 * is never dropped, and a scene boost never outranks a rule.
 */
function entryTier(entry: MemoryContextEntry): number {
  if (entry.nonOverridable || entry.enforced) return 0
  if (entry.strength === 'must') return 1
  if (entry.mode === 'scene') return 2
  if (entry.mode === 'subscribe') return 3
  if (entry.mode === 'personal') return entry.type === 'episodic' ? 5 : 4
  if (entry.mode === 'shared') return 5
  return 6
}

/**
 * Query-mode priority: rules still lead, then confident scene navigation
 * (whole-token cue hits), then the personal BM25 answers, then fuzzy scene
 * matches; entries the query never hit sink below all of them. Without this,
 * hundreds of subscribed graph edges that never matched the query bury the
 * exact-match hits on the last page and query recall reads as "no results".
 * Browse mode (no query) keeps the plain tier order.
 */
function queryTier(entry: MemoryContextEntry): number {
  if (entry.nonOverridable || entry.enforced || entry.strength === 'must') return 0
  if (entry.ftsRank === undefined) return 4
  if (entry.mode === 'scene') return entry.queryPartialHit === true ? 3 : 1
  return 2
}

/**
 * Inside the shared/episodic tier, keep curated department context before raw
 * personal history, so a budget that fits only one still keeps the published one.
 */
function sharedTierRank(entry: MemoryContextEntry): number {
  return entry.mode === 'shared' ? 0 : 1
}

function compareEntries(left: MemoryContextEntry, right: MemoryContextEntry, queryActive = false): number {
  if (queryActive) {
    const query = queryTier(left) - queryTier(right)
    if (query !== 0) return query
  }
  const leftTier = entryTier(left)
  const tier = leftTier - entryTier(right)
  if (tier !== 0) return tier
  if (leftTier === 5) {
    const rank = sharedTierRank(left) - sharedTierRank(right)
    if (rank !== 0) return rank
  }
  // query 召回：同层内按相关性名次（个人 entry 的 BM25 名次 / scene 摘要的
  // cue 命中名次），相关性优先于类型/时间。
  if (left.ftsRank !== undefined && right.ftsRank !== undefined) return left.ftsRank - right.ftsRank
  if (left.mode === 'personal' && right.mode === 'personal') {
    const type = personalTypeRank(left.type) - personalTypeRank(right.type)
    if (type !== 0) return type
    // Newest first inside one memory type, then id for determinism.
    const updated = compareText(right.updatedAt ?? '', left.updatedAt ?? '')
    if (updated !== 0) return updated
    return compareText(left.sourceId, right.sourceId)
  }
  const graph = compareText(left.graphId, right.graphId)
  if (graph !== 0) return graph
  const type = sourceTypeRank(left.sourceType) - sourceTypeRank(right.sourceType)
  if (type !== 0) return type
  return compareText(left.sourceId, right.sourceId)
}

/** Current effective memory first; raw episodic history last. */
function personalTypeRank(type: string): number {
  switch (type) {
    case 'preference':
      return 0
    case 'lesson':
      return 1
    case 'fact':
      return 2
    case 'sop':
      return 3
    case 'episodic':
      return 4
    default:
      return 5
  }
}

function sourceTypeRank(sourceType: MemoryContextSourceType): number {
  if (sourceType === 'node') return 0
  if (sourceType === 'entry') return 1
  return 2
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function normalizeMaxChars(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_MEMORY_CONTEXT_MAX_CHARS
  return Math.max(0, Math.floor(value))
}

function strictestAuthority(...values: Array<MemoryAuthority | undefined>): MemoryAuthority {
  let authority: MemoryAuthority = 'advisory'
  for (const value of values) {
    if (value !== undefined && AUTHORITY_RANK[value] > AUTHORITY_RANK[authority]) authority = value
  }
  return authority
}

function graphCommit(graph: LoadedGraph): string | undefined {
  const withCommit = graph as LoadedGraph & { commit?: string }
  if (typeof withCommit.commit === 'string' && withCommit.commit !== '') return withCommit.commit
  const manifest = graph.manifest as GraphManifest & { commit?: string; sourceCommit?: string }
  if (typeof manifest.commit === 'string' && manifest.commit !== '') return manifest.commit
  if (typeof manifest.sourceCommit === 'string' && manifest.sourceCommit !== '') return manifest.sourceCommit
  return undefined
}
