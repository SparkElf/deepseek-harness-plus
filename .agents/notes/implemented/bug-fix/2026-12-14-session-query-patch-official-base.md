# Agent Note: Session-query optimization patches replay zero-fuzz from pure official source

Status: implemented

English | [中文](2026-12-14-session-query-patch-official-base.zh.md)

## Problem

The session-query optimization patches registered by the IO-storm re-port and the follow-up restore were generated as deltas on the fork's already-modified source. The Plus patch-set model replays every registered patch against the pure official `sourceBase`, so each patch's context must match official source with zero fuzz. Tested individually with `git apply --check` against the official revision, `session-query-worker-cold-read-offload` (jsonl `README.i18n.yaml`), `session-query-async-document-build` (`documents.ts`), and `session-query-sqlite-cjk-async-title` (sqlite `README.i18n.yaml`) all failed, stopping the 282 boot-smoke.

A second layer hid beneath the base error: these patches overlapped the existing `residual-packages-session-query-session-query`, `residual-packages-session-query-session-query-sqlite`, `session-query-sqlite-plus`, and `residual-packages-session-session-persistence-jsonl` entries on shared files (`documents.ts`, sqlite `src/index.ts`, README, tests, jsonl README). Replaying them in declaration order with `git apply --3way` produced conflict markers on those files.

## Decision

**Regenerate the optimization patches as whole-package official→master zero-fuzz deltas and give each file a single owning patch.** `session-query-worker-cold-read-offload` (session-persistence + jsonl), `session-query-async-document-build` (session-query), and `session-query-sqlite-cjk-async-title` (sqlite) each become the sole patch for every file in their package, absorbing the overlapping residual/plus changes. The four absorbed entries — `residual-packages-session-query-session-query`, `residual-packages-session-query-session-query-sqlite`, `session-query-sqlite-plus`, `residual-packages-session-session-persistence-jsonl` — are retired and their payload files deleted (203→199 entries). `tool-session-query-plus` was already zero-fuzz against official and is unchanged; `residual-packages-session-query-session-log-export` already passes `--check` and is kept.

**No source or behavior changes.** Every optimization the restore carried — worker cold-read offload, async validation, async document build, CJK tokenizer, schema migration, title index, `_reconcileBestEffort`, SQLite snippet-window projection, the session byte ceiling, and the tool stale-cursor retry — plus the graceful `reconcileBudgetMs` budget and stale-cursor continuation, ride inside the regenerated patches unchanged. The inventory guard's `reconcileBudgetMs` marker now points at the absorbing `session-query-sqlite-cjk-async-title` entry.

## Alternatives considered

**Regenerate only the failing patches against official, keeping the residual/plus entries.** Rejected: the regenerated patches would still duplicate the residual/plus changes on shared files, and sequential `--3way` replay would conflict. Single ownership is the necessary condition for a clean replay.

**Keep the retired entry names by splitting file ownership across non-overlapping patches.** Rejected: it leaves the same files reachable from two entries, inviting a future overlap regression, and misnames the patches (the async-document-build entry would carry only a test). Absorption keeps one owner per file and names that match content.

## Consequences

The patch set replays cleanly from pure official source: all five session-query patches pass `git apply --check` against the official revision, and replaying all 199 source patches in declaration order reproduces the master source byte-for-byte (only gitignored `lib` build artifacts differ). The 282 boot-smoke patch-application gate passes. Retiring the four entries removes the shared-file overlap hazard permanently; the graceful budget and stale-cursor behavior are preserved inside the absorbing patches. See the [IO-storm re-port Note](2026-12-14-session-query-io-storm-re-port.md) for the optimization rationale and the [restore Note](2026-12-14-restore-session-search-plus-patches.md) for the restored surface.

## Testing

Acceptance is the replay invariant: five patches `git apply --check` OK against pure official; 199-patch declaration-order `--3way` replay applied=199 fail=0 with byte-for-byte source reproduction. `verify:plus-governance` green; inventory + patches + budget specs 24 green; focused + consumer suites 575 green; tsrs typecheck green. No source changed, so no behavior test differs.