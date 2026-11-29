# Agent Note: MCP client projects structuredContent for the model

Status: implemented

English | [中文](2026-11-28-mcp-client-projects-structured-content.zh.md)

## Problem

Several MCP servers return a short human-readable summary in `content` and every identifier the caller needs in `structuredContent`. The computer-use driver is the clearest case: `get_browser_state` answers `bound target <id> with 12 tab(s)` in `content` while the session-scoped `tab_id` values and page refs exist only in `structuredContent`, and `get_window_state` carries `element_token` there. `createOutput().render()` projected only `extractText(result.content)`, so a model following the tool's own instructions could not obtain the identifiers the tool had just returned. Upstream discussions [#7788](https://github.com/deepseek-ai/deepseek-harness/discussions/7788) and [#8240](https://github.com/deepseek-ai/deepseek-harness/discussions/8240) record the same gap; the #8240 empty-content fallback does not cover it because the summary makes `content` non-empty.

## Decision

`createOutput().render()` keeps the existing content projection and appends `result.structuredContent` serialized as one JSON text block whenever the canonical result carries it. A payload longer than 64,000 serialized characters is replaced by one bounded omission diagnostic naming the tool and the limit. The canonical value, programmatic callers, and PTC callers are unchanged: only the ordinary model-facing projection gains the structured payload or its diagnostic.

## Alternatives considered

**Fall back only when `content` is empty (#8240).** Rejected because a summary-only `content` block is non-empty, so the computer-use tab and element identifiers would stay hidden.

**Replace the content projection with the structured JSON.** Rejected because it discards the server's human-readable summary and the existing image ordering guarantees.

**Project without a size bound.** Rejected because one oversized `structuredContent` payload would flood the conversation; the bound keeps a single result's cost predictable.

## Consequences

Tools whose useful identifiers live only in `structuredContent` become usable by the model without a second discovery call or a guess. A result that carries both a summary and structured content now costs the serialized payload on every call; the 64,000-character bound caps that cost and leaves the complete value available to programmatic and PTC callers.

## Verification

`vitest run packages/mcp/mcp-client/tests/mcp-client.spec.ts` passes 61 tests, including the new projection test (summary plus `{"windows":[{"window_id":42}]}`) and the oversized-payload diagnostic test. `tsc -b packages/mcp/mcp-client/tsconfig.json` passes.