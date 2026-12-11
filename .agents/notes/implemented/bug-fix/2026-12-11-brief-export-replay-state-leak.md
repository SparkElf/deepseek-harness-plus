# Agent Note: Brief session export strips the provider replay state from assistant sources

Status: implemented

English | [中文](2026-12-11-brief-export-replay-state-leak.zh.md)

## Problem

The brief export mode ([#811 picker](../feature/2026-12-10-session-export-mode-picker.md)) promises 「仅用户消息与 AI 回复，不含工具调用与思考」 in the picker dialog, and `briefSessionEvents` empties the embedded provider stream and filters assistant content to text/image/file blocks. The plus256 production acceptance (plus-197, a real Qwen 4 Max Xhigh reasoning turn) found a second reasoning carrier the filter missed: `assistant/message` carries `message.source.replayState` — the adapter-private replay envelope whose `blocks` include `type: "reasoning"` entries with a `thinkingSignature` holding the provider's thinking summary. `briefSessionEvents` spread `...event.data.message` unchanged, so the brief ZIP leaked the full thinking summary while its `stream` was empty. The #811 acceptance fixtures never carried `replayState` (`assistantEvent` builds its source with provider/model only), so every existing gate passed over the leak.

## Decision

Reduce the brief assistant source to its route identity — `{ kind: 'model', provider, model }` — the same strip `LlmRuntime.forAdapter` already applies when a historical route belongs to another adapter. The full (default) export stays byte-identical; only brief mode reconstructs the source. A regression test pins a reasoning-bearing `replayState` fixture: brief strips it (no `replayState`/`thinkingSignature`/thinking text in the serialized log), full preserves it byte-for-byte, and the input events are never mutated.

## Alternatives considered

**Filter reasoning blocks inside replayState while keeping the envelope.** Rejected: `replayState` is opaque adapter-private state (`unknown`); selective filtering would bake per-adapter envelope knowledge into the export package and still leak whatever private fields other adapters carry.

**Keep replayState and weaken the picker copy to 「不含工具事件」.** Rejected: the thinking summary is exactly the 「思考」 the dialog promises to omit; weakening the copy would ship the leak as a feature.

## Consequences

Brief-exported assistant messages keep only route identity, so a brief log is a reading artifact and cannot replay provider responses — full remains the replay-capable export. The fix lives in the base package `@deepseek-ai/dsh-session-log-export`, which publishes with the dsh base release train; per the lead's plus256 decision alpha.257 stays in production without a second restart, and the fix reaches the deployment with the next sourceBase advance and mirror rebuild.

## Verification

`packages/session-query/session-log-export/tests/archive.host.spec.ts` 69/69 green, including the new `strips the provider replay state from brief assistant sources and keeps it in full`; the same test run against the pre-fix source fails (negative control executed). Package typecheck (`tsc-compat -b packages/session-query/session-log-export`) green. Production evidence: the plus256 acceptance brief.zip field walk located `data.message.source.replayState.blocks[0].type === 'reasoning'` with the thinking summary in `thinkingSignature` (`/root/.dsh/evidence/plus256-verify/`, internal).
