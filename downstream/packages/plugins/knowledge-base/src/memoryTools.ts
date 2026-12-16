/**
 * Model-facing runtime memory tools: `memory_context` and `memory_guardian_run`.
 *
 * `memory_context` is read-only. It resolves the caller's personal binding
 * projection through {@link resolveMemoryContext}: live proxies for subscribed
 * sources, the user's own branch for internalized sources, the current entries
 * of the user's own `MemoryStore`, redlines marked non-overridable, and a
 * deterministic budget. It never writes.
 *
 * `memory_guardian_run` is the manual trigger for the guardian pass. It is a
 * maintenance action, not a read: it refreshes `sourceVersion`/`sourceCommit`,
 * resolves pending bindings, performs requested internalizations and revokes
 * branches whose source became redline. It is denied unless the Host reports the
 * `kb:config:manage` capability, and it only touches the caller's own bindings
 * root (`userIds: [caller.userId]`) plus graphs the caller may manage. The
 * scheduled guardian job remains the normal path; this tool exists for
 * operators and for a deployment without a scheduler.
 *
 * Both tools take the same injected host seam as the other knowledge tools: no
 * global config, no ambient session. The caller's viewer is resolved once per
 * call, and the backend remains the final authority for anything the tools then
 * read or write.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-tools
 */
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { LoadedGraph } from './graphModel.ts'
import { canManageGraph, type GraphViewer } from './graphPolicy.ts'
import { asKnowledgeToolError, KnowledgeToolError } from './knowledgeTools.ts'
import {
  graphScopeDescriptor,
  renderMemoryContextMarkdown,
  resolveMemoryContext,
  SYSTEM_POLICY_MARKER,
  type MemoryGlobFilters,
  type MemoryContextResult,
} from './memoryContext.ts'
import { runGuardianPass, type GuardianResult } from './memoryGuardian.ts'
import { MEMORY_PERCEPTION_DIR, perceptionDimGlob, type MemoryMetaSeam } from './memoryStore.ts'
import { agentIdFromExecContext, type MemoryAccessTarget } from './memoryAgentScope.ts'

/** The Host operations the runtime memory tools compose. */
export interface MemoryToolHost {
  /**
   * The authenticated caller, with the department/role projection already
   * resolved. The calling session's `agentId` is threaded explicitly from
   * `exec.agent.session.header.agentId`; never derived from a preset.
   */
  resolveCaller(agentId?: string): Promise<GraphViewer>
  /** Root of `<usersRoot>/<userId>/bindings`; supplied by plugin configuration. */
  usersRoot: string
  /**
   * Absolute root of the caller's own personal `MemoryStore`
   * (`<actualRoot>/personal/<userId>[/agents/<agentId>]/个人记忆图谱`). The Host
   * builds it from the authenticated user id and the calling session's agent
   * id; omitting it keeps a bindings-only context.
   */
  personalMemoryRoot?(viewer: GraphViewer): string
  /**
   * Additional agent memory trees the caller may read through its
   * `memory-access.json` grants (own tree excluded).
   */
  extraMemoryRoots?(viewer: GraphViewer): Promise<MemoryAccessTarget[]> | MemoryAccessTarget[]
  /** Every graph the caller may read. Implementations must not return a denied graph. */
  loadGraphs(viewer: GraphViewer): Promise<LoadedGraph[]>
  /**
   * Department/global shared-memory graphs the caller may read (`shared-memory`
   * under the caller's own department chain and the global scope).
   *
   * This is a separate seam from {@link loadGraphs} so the guardian pass keeps its
   * existing graph scope: shared memory is runtime context, not a graph to bind.
   */
  loadSharedGraphs?(viewer: GraphViewer): Promise<LoadedGraph[]>
  /** Whether the caller holds the memory-management capability (`kb:config:manage`). */
  canManage(viewer: GraphViewer): Promise<boolean> | boolean
  /** Whether personal memory is enabled for this caller; a paused user gets no personal entries. */
  isMemoryEnabled?(viewer: GraphViewer): Promise<boolean> | boolean
  /**
   * 主动型智能体总开关（settings key `proactive.enabled`，由 proactive-toggle 包声明）。
   * off 时主动感知条目退出召回（普通记忆/日常召回不受影响）；缺省按 true。
   */
  isProactiveEnabled?(viewer: GraphViewer): Promise<boolean> | boolean
  /**
   * 个人记忆 FTS/BM25 召回 seam（与 kb_search 同套）：给定记忆根与查询，返回按相关性
   * 排序的 entry id。由 Host 注入 searchMemoryIndex；缺省时 query 模式退化为包含匹配。
   * filters 为记忆根相对 GLOB 集（exclude 优先），Host 映射成索引全路径做 SQL 预过滤。
   */
  searchPersonalMemory?(memoryRoot: string, query: string, filters?: MemoryGlobFilters): Promise<string[]>
  /** 个人记忆元信息权威 seam（按调用者构造）；注入后读取面以 SQLite 为权威 join 干净 md。 */
  memoryMeta?(viewer: GraphViewer, memoryRoot?: string): MemoryMetaSeam | undefined
  /** 治理计数权威索引库路径；注入后读 SQLite kb_rule_governance，JSON 仅兼容回退。 */
  governanceIndexPath?: string
}

