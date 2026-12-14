/**
 * Tool operation orchestration over session-query service capabilities.
 *
 * @module @deepseek-ai/dsh-tool-session-query/operations
 */

import type { Context } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionId } from '@deepseek-ai/dsh-session'
import {
  SessionQueryError,
  type SessionEventSearchPage,
  type SessionEventSurface,
  type SessionRecord,
  type SessionResultFilter,
  type SessionSearchCursor,
} from '@deepseek-ai/dsh-session-query'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { toolInput } from './input.ts'
import { presentation } from './presentation.ts'
import { serviceBoundary } from './service-boundary.ts'
import { workspaceAccess } from './workspace-access.ts'

type SessionSearchArgs = Parameters<typeof toolInput.buildSessionFilters>[0]

interface EventSearchArgs {
  session_id?: string
  query: string
  seq_from?: number
  seq_to?: number
  time_from?: string
  time_to?: string
  event_types?: string[]
  surfaces?: SessionEventSurface[]
}

interface SessionTargetArgs {
  session_id?: string
}

interface EventTargetArgs extends SessionTargetArgs {
  seq: number
}

interface EventReadArgs extends EventTargetArgs {
  before?: number
  after?: number
}

interface SearchCollection<T> {
  readonly items: T[]
  readonly capped: boolean
  readonly warning?: string | undefined
}

async function executeSessionSearch(
  ctx: Context,
  args: SessionSearchArgs,
  exec: ToolRunContext,
  maxResults: number,
): Promise<string> {
  if (args.query === undefined) return executeRecentSessions(ctx, args, exec, maxResults)
  const caller = workspaceAccess.callerOf(exec, ctx)
  const cwd = caller.header.cwd
  if (cwd === undefined) {
    throw new HarnessError(
      'cross-session search is unavailable because the caller session has no workspace',
      'SESSION_QUERY_TOOL_UNAUTHORIZED',
    )
  }
  const query = toolInput.normalizeQuery(args.query)
  const sessionFilters = toolInput.buildSessionFilters(args)
  const eventFilters = toolInput.buildEventFilters({
    seqFrom: args.event_seq_from,
    seqTo: args.event_seq_to,
    timeFrom: args.event_time_from,
    timeTo: args.event_time_to,
    eventTypes: args.event_types,
    surfaces: args.event_surfaces,
  })
  if (!await pushAuthorizedParentFilter(ctx, caller, args, sessionFilters, exec.signal)) {
    return presentation.formatEmptySessionSearch()
  }
  sessionFilters.push({ kind: 'cwd', values: [cwd] })
  // An active caller or background subagent can bump the corpus generation between
  // pages while collectPages advances an internal cursor; retry from scratch up to
  // two extra times before surfacing SESSION_QUERY_STALE_CURSOR.
  const collected = await collectPagesWithStaleRetry(
    maxResults,
    exec.signal,
    cursor => serviceBoundary.call(ctx, exec.signal, 'session search', () =>
      ctx.sessionQuery.searchSessions({
        query,
        sessionFilters,
        eventFilters,
        // Fetch the whole result bound in one reconcile instead of one reconcile per
        // 20-row page; the provider caps a page at its maxLimit (100).
        limit: Math.min(maxResults, 100),
        ...cursor === undefined ? {} : { cursor },
      }, { signal: exec.signal })),
    hit => hit.header.id !== caller.id && workspaceAccess.recordAuthorized(hit, caller),
  )

  const parentIds = collected.items
    .map(hit => hit.header.parentSession)
    .filter((id): id is SessionId => id !== undefined)
  const authorizedParents = await workspaceAccess.authorizeSessionIds(ctx, caller, parentIds, exec.signal)
  const titles = await workspaceAccess.readTitles(
    ctx,
    caller,
    collected.items.map(hit => hit.header.id),
    exec.signal,
  )
  return presentation.formatSessionSearch(collected, titles, authorizedParents)
}

