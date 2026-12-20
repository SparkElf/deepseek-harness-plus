# Agent Note: Make session search survive large logs, recall CJK substrings, and yield while indexing

Status: implemented

English | [中文](2026-11-30-session-search-bounded-observation.zh.md)

## Problem

Every `searchSessions` / `searchEvents` call reconciles the whole corpus before querying. On a deployment with ~1,140 stored sessions (3 GB of zstd logs) three independent defects made search unusable:

- **Fatal whole-log serialization.** A 671,068,851-byte decompressed v4 log. `observeSession()` fingerprinted every observed session with one `JSON.stringify({ header, inheritedEventCount, events })`; the result exceeds V8's maximum string length (~2^29 characters), so the stringify threw `RangeError: Invalid string length` and ended the pass for the whole workspace. The fingerprint is never read on the persisted path — the durable revision already detects change — so the fatal work was also wasted.
- **Fatal unreadable legacy log.** A v2-only log whose `agent/inbox/spliced` event carries content kind `document`. The v2→v3 migration deliberately refuses that kind; the cold read threw `SessionFormatUnsupportedError`, and the uncaught throw ended the pass for every other session.
- **CJK recall gap and indexing freeze.** `unicode61` treats a run of CJK characters as one token, so a Chinese query like `记忆插件` never matches inside a longer run. And even after the crash was fixed, indexing the 640 MB session ran synchronously on the host thread for ~12–15 min, freezing the entire Web GUI because `DatabaseSync` never yields the event loop.

The surrounding structure multiplied the cost: each observation `structuredClone`d every event of every live session and every changed persisted log, accumulated all changed logs in memory until one final transaction, and discarded all progress when any step failed. The stability gate compared revisions of live-owned snapshots too, so an active session's write-behind flush could starve both attempts. A matched giant document also materialized its complete `highlight()` output in JavaScript for snippet extraction.

## Decision

Observation is bounded per session, survives individual unreadable logs, recalls CJK substrings, and yields to the event loop while indexing:

- **Streaming fingerprints, live only.** `streamSessionFingerprint` hashes the header once, then each event's JSON separately into one SHA-256 stream. Persisted observations carry no fingerprint. Fingerprint values change once; they live only in connection-local TEMP rows, so nothing durable resets.
- **No event-log clones.** Live observations borrow the store's deeply frozen snapshot array (the store replaces it on append); cold-read values are freshly parsed and observation-owned. Only the small persisted header is cloned.
- **Per-session commits.** Each changed persisted session is written in its own `BEGIN IMMEDIATE` transaction immediately after observation, then its log is released. A committed session survives an interrupted or failed pass and is skipped by the revision check on the next attempt; peak observation memory stays at one log. The in-memory cursor generation syncs monotonically to the durable generation after observation, preserving the generation-bound cursor contract.
- **Skip unreadable logs with a diagnostic.** A cold-read failure named `SessionFormatUnsupportedError` or `SessionPersistenceCorruptionError` skips that session with a `ctx.logger.warn` naming it; every other session still indexes and searches. Aborts, binding changes, and systemic failures keep their existing propagation.
- **Live-aware stability gate.** `samePersistenceSnapshots` ignores entries owned by live sessions at comparison time; non-live churn (new, deleted, detached-and-changed logs) still retries exactly as before.
- **Bounded snippets.** The query SQL computes `match_count` from `highlight()` output in SQLite, then windows the marked text around the first match (`instr`/`substr`, sized from `snippetChars`) before projecting rows. Since the [rank/highlight decoupling](2026-12-20-session-search-rank-highlight-decouple.md), ranking uses FTS5 BM25 statistics first and `highlight()` + snippet extraction run only for the selected page rows; the full marked document never crosses into JavaScript. Insert-time code-point counting no longer allocates a per-character array.
- **Relevance-then-recency ranking.** Session and event results order by FTS5 BM25 relevance (`bm25()`, lower scores first), then the matching event time descending, then document length, session id, and seq. Relevance leads so the strongest matches surface first; recency breaks relevance ties so equally relevant recent sessions outrank older ones. (Before the [rank/highlight decoupling](2026-12-20-session-search-rank-highlight-decouple.md) the primary key was raw highlighted-span count; a pure recency-first ordering was tried and reverted per user preference.)
- **CJK unigram+bigram recall.** At index time `tokenizeSearchText` stores each CJK run as its unigram tokens followed by its bigram tokens, separated by the zero-width separator `U+200B` so `unicode61` splits them; non-CJK text passes through untouched. At query time `buildFtsQuery` expands each CJK run into the matching bigrams (a one-code-point term keeps its unigram) and ANDs the quoted literal tokens, so MATCH syntax stays inert data. `decodeMarkedText` reads complete runs back from their unigram prefix and anchors window fragments at the first marked token, so snippets stay readable. The derived schema bumps 8→9 and resets in place once. This follows the approach reported in [upstream discussion #1859](https://github.com/deepseek-ai/deepseek-harness/discussions/1859); the community measurement rejected trigram (slower, larger, and it loses two-character words).
- **Chunked yielding indexing.** Document extraction (`buildSessionEventSearchDocumentsAsync`, every 512 events) and FTS insertion (every 256 documents) run in batches with `setImmediate` between batches. The per-session transaction stays open across yields and commits atomically; an abort rolls the whole session back. A multi-hundred-MB session therefore indexes without blocking the host thread, and it stays searchable — the GUI keeps serving requests while the index builds.
- **Size guard, disabled by default.** `maxIndexSessionBytes` (default `0`) is an optional operator ceiling that skips a persisted log above the threshold with a warning. It is disabled by default because chunked yielding already keeps oversized sessions searchable without freezing; skipping is an opt-in trade, not the default.
- **Graceful reconcile budget, opt-in.** `reconcileBudgetMs` (default `0`, disabled) bounds one search's reconciliation. When enabled (e.g. 25000 ms, below the caller's tool timeout) and the budget expires, the search answers from the already-indexed corpus and sets `warning` on the page instead of failing; the tool surfaces the hint. Only the provider's own budget expiry degrades gracefully — genuine persistence failures and caller aborts keep their fail-loud propagation, and with the budget disabled the exact caller signal is forwarded unchanged. The plus deployment enables it together with a 30 s tool timeout so a slow first index returns partial results rather than a hard error.
- **Bounded stale-cursor retry in the tool.** While the tool collects pages, the caller's own live session can append and bump the corpus generation between pages, staling a continuation cursor. `executeSessionSearch` retries the whole collection up to two extra times on `SESSION_QUERY_STALE_CURSOR` instead of failing the search.

