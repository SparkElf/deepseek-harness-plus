/**
 * Locale-key selection for recorded tool failures whose model-facing message
 * carries internal English vocabulary. The collapsed error row leads with the
 * localized cause and hint; the expanded output keeps the recorded message,
 * the same split `web-row.tsx` uses for web_fetch transport failures.
 */
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { LocaleKeysOf } from '@deepseek-ai/dsh-client-ui-slots/client'

/** The failure-copy locale keys this model may select. */
export type ToolFailureKey = Extract<
  LocaleKeysOf<'conversation'>,
  `tool.sessionQuery.failure.${string}` | `tool.search.failure.${string}`
>

/** The five wire names registered by `dsh-tool-session-query` (`src/index.ts`). */
const SESSION_QUERY_TOOLS: ReadonlySet<string> = new Set([
  'session_search', 'session_event_search', 'session_trace', 'session_event_trace', 'session_event_read',
])

/**
 * Collapsed-row copy for the failure codes of the session-query service
 * boundary (`dsh-tool-session-query/src/service-boundary.ts`). The boundary
 * keeps its model-facing message in English for retry precision; this table
 * owns only the user-facing summary. The invalid-argument codes share one
 * copy because the user's next action is the same for all of them.
 */
const SESSION_QUERY_FAILURE_KEYS = {
  SESSION_QUERY_STALE_CURSOR: 'tool.sessionQuery.failure.staleCursor',
  SESSION_QUERY_INDEX_FAILED: 'tool.sessionQuery.failure.index',
  SESSION_QUERY_PERSISTENCE_FAILED: 'tool.sessionQuery.failure.storage',
  SESSION_QUERY_SEARCH_DISABLED: 'tool.sessionQuery.failure.disabled',
  SESSION_QUERY_SESSION_NOT_FOUND: 'tool.sessionQuery.failure.sessionNotFound',
  SESSION_QUERY_EVENT_NOT_FOUND: 'tool.sessionQuery.failure.eventNotFound',
  SESSION_QUERY_CORRUPT_SESSION: 'tool.sessionQuery.failure.corrupt',
  SESSION_QUERY_ABORTED: 'tool.sessionQuery.failure.aborted',
  SESSION_QUERY_INVALID_QUERY: 'tool.sessionQuery.failure.invalidArgs',
  SESSION_QUERY_INVALID_FILTER: 'tool.sessionQuery.failure.invalidArgs',
  SESSION_QUERY_INVALID_LIMIT: 'tool.sessionQuery.failure.invalidArgs',
  SESSION_QUERY_INVALID_CURSOR: 'tool.sessionQuery.failure.invalidArgs',
  SESSION_QUERY_INVALID_LINEAGE: 'tool.sessionQuery.failure.invalidArgs',
  SESSION_QUERY_INVALID_SURFACE: 'tool.sessionQuery.failure.invalidArgs',
  SESSION_QUERY_INVALID_WINDOW: 'tool.sessionQuery.failure.invalidArgs',
  SESSION_QUERY_TOOL_UNAUTHORIZED: 'tool.sessionQuery.failure.unauthorized',
  SESSION_QUERY_TOOL_FAILED: 'tool.sessionQuery.failure.generic',
} as const satisfies Record<string, ToolFailureKey>

/**
 * `TOOL_TIMEOUT` is owned by `dsh-tool-call-timeout-policy` (`src/index.ts`)
 * and reaches every tool that declares a deadline. Only the search tools
 * audited for user-facing copy get a localized timeout summary here; any
 * other tool keeps its recorded first line.
 */
const TIMEOUT_FAILURE_KEYS = {
  grep: 'tool.search.failure.timeout',
  glob: 'tool.search.failure.timeout',
  session_search: 'tool.sessionQuery.failure.timeout',
  session_event_search: 'tool.sessionQuery.failure.timeout',
} as const satisfies Record<string, ToolFailureKey>

/** One table lookup that keeps an unknown code on the recorded-first-line path. */
function keyOf<Key extends string>(table: Record<Key, ToolFailureKey>, code: string): ToolFailureKey | undefined {
  return Object.hasOwn(table, code) ? table[code as Key] : undefined
}

/**
 * Select the localized failure-summary key for a settled failed call.
 * @param toolName - wire tool name (dispatch-supplied).
 * @param block - preparing call, dispatched call, or settled result.
 * @returns the locale key, or undefined when the row keeps its recorded first line.
 */
export function toolFailureKey(toolName: string, block: ToolCallBlock): ToolFailureKey | undefined {
  if (!('kind' in block) || !block.isError) return undefined
  const code = block.error?.code
  if (code === undefined) return undefined
  if (code === 'TOOL_TIMEOUT') return keyOf(TIMEOUT_FAILURE_KEYS, toolName)
  return SESSION_QUERY_TOOLS.has(toolName) ? keyOf(SESSION_QUERY_FAILURE_KEYS, code) : undefined
}