/** Default number of recent sessions returned when `session_search` omits the query. */
const DEFAULT_RECENT_SESSIONS = 20
/** Default creation-time window for the query-less recent-sessions mode: the last seven days. */
const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000

/**
 * List the most recent authorized sessions by creation time when no query is given.
 * The window defaults to the last seven days and is overridable per bound; `limit`
 * (default 20) caps the newest-first result, bounded by the deployment result cap.
 */
async function executeRecentSessions(
  ctx: Context,
  args: SessionSearchArgs,
  exec: ToolRunContext,
  maxResults: number,
): Promise<string> {
  const caller = workspaceAccess.callerOf(exec, ctx)
  const cwd = caller.header.cwd
  if (cwd === undefined) {
    throw new HarnessError(
      'cross-session search is unavailable because the caller session has no workspace',
      'SESSION_QUERY_TOOL_UNAUTHORIZED',
    )
  }
  const limit = resolveRecentLimit(args.limit, maxResults)
  const now = Date.now()
  const sessionFilters = toolInput.buildSessionFilters({
    ...args,
    created_at_from: args.created_at_from ?? new Date(now - RECENT_WINDOW_MS).toISOString(),
    created_at_to: args.created_at_to ?? new Date(now).toISOString(),
  })
  if (!await pushAuthorizedParentFilter(ctx, caller, args, sessionFilters, exec.signal)) {
    return presentation.formatEmptySessionSearch()
  }
  sessionFilters.push({ kind: 'cwd', values: [cwd] })
  const records = await serviceBoundary.call(ctx, exec.signal, 'recent sessions', () =>
    ctx.sessionQuery.filterSessions(sessionFilters, exec.signal))
  const visible = records.filter(record => record.header.id !== caller.id && workspaceAccess.recordAuthorized(record, caller))
  const items = visible.slice(0, limit)
  const parentIds = items
    .map(record => record.header.parentSession)
    .filter((id): id is SessionId => id !== undefined)
  const authorizedParents = await workspaceAccess.authorizeSessionIds(ctx, caller, parentIds, exec.signal)
  const titles = await workspaceAccess.readTitles(ctx, caller, items.map(record => record.header.id), exec.signal)
  return presentation.formatRecentSessions({ items, capped: visible.length > limit }, titles, authorizedParents)
}

/** Validate and bound the model-supplied recent-sessions limit; default 20, never above the deployment cap. */
function resolveRecentLimit(value: number | undefined, maxResults: number): number {
  if (value === undefined) return Math.min(DEFAULT_RECENT_SESSIONS, maxResults)
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new SessionQueryError('limit must be a positive safe integer', 'SESSION_QUERY_INVALID_LIMIT')
  }
  return Math.min(value, maxResults)
}

/**
 * Append the authorized parent filter shared by both search modes. Returns false when
 * the caller requested parents but none is authorized, so the operation answers empty.
 */
async function pushAuthorizedParentFilter(
  ctx: Context,
  caller: ReturnType<typeof workspaceAccess.callerOf>,
  args: { parent_session_ids?: string[]; include_root_sessions?: boolean },
  sessionFilters: SessionResultFilter[],
  signal: AbortSignal,
): Promise<boolean> {
  const requestedParentIds = toolInput.materializeParentSessionIds(args.parent_session_ids)
  if (requestedParentIds === undefined && args.include_root_sessions !== true) return true
  const authorizedParentIds = requestedParentIds === undefined
    ? new Set<SessionId>()
    : await workspaceAccess.authorizeSessionIds(ctx, caller, requestedParentIds, signal)
  const parentValues: Array<SessionId | null> = requestedParentIds
    ?.filter(id => authorizedParentIds.has(id)) ?? []
  if (args.include_root_sessions === true) parentValues.push(null)
  if (parentValues.length === 0) return false
  sessionFilters.push({ kind: 'parent', values: parentValues })
  return true
}