/** Result of one `memory_context` call. */
export interface MemoryContextToolResult {
  ok: true
  format: 'markdown' | 'json'
  rendered: string
  context: MemoryContextResult
  /** True when the user paused memory; only non-personal policy/redlines remain. */
  paused?: boolean
}

/** Per-graph guardian outcome. */
export interface MemoryGuardianGraphResult extends GuardianResult {
  graphId: string
}

/** Result of one `memory_guardian_run` call. */
export interface MemoryGuardianToolResult {
  ok: true
  userId: string
  runAt: string
  graphs: MemoryGuardianGraphResult[]
  totals: GuardianResult
  note?: string
}

const ZERO_GUARDIAN_RESULT: GuardianResult = {
  createdPending: 0,
  subscribed: 0,
  internalized: 0,
  rejectedRedline: 0,
  upstreamUpdates: 0,
  revoked: 0,
}

/**
 * Canonical output renderer shared by the tools: prefer the `rendered` text the
 * tool prepared (markdown or JSON), fall back to pretty JSON.
 */
const textOutput = {
  schema: { type: 'object', additionalProperties: true } as const,
  render: (_args: unknown, value: unknown) => {
    const record = value as { rendered?: unknown } | null
    const text = record !== null && typeof record?.rendered === 'string'
      ? record.rendered
      : JSON.stringify(value, null, 2)
    return [{ type: 'text' as const, text }]
  },
}

// The tool registry types a canonical result as `Record<string, JsonValue>`.
// The runtime memory results are plain JSON-shaped objects; `any` keeps their
// named interfaces (used by the Host and the tests) without an index signature.
const run = async (operation: () => Promise<Record<string, any>>): Promise<Record<string, any>> => {
  try {
    return await operation()
  } catch (error) {
    throw asKnowledgeToolError(error)
  }
}

