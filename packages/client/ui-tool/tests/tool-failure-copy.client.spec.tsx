// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDisclosure } from '@deepseek-ai/dsh-client-ui-chat/src/client/chat/use-disclosure.ts'
import { cleanup, fireEvent, render } from '@testing-library/react'
import type { StartedToolCall, ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { toolFailureKey } from '../src/client/tool/models/tool-failure-copy.ts'
import { DetailsRow } from '../src/client/tool/toolviews/details-row.tsx'
import { SearchRow } from '../src/client/tool/toolviews/search-row.tsx'

type SearchRowProps = Parameters<typeof SearchRow>[0]
type DetailsRowProps = Parameters<typeof DetailsRow>[0]

afterEach(cleanup)

const t: DetailsRowProps['t'] = makeTranslate(zh, commonZh)

const ARGS: Record<string, string> = {
  session_search: '{"query":"needle"}',
  session_event_search: '{"query":"needle"}',
  session_trace: '{}',
  session_event_trace: '{"seq":3}',
  session_event_read: '{"seq":3}',
  grep: '{"pattern":"foo","path":"src"}',
  glob: '{"pattern":"**/*.ts"}',
  bash: '{"command":"sleep 60","description":"wait"}',
}

/** A settled failed call as the session log records it: English model text plus the structured code. */
function failed(toolName: string, code: string, text: string, errorName = 'ToolError'): ToolResultNode {
  const argsRaw = ARGS[toolName] ?? '{}'
  return {
    kind: 'tool-result', seq: 10, time: 2_000, callId: 'c1',
    name: toolName, args: PartialArguments.fromText(argsRaw),
    call: { name: toolName, argsRaw }, callTime: 1_000,
    content: [{ type: 'text', text }], isError: true,
    error: { name: errorName, code }, meta: undefined, subCalls: [],
  }
}

function running(toolName: string): StartedToolCall {
  const argsRaw = ARGS[toolName] ?? '{}'
  return {
    phase: 'start', args: PartialArguments.fromText(argsRaw), callId: 'c1', name: toolName, argsRaw,
    turn: 1, step: 1, time: 1_000, subCalls: [],
  }
}

const rowProps = (block: StartedToolCall | ToolResultNode, toolName: string): SearchRowProps => ({
  useDisclosure, callId: 'c1', toolName, ...('kind' in block ? { phase: 'result' as const, block } : { phase: block.phase, block }), openFile: vi.fn(), t,
} as SearchRowProps)

const detailsProps = (block: StartedToolCall | ToolResultNode, toolName: string): DetailsRowProps => ({
  useDisclosure, callId: 'c1', toolName, ...('kind' in block ? { phase: 'result' as const, block } : { phase: block.phase, block }), openFile: vi.fn(), t,
} as DetailsRowProps)

/** The whole summary row is the expand toggle (ToolRow's unified interaction). */
const toggleRow = (view: { container: HTMLElement }) => {
  fireEvent.click(view.container.querySelector('[data-expandable]')!)
}

describe('toolFailureKey', () => {
  it.each([
    ['SESSION_QUERY_STALE_CURSOR', 'tool.sessionQuery.failure.staleCursor'],
    ['SESSION_QUERY_INDEX_FAILED', 'tool.sessionQuery.failure.index'],
    ['SESSION_QUERY_PERSISTENCE_FAILED', 'tool.sessionQuery.failure.storage'],
    ['SESSION_QUERY_SEARCH_DISABLED', 'tool.sessionQuery.failure.disabled'],
    ['SESSION_QUERY_SESSION_NOT_FOUND', 'tool.sessionQuery.failure.sessionNotFound'],
    ['SESSION_QUERY_EVENT_NOT_FOUND', 'tool.sessionQuery.failure.eventNotFound'],
    ['SESSION_QUERY_CORRUPT_SESSION', 'tool.sessionQuery.failure.corrupt'],
    ['SESSION_QUERY_ABORTED', 'tool.sessionQuery.failure.aborted'],
    ['SESSION_QUERY_INVALID_QUERY', 'tool.sessionQuery.failure.invalidArgs'],
    ['SESSION_QUERY_INVALID_FILTER', 'tool.sessionQuery.failure.invalidArgs'],
    ['SESSION_QUERY_INVALID_LIMIT', 'tool.sessionQuery.failure.invalidArgs'],
    ['SESSION_QUERY_INVALID_CURSOR', 'tool.sessionQuery.failure.invalidArgs'],
    ['SESSION_QUERY_INVALID_LINEAGE', 'tool.sessionQuery.failure.invalidArgs'],
    ['SESSION_QUERY_INVALID_SURFACE', 'tool.sessionQuery.failure.invalidArgs'],
    ['SESSION_QUERY_INVALID_WINDOW', 'tool.sessionQuery.failure.invalidArgs'],
    ['SESSION_QUERY_TOOL_UNAUTHORIZED', 'tool.sessionQuery.failure.unauthorized'],
    ['SESSION_QUERY_TOOL_FAILED', 'tool.sessionQuery.failure.generic'],
  ])('maps %s on a session-query tool to %s', (code, key) => {
    expect(toolFailureKey('session_search', failed('session_search', code, 'Error: x'))).toBe(key)
  })

  it.each(['session_event_search', 'session_trace', 'session_event_trace', 'session_event_read'])(
    'covers the whole session-query family on %s',
    (toolName) => {
      expect(toolFailureKey(toolName, failed(toolName, 'SESSION_QUERY_STALE_CURSOR', 'Error: x')))
        .toBe('tool.sessionQuery.failure.staleCursor')
    },
  )

  it.each([
    ['grep', 'tool.search.failure.timeout'],
    ['glob', 'tool.search.failure.timeout'],
    ['session_search', 'tool.sessionQuery.failure.timeout'],
    ['session_event_search', 'tool.sessionQuery.failure.timeout'],
  ])('maps TOOL_TIMEOUT on %s to %s', (toolName, key) => {
    expect(toolFailureKey(toolName, failed(toolName, 'TOOL_TIMEOUT', 'Error: tool call timed out after 30000ms', 'ToolTimeoutError'))).toBe(key)
  })

  it.each([
    ['bash', 'TOOL_TIMEOUT'],
    ['session_trace', 'TOOL_TIMEOUT'],
    ['web_fetch', 'SESSION_QUERY_STALE_CURSOR'],
    ['grep', 'SESSION_QUERY_STALE_CURSOR'],
    ['session_search', 'SOME_OTHER_CODE'],
  ])('keeps %s with %s on the recorded-first-line path', (toolName, code) => {
    expect(toolFailureKey(toolName, failed(toolName, code, 'Error: x'))).toBeUndefined()
  })

  it('selects nothing for a running call, a success, or a failure without a recorded code', () => {
    expect(toolFailureKey('session_search', running('session_search'))).toBeUndefined()
    expect(toolFailureKey('session_search', { ...failed('session_search', 'SESSION_QUERY_STALE_CURSOR', 'ok'), isError: false })).toBeUndefined()
    const { error: _error, ...withoutError } = failed('session_search', 'SESSION_QUERY_STALE_CURSOR', 'Error: x')
    expect(toolFailureKey('session_search', withoutError)).toBeUndefined()
  })
})

describe('SearchRow localized failure summary', () => {
  const timeoutText = 'Error: tool call timed out after 30000ms'

  it.each(['grep', 'glob'])('a %s timeout leads with the localized hint and keeps the detail in the output', (toolName) => {
    const view = render(<SearchRow {...rowProps(failed(toolName, 'TOOL_TIMEOUT', timeoutText, 'ToolTimeoutError'), toolName)} />)
    expect(view.getByText('搜索超时，请缩小关键词或路径范围后重试')).toBeTruthy()
    expect(view.queryByText(timeoutText)).toBeNull()
    toggleRow(view)
    expect(view.getByText(timeoutText)).toBeTruthy()
  })

  it('an unclassified search failure keeps the recorded first line', () => {
    const text = 'Error: grep: invalid regular expression'
    const view = render(<SearchRow {...rowProps(failed('grep', 'GREP_INVALID_PATTERN', text), 'grep')} />)
    expect(view.getByText(text)).toBeTruthy()
  })
})

// The session-query family is keyed to DetailsRow in production (detailsToolview),
// so the rendered-split assertions go through that row, not the generic fallback.
describe('DetailsRow localized failure summary', () => {
  const staleText = 'Error: session history changed while paging; retry the complete search call'

  it('a session_search stale cursor leads with the localized cause and keeps the detail in the output', () => {
    const view = render(<DetailsRow {...detailsProps(failed('session_search', 'SESSION_QUERY_STALE_CURSOR', staleText, 'SessionQueryError'), 'session_search')} />)
    expect(view.getByText('会话历史在搜索期间有更新，请重试完整搜索')).toBeTruthy()
    expect(view.queryByText(staleText)).toBeNull()
    toggleRow(view)
    expect(view.getByText(staleText)).toBeTruthy()
  })

  it.each([
    ['SESSION_QUERY_INDEX_FAILED', 'session search index is unavailable', '会话搜索索引暂不可用，请稍后重试'],
    ['SESSION_QUERY_PERSISTENCE_FAILED', 'session history storage is unavailable', '会话历史存储暂不可用，请稍后重试'],
    ['SESSION_QUERY_SEARCH_DISABLED', 'session search is disabled in this deployment', '当前部署未开启会话搜索'],
    ['SESSION_QUERY_SESSION_NOT_FOUND', 'session was not found', '未找到该会话，可能已被删除或不在当前工作区'],
    ['SESSION_QUERY_EVENT_NOT_FOUND', 'session event was not found', '未找到该会话事件'],
    ['SESSION_QUERY_CORRUPT_SESSION', 'session event history is corrupt', '会话记录已损坏，无法读取'],
    ['SESSION_QUERY_ABORTED', 'session query was cancelled', '会话查询已取消'],
    ['SESSION_QUERY_INVALID_QUERY', 'session query was rejected', '查询条件无效，请调整关键词或过滤条件后重试'],
    ['SESSION_QUERY_TOOL_UNAUTHORIZED', 'session target is outside the caller workspace', '目标会话不在当前工作区，无法访问'],
    ['SESSION_QUERY_TOOL_FAILED', 'session query operation failed', '会话查询失败，详情见输出'],
  ])('a %s failure leads with its localized summary', (code, detail, summary) => {
    const text = `Error: ${detail}`
    const view = render(<DetailsRow {...detailsProps(failed('session_event_search', code, text, 'SessionQueryError'), 'session_event_search')} />)
    expect(view.getByText(summary)).toBeTruthy()
    expect(view.queryByText(text)).toBeNull()
    toggleRow(view)
    expect(view.getByText(text)).toBeTruthy()
  })

  it('a session_search timeout leads with the session-search hint', () => {
    const text = 'Error: tool call timed out after 30000ms'
    const view = render(<DetailsRow {...detailsProps(failed('session_search', 'TOOL_TIMEOUT', text, 'ToolTimeoutError'), 'session_search')} />)
    expect(view.getByText('会话搜索超时，请缩小关键词或时间范围后重试')).toBeTruthy()
    expect(view.queryByText(text)).toBeNull()
  })

  it('a job_kill timeout outside the audited scope keeps the recorded first line', () => {
    const text = 'Error: tool call timed out after 30000ms'
    const view = render(<DetailsRow {...detailsProps(failed('job_kill', 'TOOL_TIMEOUT', text, 'ToolTimeoutError'), 'job_kill')} />)
    expect(view.getByText(text)).toBeTruthy()
  })

  it('an unclassified session-query failure keeps the recorded first line', () => {
    const text = 'Error: something unexpected'
    const view = render(<DetailsRow {...detailsProps(failed('session_search', 'SOME_OTHER_CODE', text), 'session_search')} />)
    expect(view.getByText(text)).toBeTruthy()
  })
})
