# Agent Note: Context-trim ladder — escalation drops behind normal compaction

Status: implemented

English | [中文](2026-12-10-context-trim-ladder.zh.md)

## Problem

A session whose history fits its current model can deadlock when the route shrinks: an absolute `retainTokens` floor at or above the smaller window's threshold makes `resolveCompactSpec` throw, and a retained tail plus summary that still exceeds the window exhausts the retry budget. The switch then fails with `MODEL_SWITCH_COMPACTION_FAILED` and overflow recovery exhausts its retries, leaving the session stuck. Community discussions #10512 (compaction deadlock), #13524 (model-switch compaction asks the unavailable previous model), and #4956 (self-hosted overflow not recovered) report the same family. A second gap: the summarizer always asks the previous route, even when that route can no longer serve requests.

## Decision

**Escalation order, not a front-loaded ladder.** Normal summarization runs first on every trigger, verbatim in its successful outcomes. Only when the summary attempts cannot reach the threshold does the backend escalate model-free: L1 deep-shadows old tool results (`ToolResultPruner.shadowOldResults`), L3 drops the oldest balanced conversation span round by round while the estimate exceeds the pressure budget, and the escalation loop alternates further drops with the remaining summary attempts. A front-loaded ladder was implemented and rejected first: dropping a whole turn for a one-token budget overshoot violates the minimal-necessary-drop principle and changes marginal-pressure behavior that has nothing to do with the deadlock. Both budgets are finite (`compactionRetries`, `maxDropTurns`) and the hard floor stops drops, so the loop terminates; exhausting them above the threshold fails loud with the original cause plus guidance, never a silent clear.

**L2 lowers the floor only on conflict.** `resolveTrimSpec` resolves the configured retention unchanged when it is below the threshold; only a floor at or above the threshold is capped by `min(configured, window − reserve − headroom − summaryBudget, threshold − summaryBudget)`. The stored policy is never mutated.

**Hard floor.** Drops never touch the initial system message, the fork-inherited seed prefix (`session.isOwnSeq`), open tool-call/result pairs (balanced cuts), or the last `minRetainTurns` turns. The seed floor is the inherited fork cut, not the restore boundary: a resumed session's stored history is exactly what the ladder must be able to trim, while a fork child's delegation context stays intact. A replacement marker whose shadowed content reaches protected history blocks the window; coverage resolves replacement chains to their append-origin sources because a pruned node carries a recent seq but represents old content. When the retained turns hold no original messages (an empty open turn), the droppable window extends to the surface tail's balanced trailing cut.

**One marker, two roles.** Each drop round appends a `compaction/prune` shadow-price event immediately followed by a `user/message` replacement whose source kind is `context-trim` (declared on `dsh-compaction/types`). The marker is both the durable replacement and the in-session notice (`form: 'notice'` when `trimNotice`); its `droppedTurns` is the round delta that `sessionStats.trimmedTurns` sums over the whole log, while its text and summary carry the run's cumulative turns, seq range, tokens, and fitted route. Reusing the shadow-price protocol means no new session event type and no `SESSION_FORMAT_VERSION` bump; the original log keeps every dropped event.

**Summarizer fallback chain.** When the previous route fails, `summarize()` tries the selection captured for the next step (`agent.model.current()`) only when the complete replayed input plus output cap fits that route's declared window, then the top-level explicit summarizer. A top-level explicit primary is already the last resort and rethrows; a per-model explicit override still chains to the top-level target. Cancellation wins over every fallback.

**Default-model change hook.** `settings/document-updated` triggers a route comparison against `agentDefaultModel.currentSelection()`; idle agents whose next selection follows the changed default run the ladder plus one standalone-bracket compaction under `runMaintenance`, before their next request can fail. Running agents are covered by the model-switch pre-step check, which remains the fail-loud authority; background failures stay logged.

**Config.** `autoTrimOnOverflow` (true), `maxDropTurns` (40), `minRetainTurns` (2), `trimNotice` (true) are volatile Config fields: cordis.yml and the settings UI edit them live, and `resolveTrimPolicy` normalizes plain construction values and Loader-resolved references into stable readers. `autoTrimOnOverflow: false` keeps the pre-ladder behavior verbatim, including error texts.

The trigger and policy mechanisms of [after-call compaction pressure and overflow recovery](2026-07-10-after-call-compaction-pressure-and-overflow-recovery.md) and [routed model context and compaction policy](2026-07-20-routed-model-context-and-compaction-policy.md) stay in force; the ladder adds the escalation behind them and the temporary floor lowering beside them.

## Alternatives considered

- **Front-loaded ladder (L1/L3 before any summary).** Implemented first and rejected: it drops a whole turn for a one-token budget overshoot on marginal pressure, changing normal behavior unrelated to the deadlock and violating the minimal-necessary-drop principle. The escalation order keeps every successful pre-ladder outcome verbatim.
- **Protecting all history before the latest `session/end-seed` as the seed floor.** Rejected: the restore boundary also precedes a resumed session's stored history, which is exactly what the ladder must trim; the floor would defeat the intranet fix. The inherited fork cut carries the delegation context worth protecting.
- **A dedicated session event type for drop rounds.** Rejected: the shadow-price protocol already prices model-free replacements through `compaction/prune`, and the marker's source kind carries the trim facts; a new required event would force older readers to refuse logs for no consumer gain.
- **Clearing history to fit the window.** Rejected by the proposal: exhausting the budgets above the threshold fails loud with guidance; a silent wipe destroys user data.
- **Ungated target fallback in the summarizer chain.** Rejected: asking a smaller target to summarize an oversized region reproduces the overflow inside the auxiliary call; the fit gate follows #13524's proposal.

## Consequences

- Long sessions survive switches to smaller windows and unavailable summarizer routes; every drop is auditable in the log and visible as a notice.
- The trim region, drop round, and coverage walk are pure functions over the surface (`src/trim.ts`), tested without a model; the escalation loop's termination rests on the two finite budgets plus the hard floor.
- `sessionStats` state version 2 adds `trimmedTurns`; the client window fold cannot reconstruct it, so the field is projection-only.
- The ladder estimates with the fixed heuristic; exact tokenization and per-model-family headroom tuning remain deferred (proposal P2).

## Verification

`packages/compaction/compaction-basic/tests/context-trim.spec.ts` covers the deadlock rescue, escalation convergence, overflow with and without drops, `maxDropTurns` fail-loud, the hard floor (system head, inherited seed, indivisible tail), tool-pair balance, the off-switch verbatim contract, `trimNotice` off, L1 deep shadow, the fallback chain's three states, and the default-model hook. Pruner, session-stats, and proactive-ledger specs cover their own surfaces; the loader-composition spec boots the four keys through the real Loader.