/** Build the read-only memory search tool (primary name `memory_search`). */
function createMemoryContextTool(host: MemoryToolHost, name = 'memory_search'): ToolDefinition {
  return defineTool({
    name,
    description: 'Search the caller\'s memory. Returns the caller\'s own remembered preferences, lessons, '
      + 'facts, methods and recent episodic memory from the memory store, approved department/global shared memory '
      + 'published for the caller\'s department (privacy normal/private only), live proxies for subscribed '
      + 'department/global memory sources, and the caller\'s own internalized branches (marked stale/revoked when they '
      + 'diverged). Universal/general-must rules (strength=must) are already resident in AGENTS.md and are NOT '
      + 'returned by default; pass includeUniversal=true to include them (redline entries stay marked nonOverridable '
      + 'for compatibility). Superseded/archived entries are filtered out (status=active only). '
      + 'Permission-denied graphs are omitted and other '
      + 'users\' memory or other departments\' shared memory is never read. The caller reads its own agent memory '
      + 'namespace, plus any other agent namespaces explicitly granted to it with memoryAccess mode read or shared. '
      + 'With a query, recall is two-stage: '
      + 'hit scene summaries (id/title/cues/member count, ranked by cue relevance) plus keyword-hit entry snippets '
      + 'ranked by FTS/BM25 — scene member full text is never auto-expanded; read members in round 2 via '
      + 'memory_scenes(action=get, sceneId=...) or kg. Ordering is deterministic (universal must entries first when '
      + 'included, then scene summaries, then personal by relevance/type/recency); a scene boost never outranks a rule. '
      + 'Results are paginated: a small default '
      + 'limit with explicit total/has_more and next offset, so a large memory never overflows one call. '
      + 'When personal memory is paused, personal entries and internalized copies are omitted '
      + 'but department/global policy and shared memory still apply. Read-only: this tool never writes bindings '
      + 'or documents. Proactive-perception observations (主动感知/0N-* folders) are part of default recall '
      + '(strength=reference); when the proactive agent is disabled (proactive.enabled=false) they are excluded '
      + 'while ordinary memory is unaffected. include_globs/exclude_globs/dims narrow the entry file set '
      + '(SQLite GLOB on memory-root-relative paths; exclude wins over include∪dims).',
    parameters: {
      query: { type: 'string', description: 'Optional recall query. When set, personal memory is searched via FTS/BM25 (same engine as kb_search) and only matching entries are returned, ranked by relevance. Omit for the full paginated browse.' },
      includeUniversal: { type: 'boolean', description: 'Include universal/general-must (strength=must) policy entries. Default false: they are resident in AGENTS.md and excluded from default recall.' },
      include_globs: { type: 'array', items: { type: 'string' }, description: 'OR-hit entry file set (SQLite GLOB on memory-root-relative paths; * crosses /, ? one char, [abc] class). Restricts recall to matching files; omit = no restriction.' },
      exclude_globs: { type: 'array', items: { type: 'string' }, description: 'Excluded entry file set (same GLOB syntax); takes priority over include_globs/dims — a path hitting both is excluded.' },
      dims: { type: 'array', items: { type: 'number' }, description: 'Perception dimensions 1–9 (syntax sugar): each N expands to 主动感知/0N-* merged into the include set. Orthogonal to the 5 semantic types (9 dimensions describe the observation angle).' },
      format: { type: 'string', description: 'markdown (default) or json.' },
      limit: { type: 'number', description: 'Page size; default 20, max 200. Small default keeps one call bounded.' },
      offset: { type: 'number', description: 'Page start; default 0. Use the returned nextOffset to continue.' },
      maxChars: {
        type: 'number',
        description: 'Deprecated size hint; no longer truncates (oversized output is handled by the Host).',
      },
    },
    output: textOutput,
    execute: async (args: { query?: string; format?: string; maxChars?: number; limit?: number; offset?: number; includeUniversal?: boolean; include_globs?: unknown; exclude_globs?: unknown; dims?: unknown }, exec?: unknown) => run(async () => {
      const agentId = agentIdFromExecContext(exec)
      const resolvedViewer = await host.resolveCaller(agentId)
      // The calling agent id is explicit input from the session header; never
      // let a host that omitted it silently fall back to the legacy user tree.
      const viewer = agentId === undefined || resolvedViewer.agentId === agentId
        ? resolvedViewer
        : { ...resolvedViewer, agentId }
      const enabled = host.isMemoryEnabled === undefined ? true : await host.isMemoryEnabled(viewer)
      // 检索三参：dims 展开成 主动感知/0N-* 并入 include；exclude 优先。
      // 工具入参是真实边界：dims 越界/非整数即拒（明确合同），globs 只收非空字符串。
      const dims = Array.isArray(args.dims) ? args.dims : []
      for (const dim of dims) {
        if (typeof dim !== 'number' || !Number.isInteger(dim) || dim < 1 || dim > 9) {
          throw new KnowledgeToolError('invalid', 'dims must be integers 1–9 (perception dimensions)')
        }
      }
      const globStrings = (value: unknown): string[] => Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
        : []
      const includeGlobs = [...globStrings(args.include_globs), ...dims.map(dim => perceptionDimGlob(dim as number))]
      const excludeGlobs = globStrings(args.exclude_globs)
      // 总开关 off：主动感知条目退出召回（追加排除 glob）；普通记忆/日常召回不受影响。
      const proactiveEnabled = host.isProactiveEnabled === undefined ? true : await host.isProactiveEnabled(viewer)
      if (!proactiveEnabled) excludeGlobs.push(`${MEMORY_PERCEPTION_DIR}/*`)
      const allGraphs = await host.loadGraphs(viewer)
      // Shared memory is published by the department/global scope, not learned by
      // the user; pausing personal memory does not remove it (design §22.2 keeps
      // department/global policy while personal memory is off).
      // A shared-memory read failure must not hide department/global redlines or
      // the caller's own memory: fail soft to an empty shared set.
      const sharedGraphs = host.loadSharedGraphs === undefined
        ? []
        : await host.loadSharedGraphs(viewer).catch(() => [])
      // Pausing personal memory drops personal graphs, personal internalized
      // branches and the personal store root. Department/global subscriptions and
      // shared memory remain, so a redline still applies (design §22.2).
      const graphs = enabled
        ? [...allGraphs, ...sharedGraphs]
        : [
            ...allGraphs.filter(graph => {
              const scope = graph.manifest.scope ?? ''
              return scope !== 'personal' && !scope.startsWith('personal:')
            }),
            ...sharedGraphs,
          ]
      const personalMemoryRoot = enabled ? host.personalMemoryRoot?.(viewer) : undefined
      const memoryMeta = enabled ? host.memoryMeta?.(viewer, personalMemoryRoot) : undefined
      const extraMemoryRoots = enabled && host.extraMemoryRoots !== undefined
        ? (await host.extraMemoryRoots(viewer)).map(target => {
            const meta = host.memoryMeta?.(viewer, target.memoryRoot)
            return {
              agentId: target.agentId,
              memoryRoot: target.memoryRoot,
              ...(meta === undefined ? {} : { memoryMeta: meta }),
            }
          })
        : []
      const context = await resolveMemoryContext({
        viewer,
        usersRoot: host.usersRoot,
        userId: viewer.userId,
        graphs,
        ...(enabled ? {} : { paused: true }),
        ...(personalMemoryRoot === undefined ? {} : { personalMemoryRoot }),
        ...(extraMemoryRoots.length === 0 ? {} : { extraMemoryRoots }),
        ...(args.maxChars === undefined ? {} : { maxChars: args.maxChars }),
        ...(args.query === undefined ? {} : { query: args.query }),
        ...(host.searchPersonalMemory === undefined ? {} : { searchPersonalMemory: host.searchPersonalMemory }),
        ...(memoryMeta === undefined ? {} : { memoryMeta }),
        ...(host.governanceIndexPath === undefined ? {} : { governanceIndexPath: host.governanceIndexPath }),
        ...(includeGlobs.length === 0 ? {} : { includeGlobs }),
        ...(excludeGlobs.length === 0 ? {} : { excludeGlobs }),
      })
      // Universal (strength=must) rules are resident in AGENTS.md: default
      // recall returns reference/scene memory only; includeUniversal=true
      // pulls the must entries back (they keep their leading priority order).
      const includeUniversal = args.includeUniversal === true
      const visible = includeUniversal
        ? context.entries
        : context.entries.filter(entry => entry.strength !== 'must')
      // Paginate the ordered result: small default page + explicit total/has_more
      // so a large memory never overflows one call. With includeUniversal,
      // redlines lead every page.
      const total = visible.length
      const limit = Math.min(Math.max(Number.isInteger(args.limit) ? args.limit as number : 20, 1), 200)
      const offset = Math.max(Number.isInteger(args.offset) ? args.offset as number : 0, 0)
      const page = visible.slice(offset, offset + limit)
      const hasMore = offset + limit < total
      const paged = {
        ...context,
        entries: page,
        includeUniversal,
        charCount: page.reduce((sum, entry) => sum + entry.chars, 0),
        redlineCount: page.filter(entry => entry.nonOverridable).length,
        personalCount: page.filter(entry => entry.mode === 'personal').length,
        sharedCount: page.filter(entry => entry.mode === 'shared').length,
        // The policy marker follows the VISIBLE set: a must/redline entry that
        // default recall excludes (resident in AGENTS.md) does not print it.
        systemPolicy: visible.some(entry => entry.nonOverridable) ? SYSTEM_POLICY_MARKER : '',
        total,
        offset,
        limit,
        hasMore,
        ...(hasMore ? { nextOffset: offset + limit } : {}),
      }
      const format: 'markdown' | 'json' = args.format === 'json' ? 'json' : 'markdown'
      const pausedNote = enabled
        ? ''
        : 'Personal memory is paused. Personal memories are not used; department/global policy and redlines still apply.\n\n'
      const rendered = format === 'json'
        ? JSON.stringify({ ...paged, ...(enabled ? {} : { paused: true }) }, null, 2)
        : pausedNote + renderMemoryContextMarkdown(paged)
      return { ok: true as const, format, rendered, context: paged, ...(enabled ? {} : { paused: true }) }
    }),
  })
}