async function executeEventSearch(
  ctx: Context,
  args: EventSearchArgs,
  exec: ToolRunContext,
  maxResults: number,
): Promise<string> {
  const caller = workspaceAccess.callerOf(exec, ctx)
  const sessionId = workspaceAccess.targetId(args, caller)
  await workspaceAccess.authorizeTarget(ctx, caller, sessionId, exec.signal)
  const query = toolInput.normalizeQuery(args.query)
  const range = toolInput.sequenceRange(args.seq_from, args.seq_to)
  if (sessionId === caller.id) {
    const stepStartSeq = caller.boundary.lastStepStartSeq
    // `null` (no step started yet) caps the range to a degenerate `to` the
    // filter validation rejects — the loop never runs tools outside a step.
    range.to = Math.min(range.to ?? Number.MAX_SAFE_INTEGER, (stepStartSeq ?? 0) - 1)
  }
  const title = await workspaceAccess.readTitle(ctx, caller, sessionId, exec.signal)
  if (range.from !== undefined && range.to !== undefined && range.from > range.to) {
    return presentation.formatEventSearch(sessionId, title, { items: [], capped: false })
  }
  const filters = toolInput.buildEventFilters({
    seqFrom: range.from,
    seqTo: range.to,
    timeFrom: args.time_from,
    timeTo: args.time_to,
    eventTypes: args.event_types,
    surfaces: args.surfaces,
  })
  const collected = await collectPagesWithStaleRetry(
    maxResults,
    exec.signal,
    async (cursor): Promise<SessionEventSearchPage> => {
      const page = await serviceBoundary.call(ctx, exec.signal, 'event search', () =>
        ctx.sessionQuery.searchEvents({
          sessionId,
          query,
          filters,
          limit: Math.min(maxResults, 100),
          ...cursor === undefined ? {} : { cursor },
        }, { signal: exec.signal }))
      workspaceAccess.assertObservedTargetAuthorized(caller, sessionId, page.session)
      return page
    },
    () => true,
  )
  return presentation.formatEventSearch(sessionId, title, collected)
}

async function executeSessionTrace(
  ctx: Context,
  args: SessionTargetArgs,
  exec: ToolRunContext,
): Promise<string> {
  const caller = workspaceAccess.callerOf(exec, ctx)
  const sessionId = workspaceAccess.targetId(args, caller)
  await workspaceAccess.authorizeTarget(ctx, caller, sessionId, exec.signal)
  const trace = await serviceBoundary.call(ctx, exec.signal, 'session lineage trace', () =>
    ctx.sessionQuery.traceSession(sessionId, exec.signal))
  workspaceAccess.assertObservedTargetAuthorized(caller, sessionId, trace.target.header)

  const ancestors: SessionRecord[] = []
  let ancestorBoundary = false
  for (const ancestor of trace.ancestors) {
    if (!workspaceAccess.recordAuthorized(ancestor, caller)) {
      ancestorBoundary = true
      break
    }
    ancestors.push(ancestor)
  }
  if (ancestors.length === trace.ancestors.length && !trace.complete) ancestorBoundary = true
  const descendants = workspaceAccess.authorizeDescendants(trace.descendants, caller)
  const visibleIds = [
    trace.target.header.id,
    ...ancestors.map(record => record.header.id),
    ...workspaceAccess.descendantIds(descendants),
  ]
  const titles = await workspaceAccess.readTitles(ctx, caller, visibleIds, exec.signal)
  return presentation.formatSessionTrace(trace, ancestors, ancestorBoundary, descendants, titles)
}

