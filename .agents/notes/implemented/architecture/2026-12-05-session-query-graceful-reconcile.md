# Agent Note: Session search reconciles gracefully under a configured budget

Status: implemented

English | [中文](2026-12-05-session-query-graceful-reconcile.zh.md)

## Problem

`SqliteSessionQueryEngine._observeStable` accepts a corpus observation only when two consecutive `persistence.list()` snapshots are identical, retrying once and then failing with `SESSION_QUERY_PERSISTENCE_FAILED`. A deployment where agents write continuously never produces two identical snapshots: every active session's file revision moves between the two listings, and a historical-format artifact's revision carries a whole-corpus digest that moves whenever *any* session changes. The plus deployment (1289 stored sessions, several concurrent agents, two v2 artifacts) therefore failed every content search with "session history storage is unavailable" while the persistence layer itself was healthy. The deployment's home patch already declared `reconcileBudgetMs: 25000` expecting a bounded, graceful reconcile, but no shipped version implemented the field, so the loader silently stripped it.

## Decision

**`reconcileBudgetMs` is an optional positive safe-integer Config field that opts a deployment into graceful reconciliation.** When set, one observation pass is bounded by a wall-clock deadline: cold reads stop *starting* once the budget is spent (reads already in flight finish and commit per session), the confirming second listing is skipped when the budget is exhausted, and an observation that never stabilizes is accepted after its retry instead of refused. The accepted observation is per-session consistent — each cold read is pinned by its handle — and the revision check re-indexes whatever changed on the next search, so results may lag one revision but never block. A flapping persistence binding still refuses: that is a real service-topology fault, not corpus churn. When the field is unset the strict two-attempt stability contract is unchanged, and the existing hard-fail test still pins it.

**The acceptance is logged, not silent.** The engine warns once per accepted unstable observation with the configured budget, so an operator can see the degradation in the host log.

## Alternatives considered

**Exclude live-owned sessions from the stability comparison.** Rejected as insufficient: the historical-format corpus digest amplifies any write — including live-session appends — into every old artifact's revision, so the comparison still fails under load. It also weakens the cold-corpus consistency guarantee without addressing the root cause.

**Migrate or remove the two v2 artifacts to drop the corpus digest.** Rejected: it treats one deployment's data, not the mechanism; any continuously written corpus reproduces the failure without old artifacts.

**Always accept the last observation (no config gate).** Rejected: the strict contract is a deliberate upstream guarantee for deployments that want a fully consistent index before answering; an opt-in field keeps that contract available and makes the deployment's choice explicit in its patch layer.

## Consequences

**Search stays available under concurrent write load.** The plus deployment's home-patch `reconcileBudgetMs: 25000` now takes effect: the first search indexes the reachable corpus within the budget and answers; later searches skip unchanged revisions and stay fast. The cost is that a result can lag one revision behind a session that changed mid-observation; the next search converges.

**The field is a deployment contract, not a tunable default.** No default is shipped; a deployment that wants graceful search states the budget in its own patch layer, and the value is validated at load.

## Testing

`sqlite.spec.ts` pins both contracts: continuous mutation fails without the field and resolves with it; a listing that spends the budget defers the unindexed session and answers from the existing index; a flapping binding still refuses under the field; and the schema rejects non-positive and non-integer budgets.