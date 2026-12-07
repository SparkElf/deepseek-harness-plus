# Agent Note: GenUI and question-composer inputs stay local-first per keystroke

Status: implemented

English | [中文](2026-12-07-genui-question-input-keystroke-lag.zh.md)

## Problem

User report (12-07): typing in the `ask_user_question` composer's custom answer field, and in a `dsh-ui` fence's `input`/`textarea`, stutters. Three per-keystroke paths produced the cost, confirmed by render-count and storage instrumentation on the isolated `:3091` carrier (20 keystrokes into the ask-user custom field, idle session):

- The question card re-rendered once per keystroke (`QuestionFlow` 20 renders) and the persisted draft store wrote `localStorage` once per keystroke (20 `setItem` calls, ~163 bytes each) — the snapshot-store engine serialized and wrote the whole state on every mutation.
- Event-processing time averaged ~16.5ms per keystroke (`processingEnd - processingStart` over the input events), at the 16ms frame budget, so any concurrent main-thread work pushed typing past a frame.
- In a GenUI block, every field edit rebuilt the entire resolved spec: `resolveComputedSpec` mapped every node to a fresh object even when no computed reference changed, so node-identity effects re-ran per keystroke — `EChartNode`'s `[node, status]` effect called `setOption(option, true)` (full replace) and `MermaidNode` re-rendered on each keystroke in an unrelated field.

## Decision

Typing is local-first; durable writes and cross-component recomputation leave the keystroke hot path. Delivery semantics are unchanged: `input`/`textarea` actions still fire on blur / Enter / Ctrl+Enter, `submit` still collects the latest draft synchronously, and computed displays still update live.

- **Snapshot-store persistence is debounced** (`packages/client/store`). `attachPersistence` coalesces a burst of mutations into one trailing 300ms write instead of one synchronous `JSON.stringify` + `setItem` per mutation. `pagehide` and tab-hide (`visibilitychange` → hidden) flush the pending write, so refresh, close, and tab switch never lose the last edits; only a hard crash inside the window can drop them. The store exposes `persistence.flush()` / `persistence.cancel()`, and `clearPersisted()` cancels a pending write before removing the entry so it cannot resurrect.
- **GenUI computed resolution preserves identity** (`downstream/packages/forks/dsh-genui`). `resolveComputedValue` returns the original array/object when no child changed, and `resolveComputedSpec` returns the original spec when nothing resolved differently. `GenuiBlockInstance` caches the last resolved spec keyed by `(spec identity, computed values + formatted, locale revision)`: a keystroke in a field no computed reference reads reuses the same resolved spec, keeping the submission registry, hidden keys, and every unaffected node identity stable. A keystroke in a computed-relevant field replaces only the affected nodes, so their effects re-run and the display stays live.
- **`InputNode` registers its initial field value at mount only**, matching `TextareaNode`; edits register through `onChange`. The previous per-value effect re-registered on every keystroke (deduped, but still an effect per keystroke).
- **`QuestionFlow` is memoized.** Its props are stable framework bindings and the matched carrier, so the composer seat's parent re-renders (a concurrent turn's streaming chunks) no longer re-render the whole card — options, tooltips, and footer included.

## Measurement

Isolated `:3091` carrier, built artifacts, keyless mock LLM (Anthropic Messages protocol), 20 keystrokes per scenario at 100ms pacing, render-count probe plus `Storage.prototype.setItem` counter and Event Timing (`processingEnd - processingStart`). The GenUI fence carries a table, an `echart`, `choices`, an `input`, a `textarea`, and a `submit`.

| Scenario | Metric | Before | After |
|---|---|--:|--:|
| ask-user custom field, idle | `localStorage.setItem` calls during typing | 20 | 0 |
| ask-user custom field, idle | max event duration (ms) | 112 | 56 |
| GenUI input, idle | block-instance renders | 40 | 21 |
| GenUI input, idle | event processing total (ms) | 1689 | 125 |
| GenUI input, idle | long-animation-frame count | 8 | 0 |
| GenUI input, concurrent stream | event processing total (ms) | 2574 | 120 |
| GenUI input, concurrent stream | long-animation-frame blocking total (ms) | 535 | 21 |

Per-keystroke processing in the GenUI input falls from ~84ms (idle) and ~129ms (streaming) to ~6ms — the chart no longer re-initializes on each keystroke. The ask-user field stops writing storage per keystroke (the trailing write lands after the burst). Delivery semantics are unchanged: the blur action fired exactly once in the after run (`[genui-action] note` in the mock request log).

## Alternatives considered

**Debounce the shared GenUI field state (`setField`) itself.** Rejected: it would delay computed displays and submit readiness, and require a flush-before-collect mechanism so a submit clicked right after typing still carries the latest value. Identity preservation plus the resolved-spec cache removes the per-keystroke cost without touching those semantics.

**A per-node `memo` wrapper with a state-slice comparator.** Rejected for this pass: the comparator would duplicate each node type's knowledge of which field ids, groups, `when` conditions, and computed refs it reads. Identity preservation already stops node-identity effects from re-running, and the resolved-spec cache stops the block-wide memo recomputation; the remaining reconciliation of static nodes is cheap.

**Local-first custom text in `QuestionComposer` with write-behind to the store.** Rejected: after the persistence debounce the per-keystroke store round-trip is sub-millisecond, and the card must re-render anyway for the controlled field and its auto-grow mirror. Write-behind would add flush points (blur, Enter, navigation, submit, skip, unmount) with draft-loss risk for no measured gain.

**zustand `persist` middleware.** Already rejected by the engine: its write path spreads primitive state into index keys (`{0:'h',1:'e',…}`); the hand-rolled whole-value JSON write stays.

## Consequences

A burst of draft edits writes storage once instead of per keystroke; the question card is isolated from parent streaming re-renders; typing in a GenUI field no longer re-initializes charts or diagrams in the same block. The trade-off is durability latency: a hard crash within the 300ms window can drop the last few draft characters (pagehide/tab-hide flush covers the normal exit paths). The resolved-spec cache holds one previous resolution per block, bounded. The store engine's `SnapshotStore` gains an optional `persistence` member; consumers that do not persist are unchanged.

## Testing

`tests/genui-input-lag.spec.tsx` (fork) asserts per-keystroke action silence, single blur/Enter delivery, debounced durable persistence, computed-resolution identity for unaffected nodes, and synchronous submit collection of the latest draft. `packages/client/store/tests/store.client.spec.ts` asserts the trailing-write coalescing, flush/cancel, pagehide/tab-hide flush, and clearPersisted cancellation; `question-draft-store.client.spec.ts` tracks the debounced recreation contract. Render-count and storage-write instrumentation on `:3091` compares before/after across the ask-user field (idle), the GenUI input (idle), and the GenUI input while the same session streams a concurrent reply.