async function executeEventTrace(
  ctx: Context,
  args: EventTargetArgs,
  exec: ToolRunContext,
): Promise<string> {
  toolInput.assertNonNegativeSafeInteger('seq', args.seq)
  const seq = SessionSeq(args.seq)
  const caller = workspaceAccess.callerOf(exec, ctx)
  const sessionId = workspaceAccess.targetId(args, caller)
  await workspaceAccess.authorizeTarget(ctx, caller, sessionId, exec.signal)
  const trace = await serviceBoundary.call(ctx, exec.signal, 'event trace', () =>
    ctx.sessionQuery.traceEvent({ sessionId, seq }, exec.signal))
  workspaceAccess.assertObservedTargetAuthorized(caller, sessionId, trace.session)
  const title = await workspaceAccess.readTitle(ctx, caller, sessionId, exec.signal)
  return presentation.formatEventTrace(sessionId, title, trace)
}

async function executeEventRead(
  ctx: Context,
  args: EventReadArgs,
  exec: ToolRunContext,
): Promise<string> {
  toolInput.assertNonNegativeSafeInteger('seq', args.seq)
  const seq = SessionSeq(args.seq)
  if (args.before !== undefined) toolInput.assertNonNegativeSafeInteger('before', args.before)
  if (args.after !== undefined) toolInput.assertNonNegativeSafeInteger('after', args.after)
  const caller = workspaceAccess.callerOf(exec, ctx)
  const sessionId = workspaceAccess.targetId(args, caller)
  await workspaceAccess.authorizeTarget(ctx, caller, sessionId, exec.signal)
  const window = await serviceBoundary.call(ctx, exec.signal, 'event read', () =>
    ctx.sessionQuery.readEvent({
      sessionId,
      seq,
      ...args.before === undefined ? {} : { before: args.before },
      ...args.after === undefined ? {} : { after: args.after },
    }, exec.signal))
  workspaceAccess.assertObservedTargetAuthorized(caller, sessionId, window.session)
  const title = await workspaceAccess.readTitle(ctx, caller, sessionId, exec.signal)
  return presentation.formatEventRead(sessionId, title, window)
}

const MAX_STALE_CURSOR_RETRIES = 2

type SearchPageRequest<T> = (cursor?: SessionSearchCursor) => Promise<{
  readonly items: readonly T[]
  readonly nextCursor?: SessionSearchCursor
  readonly warning?: string | undefined
}>

async function collectPagesWithStaleRetry<T>(
  maxResults: number,
  signal: AbortSignal,
  request: SearchPageRequest<T>,
  accept: (item: T) => boolean,
): Promise<SearchCollection<T>> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await collectPages(maxResults, signal, request, accept)
    } catch (error) {
      if (error instanceof SessionQueryError && error.code === 'SESSION_QUERY_STALE_CURSOR' && attempt < MAX_STALE_CURSOR_RETRIES) {
        continue
      }
      throw error
    }
  }
}

async function collectPages<T>(
  maxResults: number,
  signal: AbortSignal,
  request: SearchPageRequest<T>,
  accept: (item: T) => boolean,
): Promise<SearchCollection<T>> {
  const items: T[] = []
  const seen = new Set<SessionSearchCursor>()
  let cursor: SessionSearchCursor | undefined
  let warning: string | undefined
  while (true) {
    signal.throwIfAborted()
    const page = await request(cursor)
    signal.throwIfAborted()
    warning ??= page.warning
    for (const item of page.items) {
      if (!accept(item)) continue
      if (items.length === maxResults) {
        return { items, capped: true, warning }
      }
      items.push(item)
    }
    if (page.nextCursor === undefined) return { items, capped: false, warning }
    if (seen.has(page.nextCursor)) {
      throw new SessionQueryError(
        'session-search provider repeated a continuation cursor',
        'SESSION_QUERY_INVALID_CURSOR',
      )
    }
    seen.add(page.nextCursor)
    cursor = page.nextCursor
  }
}

/** Five model-facing session-query operation implementations. */
export const operations = {
  executeSessionSearch,
  executeEventSearch,
  executeSessionTrace,
  executeEventTrace,
  executeEventRead,
}
