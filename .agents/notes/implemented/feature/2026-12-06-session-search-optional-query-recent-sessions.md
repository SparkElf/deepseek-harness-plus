# Agent Note: session_search lists recent sessions when the query is omitted

Status: implemented

English | [中文](2026-12-06-session-search-optional-query-recent-sessions.zh.md)

## Problem

`session_search` required a full-text query. To answer "what did we do recently", the super assistant had to invent a keyword, and a weak keyword (`的`) produced a degenerate match. Recency is a creation-time question, not a full-text one; forcing a keyword made the common recent-work review awkward and pushed the model toward trivial queries.

## Decision

**`session_search`'s `query` is optional. Omitting it lists the most recent authorized sessions by creation time instead of searching.** The query-less mode calls `ctx.sessionQuery.filterSessions` (newest-first records, no full-text ranking) with a creation-time window that defaults to the last seven days and is overridable per bound by `created_at_from`/`created_at_to`, the caller's `cwd` filter, and the same authorized parent filter the search mode uses. It excludes the caller session, keeps only workspace-authorized records, and returns at most `limit` (default 20, never above the deployment `maxSearchResults`). The result lists each session's id, title, creation time, parent, and availability — no best-match excerpt, because there is no query.

**A new model-facing `limit` parameter bounds only the query-less mode.** It defaults to 20, must be a positive safe integer (`SESSION_QUERY_INVALID_LIMIT` otherwise), and is capped by the deployment result bound. When a query is provided, `limit` is ignored and the full-text path keeps its existing cursor-free `maxSearchResults` cap. This is the one model-controlled size the tool exposes; cursors, offsets, and page sizes stay absent.

**The degenerate-query guard applies only when a query is provided.** Omitting the query never triggers it; providing a trivial one still fails fast (see the [degenerate-query guard note](../bug-fix/2026-12-06-session-search-degenerate-query-guard.md)).

## Alternatives considered

**Keep the query required and add a separate recent-sessions tool.** Rejected: it splits one model intent ("review recent work") across two tools and adds schema surface; an optional query on the existing tool keeps the contract unified and the description tells the model when to omit it.

**Reuse the full-text engine with an empty query.** Rejected: an empty query is exactly the degenerate case the guard refuses, and full-text ranking is meaningless without terms. `filterSessions` is the provider-independent metadata path built for this.

**Default the window only when both bounds are omitted.** Rejected in favor of defaulting each omitted bound (from → now − 7d, to → now), so a caller supplying one bound still gets a sensible window rather than an open-ended scan.

## Consequences

**Recent-work review needs no keyword.** The model omits the query and gets the newest sessions in the last seven days, adjustable by time range and `limit`. The description and prompt section state that a pure time range is enough. The cost is one model-controlled size parameter (`limit`) on the query-less mode, bounded by the deployment cap; the query mode's cursor-free contract is unchanged.

## Testing

`tool-session-query.spec.ts` pins the query-less mode: with no query it lists recent sessions newest-first inside the default seven-day window, excludes older and cross-workspace sessions and the caller, and renders the `Recent sessions` call card; `limit` caps the result and reports the cap; an explicit `created_at_from`/`created_at_to` range is respected; `limit: 0` fails `SESSION_QUERY_INVALID_LIMIT`; omitting the query does not trigger the query guard; and `limit` is ignored when a query is provided. The registration test now expects a `limit` property and no `cursor`/`cwd`.
