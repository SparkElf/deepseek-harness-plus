# Agent Note: Restore remaining session-search reliability and Plus config optimizations into patches

Status: implemented

English | [中文](2026-12-14-restore-session-search-plus-patches.zh.md)

## Problem

An initial RC1 re-port restored async validation, worker decode offload for `requireStoredLog`, async document extraction, CJK tokenization, and additive `v9 -> v10` title migration. However, comparing git history against `origin/master` showed several companion session-search and Plus optimizations were still missing or incomplete in source and `packages/bundle/plus/`:

- `packages/bundle/plus/README.md` (`README.zh.md`) and `docs/config-catalog.md` (`config-catalog.zh.md`) did not yet document the `reconcileBudgetMs: 25000` Plus bundle setting added alongside `cordis.patch.yml` or the restored `maxIndexSessionBytes` option.
- `SqliteSessionQueryEngine` still lacked `_reconcileBestEffort` (in-flight `AbortController` budget interruption with degraded `warning` reporting), optional `maxIndexSessionBytes`, SQLite-side `instr`/`substr` bounded `snippet_text` windowing (avoiding materializing giant `highlight()` strings onto the JS heap), single-transaction per-session commits clearing `entry.loaded` (avoiding the duplicate second insert in `_reconcile`), `SessionPersistenceCorruptionError` skip-and-warn handling via `isUnreadableSessionLog`, live-aware `samePersistenceSnapshots(..., liveNow)`, and `'null'` untitled backfill markers in `readTitleSnapshots`.
- `tool-session-query` lacked `MAX_STALE_CURSOR_RETRIES` (`2`), `limit: Math.min(maxResults, 100)`, and `warning` propagation/rendering.
- `JsonlSessionPersistence.readStoredLog` still decoded >8 MiB logs synchronously on the host thread instead of sharing the worker offload path via `requireStoredLog` delegation, and `migration-verifier.ts` duplicated worker lifecycle wiring.

## Decision

Complete the restoration on top of the existing `dshPlus.patchSet` structure and extend the regression inventory so no part of the stack can drift across future `dsh base` upgrades:

1. **Deduplicated validation and unified >8 MiB worker offload (`session-persistence`, `session-persistence-jsonl`)**:
   - Consolidate sync and async stored-event checks in `storage-contract.ts`, consolidate worker execution via `runWorkerTask` in `migration-verifier.ts`, and move `WORKER_DECODE_THRESHOLD_BYTES` (`8 MiB`) worker offload into `readStoredLog()` with `requireStoredLog()` delegating current-generation reads through it.
   - Skip redundant `setImmediate` yields when an event array ends on a 256-event boundary and cover `kind: 'decode'` in `built-migration-worker.e2e.ts`.

2. **Bounded SQLite reconciliation, memory caps, and warning surface (`session-query`, `session-query-sqlite`)**:
   - Add `warning?: string` to `SessionSearchPage<T>`.
   - Restore `_reconcileBestEffort` with bounded `MAX_RECONCILE_BUDGET_MS` timer abort, single atomic per-session `_commitPersistedSession` (256-doc batch yields + rollback), `isUnreadableSessionLog` skip-and-warn, `maxIndexSessionBytes`, live-aware `samePersistenceSnapshots(..., liveNow)`, relevance-then-recency ranking (`match_count DESC, time DESC, document_length ASC`), SQLite `instr`/`substr` `snippet_text` cropping, and `'null'` untitled markers in `readTitleSnapshots`.
   - Keep `reconcileBudgetMs` optional (`undefined` default) in the engine library (paired with `reconcileBudgetMs: 25000` configured in [the Plus Cordis patch](../../../../packages/bundle/plus/cordis.patch.yml)) and document the setting in [the Plus bundle README](../../../../packages/bundle/plus/README.md) and `docs/config-catalog.md`.

3. **Tool paging cap, stale-cursor retry, and warning output (`tool-session-query`)**:
   - Restore `collectPagesWithStaleRetry` (`MAX_STALE_CURSOR_RETRIES = 2`), `Math.min(maxResults, 100)` page bounds, and `warning` rendering in session and event results.

4. **Patch solidification and inventory pinning (`packages/bundle/plus`)**:
   - Regenerate `session-query-worker-cold-read-offload.patch`, `session-query-async-document-build.patch`, `session-query-sqlite-cjk-async-title.patch`, and `tool-session-query-plus.patch` against `dshPlus.patchSet` ordering so sequential apply from `dsh-v0.3.0-rc.1` reproduces the entire stack byte-for-byte.
   - Expand `session-query-optimization-inventory.spec.ts` to pin `_reconcileBestEffort`, `maxIndexSessionBytes`, `snippet_text`, `isUnreadableSessionLog`, `warning?: string`, `collectPagesWithStaleRetry`, and `reconcileBudgetMs: 25000` in `cordis.patch.yml`.

## Alternatives considered

- **Add separate fine-grained `.patch` files alongside the existing three session-query patches**: Rejected because multiple patches mutating adjacent lines of `src/index.ts` and README files create unnecessary hunk ordering fragility; updating the existing four package patches preserves the clean `203`-entry `dshPlus.patchSet` layout without conflicts.
- **Force `reconcileBudgetMs: 25000` inside `SqliteSessionQueryEngine.Config` defaults**: Rejected to preserve existing strict error propagation for non-Plus callers; leaving it in `cordis.patch.yml` isolates deployment policy cleanly.

## Consequences

- Plus builds deployed on large multi-hundred-MB session histories retain all search stability, bounded heap snippets, event-loop responsiveness, stale-cursor retries, and `25000ms` reconciliation budgets across future `dsh base` upgrades.
- Future upstream adoption allows retiring each corresponding patch entry cleanly via its `retireWhen` note.

## Testing

- Package suites across all five modified packages pass with 100% per-file coverage on every modified file (`storage-contract.ts`, `generation.ts`, `migration-verifier.ts`, `schema.ts`, `query.ts`, `index.ts`, `operations.ts`, `presentation.ts`, plus `session-query/src/documents.ts`).
- Host library compilation and `built-migration-worker.e2e.ts` pass against the bundled CommonJS `worker.cjs` for both verification and `kind: 'decode'`.
- Applying all `203` `dsh-source` entries in `dshPlus.patchSet` sequentially onto a detached `dsh-v0.3.0-rc.1` checkout reproduces all five customized packages cleanly, and `session-query-optimization-inventory.spec.ts` plus `verify:plus-governance` verify patch completeness and bundle integrity.

## Related

- [Session search bounded observation](2026-11-30-session-search-bounded-observation.md) — original design rationale for streaming fingerprints, CJK recall, yielding indexing, and skip-and-warn.
- [Session query I/O storm re-port](2026-12-14-session-query-io-storm-re-port.md) — prior re-port of worker offload, async extraction, CJK recall, and `v9 -> v10` schema migration.
- [Session query graceful reconcile](../architecture/2026-12-05-session-query-graceful-reconcile.md) — opt-in `reconcileBudgetMs` degradation and continuation semantics.
- [RC1 base upgrade clean refork](../process/2026-12-13-base-upgrade-030rc1-clean-refork.md) — `dshPlus.patchSet` materialization baseline.
