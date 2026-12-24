# Agent Note: Rank session search before highlighting only the selected page

Status: implemented

English | [中文](2026-12-20-session-search-rank-highlight-decouple.zh.md)

## Problem

`SqliteSessionQueryEngine` called `highlight()` and extracted `match_count` and `snippet_text` for every FTS5 match before applying metadata filters, per-session ranking, ordering, `LIMIT`, and `OFFSET`. On a copied 4.7 GB derived index (1,596,827 persisted documents), a common query such as `error` hits 169,686 documents and took 40–64 seconds per search; `the` hits 329,997 documents and took 63.6 seconds; `session` hits 162,521 documents and took 49.4 seconds. Most of that work was spent marking and windowing documents that never reached the returned page.

## Decision

Split the search into a cheap ranking query and a page-only highlight query:

- **Rank on metadata plus BM25.** The candidate query selects metadata and `bm25(persisted_docs)` / `bm25(live_docs)` as `rank_score` without calling `highlight()`. Per-session `ROW_NUMBER()` and the final order use `rank_score ASC` (FTS5 lower scores are better), then unchanged `time DESC`, `document_length ASC`, `session_id ASC` (sessions), and `seq DESC` tie-breakers; `LIMIT ? OFFSET ?` still selects `limit + 1` rows for lookahead.
- **Highlight only selected page rowids.** A second statement per source table runs `highlight()` with `MATCH` and `rowid IN (SELECT value FROM json_each(?))` for the selected rowids only, then computes `match_count` and the bounded `snippet_text` window exactly as before. `SearchRow.match_count` therefore remains the highlighted-span count of the page row; it is not exposed on public search hits.
- **Preserve behavior surfaces.** Session filters, event filters, cross-session grouping, cursor paging, live + persisted union, persistence visibility, and the `NOT EXISTS temp.live_sessions` dedupe are unchanged. Both phases pass the same `buildFtsQuery` expression.
- **Register the change.** The sqlite package has a single registered owning patch, `session-query-sqlite-cjk-async-title.patch`, which carries the whole package official→master delta. The patch was regenerated against pure official `sourceBase` `dsh-v0.3.0-rc.2`, its `retireWhen` now names BM25 ordering and deferred highlight, and the session-query optimization inventory pins `bm25(persisted_docs)` and `_highlightRankedRows` in both source and patch.

**User-visible ranking change.** Relevance is now FTS5 BM25 instead of raw highlighted-span count. BM25 saturates term frequency and normalizes by document length, so a short document with one occurrence can outrank a long document with several diluted occurrences. Because `live_docs` and `persisted_docs` are separate FTS5 tables, each side's `bm25()` value uses its own table statistics. On the copied index, old and new top-20 session hits for `error` overlapped 7/20; existing relevance-then-recency tests still pass, and a new test pins BM25 ordering.

## Alternatives considered

**Keep raw `match_count` ranking and only drop full marked text from projections.** Rejected: `match_count` needs `highlight()` for every match, so the dominant cost remains and a common search still blocks the host thread for tens of seconds.

**Count query occurrences in the stored `text` column with `replace()`.** Rejected: on the copied index, substring counting for `error` took 6.25 seconds and overlapped 15/20 with the old order, but it counts `error` inside longer tokens such as `errors` and `terror`, misses `unicode61` case/diacritic folding and phrase semantics, and overcounts single-character CJK unigrams because the tokenized column stores both unigram and bigram passes. BM25 uses the maintained FTS index and is 7× faster here.

**Register a new separate patch beside the existing sqlite patch.** Rejected: every file in `packages/session-query/session-query-sqlite/` already has one owning patch; a second patch editing the same `src/index.ts`, README, and test hunks would reintroduce the hunk-ordering fragility that the 2026-12-14 single-ownership patch regeneration removed.

## Consequences

Search no longer marks documents outside the selected page. On the copied index snapshot, `error` dropped from 40.4 seconds to 0.87 seconds (0.86 s ranking + 6.5 ms page highlight), `the` from 63.6 seconds to 1.81 seconds, `session` from 49.4 seconds to 1.04 seconds, and the rare term `xqzwv` stayed at sub-millisecond cost; event searches within a top session likewise dropped (for example `the` from 2.43 seconds to 0.69 seconds). Ranking now follows BM25 semantics with the denominator differences between live and persisted FTS tables noted above; result snippets, `match_count` values for returned rows, filters, and paging are unchanged.

## Testing

`packages/session-query/session-query-sqlite/tests` passes (99 tests, including a new BM25 ordering test and a spy regression test proving the highlight statement receives only `limit + 1` selected rowids while the ranking statement contains no `highlight()`). Bundle inventory and patch specs pass (25 tests); regenerated patch `git apply --check` passes against pure official `dsh-v0.3.0-rc.2` and reproduces the worktree package byte-for-byte; package `tsrs` typecheck passes. Benchmarks ran through a read-only SQLite connection over a copied 4.7 GB `/root/.dsh/storages/session-query.sqlite` snapshot.