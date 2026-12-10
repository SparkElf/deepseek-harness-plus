---
kind: upgrade-guide
description: "Compaction gains a default-on context-trim ladder that drops oldest turns when summaries cannot fit a smaller model window, with four new config keys."
---

# Context-trim ladder on model switch and overflow

English | [中文](guide.zh.md)

## Change

`@deepseek-ai/dsh-compaction-basic` previously failed a model switch (`MODEL_SWITCH_COMPACTION_FAILED`) or exhausted overflow retries when the retained tail plus a summary could not fit the destination window — for example an absolute `retainTokens` floor at or above the smaller window's threshold, or a summarizer route that no longer answers.

With `compaction.autoTrimOnOverflow` (default `true`), normal summarization still runs first. When it cannot reach the threshold, the backend escalates model-free: it deep-shadows old tool results (the pruner's `shadowOldResults`), then drops the oldest balanced conversation spans round by round, each a durable surface replacement priced by `compaction/prune` and marked by a `context-trim` notice message. Drops never touch the initial system message, the fork-inherited seed, open tool-call pairs, or the last `minRetainTurns` turns; exhausting `maxDropTurns` or the hard floor fails loud with guidance instead of clearing history. The original session log keeps every dropped event.

The summarizer now falls back from the previous route to the selection captured for the next step (only when the replayed region fits that route's declared window), then to an explicitly configured `summarizationProvider`/`summarizationModel`. A default-model settings change pre-trims idle sessions that follow the default, before their next request can fail. The `sessionStats` projection view adds `trimmedTurns`.

New live-editable keys (cordis.yml and the settings UI): `autoTrimOnOverflow` (`true`), `maxDropTurns` (`40`, `0` disables drops), `minRetainTurns` (`2`), `trimNotice` (`true`).

## Migration

1. No action is required for the default behavior. To keep the pre-ladder behavior verbatim, set the key in the profile's `@deepseek-ai/dsh-compaction-basic` entry or the settings UI:

   ```yaml
   - name: '@deepseek-ai/dsh-compaction-basic'
     config:
       autoTrimOnOverflow: false
   ```

2. Tune `maxDropTurns`/`minRetainTurns` per deployment if the defaults drop too much or too little; both are live settings.
3. Confirm the ladder works by switching a long session to a smaller-window model: the session shows a `context-trim` notice ("dropped N turns … to fit provider/model"), the log carries adjacent `compaction/prune` + replacement records, and the request proceeds. With the switch off, the same session reports the previous `retainTokens … must be less than threshold` failure.
4. Consumers reading the `sessionStats` wire view see the additive `trimmedTurns` field; no existing field changed.
