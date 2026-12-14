# Agent Note: Re-port the session-query performance optimizations the re-fork silently dropped

Status: implemented

English | [中文](2026-12-14-session-query-io-storm-re-port.zh.md)

## Problem

The 0.2.3 re-fork close-out (#478) aligned the repository source to the official base and silently deleted five session-query performance optimizations that had shipped in the 0.2.9-alpha.124 release. They lived only in bare source and were never registered in the Plus patch set, so the next materialization from official source rebuilt without them. On 2026-12-14 the plus deployment (a 3.6 GB `session-query.sqlite` derived index) reproduced the IO storm the optimizations existed to prevent: the whole-corpus cold read ran synchronously on the main thread, reading ~245 GB and writing ~25.8 GB, driving load to 108 and search response to 5.2 s while every other request starved.

## Decision

**Re-port the five lost optimizations by rewrite into the 0.3.0-rc.1 structure, and register each as a Plus patch-set entry so a future re-fork or base upgrade cannot silently drop them again.** The frozen `session-fix-src-126` snapshot (written for 0.2.9-alpha.126) is a reference, not a copy source: the rc.1 interfaces moved, so a direct overwrite would not compile or would misplace behavior.

The five re-ported items:

1. **Worker cold-read decode offload** — `decodeCurrentInWorker` / `runDecodeWorker` / `reviveDecodeFailure` in `session-persistence-jsonl/migration-verifier.ts` (reusing the verification scheduler), the `decode` / `isDecodeRequest` branch in `worker.ts`, and `decodeJsonlBuffer` / `readAndDecodeJsonlCurrent` / `coldDecodeStage` / `assertZstdHeaderFrame` in `generation.ts`. `requireStoredLog` offloads logs above an 8 MB threshold to a worker so a big frame's synchronous JSONL parse never blocks the host. The search cold-read path is `open` → `requireStoredLog` (decode) and then `handle.read` → `readStoredLog` (memo hit), so the offload covers the real search path.
2. **Async stored-event validation** — `validateStoredEventsAsync` in `session-persistence/storage-contract.ts`, exported and used at the jsonl cold-read and migration call sites; `freezeStoredEvents` yields every 256 events.
3. **Async search-document build** — `buildSessionEventSearchDocumentsAsync` in `session-query/documents.ts`; the SQLite `observeSession` / `observeLive` become async, stream the fingerprint one event at a time yielding every 512 events, borrow the deeply-frozen events instead of cloning the whole log, and build documents asynchronously; `_persistObservedSession` / `_replacePersistedSession` index in batches of 256 with event-loop yields.
4. **CJK-aware FTS tokenizer** — `tokenizeSearchText` / `buildFtsQuery` / `isCjkChar` / `codepointLength` / `decodeMarkedText` / `CJK_SEPARATOR` in `session-query-sqlite/query.ts`. CJK runs are indexed as unigrams then bigrams and the query twin emits matching bigrams, so Chinese and Japanese substrings recall at any length (a functional recall regression, not only perf). The display decoder reads the unigram prefix back to exact characters.
5. **Additive derived-schema migration** — `migrateDerivedSchema` in `session-query-sqlite/schema.ts` (version 8 → 10, the 9 → 10 step adds the folded-title column without re-parsing the corpus), the folded-title index (`foldSessionTitle` at observation time, `readTitleSnapshots` served from indexed rows), and the title column in both session tables.

**Interface differences handled in the rewrite:** `foldSurface` and `validateSessionLog` moved to `@deepseek-ai/dsh-session-store` in rc.1; the title infrastructure (`foldSessionTitle`, `SessionTitleSnapshot`, `readTitleSnapshots`) already exists in `@deepseek-ai/dsh-session-title` and is re-exported through `session-query`; the rc.1 jsonl cold-read was refactored into `requireStoredLog` / `readStoredLog` with a reworked generation selection, which the rewrite preserves rather than reverting.

**Preserved, not re-added:** the graceful `reconcileBudgetMs` budget and stale-cursor continuation (carried by the existing residual patch), the degenerate-query refusal, and the query-less recent-sessions mode already survive in rc.1. The audit judged `_reconcileBestEffort` semantically equivalent to the surviving `_observeStable` + `reconcileBudgetMs` mechanism, so the old name was not reintroduced; `SESSION_QUERY_STALE_CURSOR` is upstream and was not re-added. The reconcile's persisted-change pass was only adapted to the async indexing signature, not removed.

**Registration is the durable fix.** Three patch-set entries carry the rewrite as zero-fuzz deltas against the official `sourceBase`, each the sole owner of its files so replaying every entry reproduces the source byte-for-byte: `session-query-worker-cold-read-offload` (persistence + jsonl), `session-query-async-document-build` (session-query source + test), `session-query-sqlite-cjk-async-title` (sqlite source + tests + README). The latter two absorb the overlapping graceful residual/plus entries (retired) so no file is double-patched; the graceful budget and stale-cursor behavior ride inside them unchanged. Every patch passes `git apply --check` against pure official source. A new inventory spec pins every optimization marker in both the committed source and its registered patch payload, with a negative control proving a dropped marker fails the guard.

## Alternatives considered

**Copy the frozen snapshot source directly.** Rejected: the snapshot targets 0.2.9-alpha.126 interfaces; rc.1 moved `foldSurface`/`validateSessionLog`, already ships the title infrastructure, and refactored the jsonl cold read. A direct overwrite would not compile or would misplace behavior — the documented trap of this re-port.

**Reintroduce `_reconcileBestEffort` and remove the reconcile's persisted-change pass.** Rejected: the audit confirmed the surviving graceful budget is semantically equivalent, and the lead's scope is the five genuinely lost items. Re-adding the old name or changing reconcile semantics would touch behavior that already works.

**Leave the optimizations in bare source.** Rejected: that is exactly the accident's root-cause form. Bare source does not survive a re-fork; only a registered patch reaches the serving build.

## Consequences

Search no longer monopolizes the main thread during a large-corpus reconcile. On a fixed 20,000-event live corpus, the master baseline blocks the event loop for the entire search (median 226 ms uninterrupted, zero interleaved event-loop turns); the re-port interleaves 78 turns with a longest uninterrupted block of ~96 ms (the residual synchronous node:sqlite query phase) and lowers search latency ~1.5× by borrowing frozen events instead of cloning the log. The worker offload moves large persisted-log decode off the host thread entirely. The schema bump resets a pre-v9 derived index once on promotion (expected re-index); v9 → v10 migrates additively. CJK substring recall is restored. The patch-set registration plus inventory guard make a future silent drop fail a spec instead of shipping a regression.

## Testing

Focused suites pass: sqlite (72), query (13), jsonl/generation/migration-verifier/storage-contract/session-query/search-helpers (353+), and the new inventory guard (10). Negative controls: disabling observation/document yields fails the event-loop-responsiveness spec; dropping the `migrateDerivedSchema` patch marker fails the inventory guard. Performance comparison and measurement card: `/root/.dsh/evidence/session-query-report/perf-summary.md`. The `reconcileBudgetMs` profile enablement wiring is owned by the release coordination, not this change. The surviving graceful budget mechanism is recorded in the [graceful-reconcile Agent Note](../architecture/2026-12-05-session-query-graceful-reconcile.md).