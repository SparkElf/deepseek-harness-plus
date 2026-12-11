# Agent Note: Normalize the SEA number-mode stat at the file-operations mode boundary

Status: implemented

English | [中文](2026-12-11-sea-stat-mode-boundary.zh.md)

## Problem

The release-shaped authoring executable dropped the bundled `dsh-agent-preset` skills from the first model request: `skill-filesystem` logged `skill root "/snapshot/node/node_modules/@deepseek-ai/dsh-agent-preset/skills" skipped: Cannot mix BigInt and other types, use explicit conversions`, marked discovery incomplete, and the catalog listed only `office` and `official-plugins`. The shared file-operations `describe`/`publish` masked the permission bits with `Number(info.mode & 0o777n)`. The `@yao-pkg/pkg` SEA virtual filesystem returns a number `mode` even when `stat(path, { bigint: true })` is requested, so the BigInt literal mask mixed a number with a BigInt and threw, failing the whole root discovery.

## Decision

Normalize the mode at the shared file-operations boundary: a single `modeBits(mode: bigint | number): number = Number(mode) & 0o777` helper replaces every `Number(X.mode & 0o777n)` site (describe and the four publish/move paths). Converting the mode to a number first keeps the normal BigIntStats path bit-identical and admits the SEA number-mode stat through the same boundary, so every consumer of file-operations benefits from one fix rather than per-call-site patches.

## Alternatives considered

Patching each `mode & 0o777n` call site separately was rejected as scattered duplication of the same boundary concern. Making the SEA virtual filesystem honor `bigint: true` was rejected as a heavier vendored-patch change for a type alignment the shared boundary can own. Weakening discovery to ignore the failing root was rejected because it would hide a real filesystem-type defect.

## Consequences

The SEA authoring discovery confirms the bundled agent-preset skills (the catalog returns to five skills with no incomplete notice) while the normal filesystem path is unchanged. The fix lives in the shared file-operations utility, so any other consumer that masked a SEA number-mode stat is covered by the same boundary normalization.

## Verification

Focused test `admits a SEA number-mode stat at the mode boundary without mixing BigInt` in `packages/util/file-operations/tests/file-operations.spec.ts`: a number-mode stat yields mode `0o640` and type `file`, and the normal BigIntStats path yields the same bits (negative control). The full file-operations spec (17 tests) passed; file-operations `tsrs` typecheck passed. The hosted release-shaped matrix re-run is the merge gate: skills five, could-not-checked false, ALLOW sentence.

## Related

- `packages/util/file-operations/src/index.ts` `modeBits` boundary helper.
- `packages/skill/skill-filesystem/src/index.ts` discovery `complete=false` path.
- Agent Note `2026-12-11-sdk-runtime-warn-observability` (the stderr exporter that surfaced the precise error).