/** Build the manage-gated `memory_guardian_run` tool. */
function createMemoryGuardianRunTool(host: MemoryToolHost): ToolDefinition {
  return defineTool({
    name: 'memory_guardian_run',
    description: 'Run the personal memory guardian pass for the caller. It discovers new graph nodes/edges, resolves '
      + 'pending bindings, performs requested internalizations, refreshes sourceVersion/sourceCommit and revokes '
      + 'internalized branches whose source became redline. It writes only under the caller\'s bindings/memory root and '
      + 'only for graphs the caller may manage. Requires the kb:config:manage capability; the scheduled guardian job is '
      + 'the normal trigger, this tool is the manual operator path.',
    parameters: {},
    output: textOutput,
    execute: async (_args: {}, exec?: unknown) => run(async () => {
      const agentId = agentIdFromExecContext(exec)
      const resolvedViewer = await host.resolveCaller(agentId)
      const viewer = agentId === undefined || resolvedViewer.agentId === agentId
        ? resolvedViewer
        : { ...resolvedViewer, agentId }
      if (viewer.userId.trim() === '') {
        throw new KnowledgeToolError('unauthorized', 'an authenticated caller is required')
      }
      if (!await host.canManage(viewer)) {
        throw new KnowledgeToolError('forbidden', 'memory_guardian_run requires the kb:config:manage capability')
      }

      const graphs = await host.loadGraphs(viewer)
      const manageable = graphs.filter(graph => canManageGraph(viewer, graphScopeDescriptor(graph.manifest)))
      const runAt = new Date().toISOString()
      const results: MemoryGuardianGraphResult[] = []
      const totals: GuardianResult = { ...ZERO_GUARDIAN_RESULT }

      for (const graph of manageable) {
        const result = await runGuardianPass({
          graph,
          usersRoot: host.usersRoot,
          userIds: [viewer.userId],
          ...(viewer.departmentCode === undefined ? {} : { departmentCode: viewer.departmentCode }),
          now: runAt,
        })
        results.push({ graphId: graph.manifest.id, ...result })
        totals.createdPending += result.createdPending
        totals.subscribed += result.subscribed
        totals.internalized += result.internalized
        totals.rejectedRedline += result.rejectedRedline
        totals.upstreamUpdates += result.upstreamUpdates
        totals.revoked += result.revoked
      }

      const response: MemoryGuardianToolResult = {
        ok: true,
        userId: viewer.userId,
        runAt,
        graphs: results,
        totals,
      }
      if (manageable.length === 0) {
        response.note = 'no readable graph is manageable for this caller; nothing was run'
      }
      // The rendered text is JSON: operators want the exact counters.
      return { ...response, rendered: JSON.stringify(response, null, 2) }
    }),
  })
}

/**
 * Build both runtime memory tools.
 *
 * @param host - the injected caller/graph/root seam.
 * @returns Tool definitions for the disclosure coordinator.
 */
export function createMemoryTools(host: MemoryToolHost): ToolDefinition[] {
  return [createMemoryContextTool(host), createMemoryGuardianRunTool(host)]
}

/** Deprecated `memory_context` alias of `memory_search`, kept so existing prompts/skills keep working. */
export function createMemoryContextAlias(host: MemoryToolHost): ToolDefinition {
  return createMemoryContextTool(host, 'memory_context')
}
