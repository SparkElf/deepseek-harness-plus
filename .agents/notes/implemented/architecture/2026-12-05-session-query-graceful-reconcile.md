# Agent Note: Session search reconciles gracefully under a configured budget

Status: implemented

English | [中文](2026-12-05-session-query-graceful-reconcile.zh.md)

## Problem

`SqliteSessionQueryEngine._observeStable` accepts a corpus observation only when two consecutive `persistence.list()` snapshots are identical, retrying once and then failing with `SESSION_QUERY_PERSISTENCE_FAILED`. A deployment where agents write continuously never produces two identical snapshots: every active session's file revision moves between the two listings, and a historical-format artifact's revision carries a whole-corpus digest that moves whenever *any* session changes. The plus deployment (1289 stored sessions, several concurrent agents, two v2 artifacts) therefore failed every content search with "session history storage is unavailable" while the persistence layer itself was healthy. The deployment's home patch already declared `reconcileBudgetMs: 25000` expecting a bounded, graceful reconcile, but no shipped version implemented the field, so the loader silently stripped it.

## Decision

**`reconcileBudgetMs` is an optional positive safe-integer Config field that opts a deployment into graceful reconciliation.** When set, one observation pass is bounded by a wall-clock deadline: cold reads stop *starting* once the budget is spent (reads already in flight finish and commit per session), the confirming second listing is skipped when the budget is exhausted, and an observation that never stabilizes is accepted after its retry instead of refused. The accepted observation is per-session consistent — each cold read is pinned by its handle — and the revision check re-indexes whatever changed on the next search, so results may lag one revision but never block. A flapping persistence binding still refuses: that is a real service-topology fault, not corpus churn. When the field is unset the strict two-attempt stability contract is unchanged, and the existing hard-fail test still pins it.

**The same budget relaxes the continuation cursor's generation check.** `searchSessions` and `searchEvents` reconcile before every page, and the searching agent's own live session appends between pages, so the corpus generation always moves under load. With the budget set, a cursor whose generation moved is served from its offset against the freshly reconciled index instead of refused with `SESSION_QUERY_STALE_CURSOR`; the request fingerprint and engine instance still bind it, so a different request or a restarted engine still fails `SESSION_QUERY_INVALID_CURSOR`. Offset continuation over a changing corpus can shift a result by one revision, the same lag the observation contract already accepts. Unset keeps the stale-cursor refusal and its hard-fail test.

**The acceptance is logged, not silent.** The engine warns once per accepted unstable observation with the configured budget, and warns when it continues a stale cursor after reconcile, so an operator can see the degradation in the host log.

## Alternatives considered

**Exclude live-owned sessions from the stability comparison.** Rejected as insufficient: the historical-format corpus digest amplifies any write — including live-session appends — into every old artifact's revision, so the comparison still fails under load. It also weakens the cold-corpus consistency guarantee without addressing the root cause.

**Migrate or remove the two v2 artifacts to drop the corpus digest.** Rejected: it treats one deployment's data, not the mechanism; any continuously written corpus reproduces the failure without old artifacts.

**Always accept the last observation (no config gate).** Rejected: the strict contract is a deliberate upstream guarantee for deployments that want a fully consistent index before answering; an opt-in field keeps that contract available and makes the deployment's choice explicit in its patch layer.

## Consequences

**Search stays available under concurrent write load.** The plus deployment's home-patch `reconcileBudgetMs: 25000` now takes effect: the first search indexes the reachable corpus within the budget and answers; later searches skip unchanged revisions and stay fast. The cost is that a result can lag one revision behind a session that changed mid-observation; the next search converges.

**Paging survives the caller's own writes.** The model-facing `session_search` tool collects pages internally through `collectPages`; before the generation check relaxed, the caller's own live append between page one and page two made every multi-page search fail `SESSION_QUERY_STALE_CURSOR` twice and fall back to scanning the home tree. With the budget set the internal loop drains to `maxResults` instead.

**The field is a deployment contract, not a tunable default.** No default is shipped; a deployment that wants graceful search states the budget in its own patch layer, and the value is validated at load.

## Testing

`sqlite.spec.ts` pins both contracts: continuous mutation fails without the field and resolves with it; a listing that spends the budget defers the unindexed session and answers from the existing index; a flapping binding still refuses under the field; and the schema rejects non-positive and non-integer budgets. Paging tests pin the cursor extension: session paging drains across a live append and event paging drains across a target append under the budget, a different-request cursor still fails `SESSION_QUERY_INVALID_CURSOR` under the budget, and the existing strict tests still refuse a stale cursor when the field is unset.