## Alternatives considered

**Skip sessions above a size threshold as the primary fix.** A byte cap avoids the giant log quickly, but it makes the largest sessions permanently unsearchable. The user chose to keep them searchable, so chunked yielding is the default and the size guard is opt-in (default `0`).

**Keep one final reconciliation transaction.** The single transaction gives a simpler generation story, but it holds every changed log in memory at once and discards all progress on any failure — the measured 20–37 s repeated on every search. Per-session commits keep each session's publication atomic and let the revision check resume; the cursor contract only needs a monotonic generation, which the sync preserves.

**Fail loud on any unreadable log.** The format refusal is deliberate and session-local; propagating it lets one damaged historical log disable search for the entire workspace. Skipping with a named warning keeps the rest of the corpus searchable while the refusal stays visible.

**Synchronous indexing of the giant session.** Accepting a one-time ~12–15 min freeze was rejected: it blocks every GUI request, which is the symptom the user reported. Chunked yielding keeps the session searchable and the GUI responsive at the cost of a longer wall-clock index build that no longer monopolizes the thread.

**Hard-fail on any slow reconciliation.** Returning `SESSION_QUERY_PERSISTENCE_FAILED` (or a tool timeout) with no results was rejected for the timeout case: the user asked for already-found results plus a hint. The graceful budget returns the indexed corpus with a `warning`; it is opt-in so the default fail-loud contract and exact signal forwarding stay intact for callers that rely on them.

**Migrate session storage to SQLite.** A SQLite persistence backend was prototyped to make `list()`/`stat()` cheap. It was abandoned: switching the authoritative backend caused a profile-guard boot refusal and, during recovery, a cross-mirror provider copy that omitted `super[Service.init]()` broke session opening. JSONL remains the authoritative store; the search optimizations above do not depend on SQLite. A future migration must be validated in isolation (boot + session opening) before any production switch.

## Consequences

Search works on corpora containing multi-hundred-MB logs and unreadable legacy logs; Chinese substring queries recall matches inside longer runs; an interrupted first pass keeps its progress. The first search after the schema bump indexes the previously fatal sessions once, but chunked yielding keeps the GUI responsive during that build instead of freezing it. Skipped sessions (unreadable, or above an opt-in size ceiling) remain unsearchable and are named in a warning. Whole-log serialization and cloning are gone from the observation path; a single event whose own JSON exceeds the string cap remains theoretically fatal and is out of scope. The cold-read parse and live fingerprint loops still run synchronously, so a very large session has a shorter blocking phase before the yielding insert; fully chunking those is a follow-up.

## Testing

Package tests pin: no whole-log `JSON.stringify` during observation (spy negative control against the old fingerprint), committed progress before a later read failure, the live-owner churn gate, skip-and-warn for unsupported-format and corrupt logs, a bounded snippet centered on the match for a document far larger than the window, CJK substring recall with readable snippets, ANDed literal query tokens, and an async-extraction yield negative control (a synchronous extractor leaves the interleaved macrotask counter at zero). The fix was replayed against the affected 3 GB deployment corpus and smoke-tested on the served mirror.

## Deferred

- Incremental live observation (hash only appended events) and append-only persisted re-indexing instead of delete+reinsert on revision change.
- Chunk the cold-read parse and the live fingerprint loop so even the pre-insert phase of a giant session yields.
- Yielding live observation (`observeLive`) was prototyped so the budget could interrupt a large live session, but it widened the window for generation bumps between pages and surfaced stale cursors; it was reverted in favor of the bounded tool retry. A large *actively-writing* live session can still block reconciliation past the budget (the sync observation phase); chunking that phase without breaking page consistency remains open.
- Exact-read path memory (title batch inspection concurrency, corpus load borrowing) tracked separately from search.

## Related

- [SQLite FTS5 session search](../../archived/feature/2026-07-10-sqlite-session-query-provider.md) — the original search semantics and tokenizer decision.
- [Plus keeps a durable Session content index](../feature/2026-09-06-plus-session-content-search.md) — the deployment opt-in this fix keeps working.
- [Upstream discussion #1859](https://github.com/deepseek-ai/deepseek-harness/discussions/1859) — independent report of the same RangeError with a broader community fix.

## Host-thread offload

Validation of queried sessions runs asynchronously, and cold reads of persisted logs offload to a worker, so the host thread keeps serving the GUI while a search reconciles the corpus.
