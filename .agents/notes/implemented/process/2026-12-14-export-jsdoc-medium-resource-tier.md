# Agent Note: verify-export-jsdoc runs at the medium resource tier

Status: implemented

English | [中文](2026-12-14-export-jsdoc-medium-resource-tier.zh.md)

## Problem

The gate walks every non-vendored package export through one whole-repo `ts.Program` (3424 source files). Under the serial-heavy `--light` tier (1536M heap cap, 2G/3G cgroup) the program OOM-aborts with exit 134, reddening local doc-sync. The measured profile places the whole program at ~1519MB heap / ~1.94GB RSS, completing in ~9s under a generous tier: the light cap sits just below the live type graph.

## Decision

The CLI entry resolves its invocation through [resource-gate.ts](../../../../scripts/resource-gate.ts)'s `gatedInvocation` at the **medium** tier (3500M heap, 2 slots). On a local Linux host the gate re-starts itself under `serial-heavy --medium` with a `DSH_EXPORT_JSDOC_GATED=1` recursion guard; CI, non-Linux, gate-disabled, and already-gated runs start directly in-process. The walk keeps one whole-repo program, so detection semantics are unchanged. Medium is the profile-backed minimum: the live graph fits with roughly 2x headroom.

## Alternatives considered

**Chunk the walk into bounded programs.** Rejected on measurement: a 100-file chunk still pulls 1689 files / ~2G heap because tsconfig `paths` resolve every import into the shared repository graph, and a 400-file chunk reaches ~2.5G. Chunking multiplies wall time without bounding peak memory.

**Resolve restricted-package public names through per-package entry programs.** Rejected on measurement: the largest entry graph (`packages/plus/bot-agent`) alone holds ~1848MB heap over 1577 files — above the light cap by itself.

**Parse without a type checker.** Rejected: heritage exemptions and import-equals alias classification need type resolution; a syntax-only walk would fail open or invent violations.

**Raise the light tier's heap cap.** Rejected: the light budget protects the concurrent doc-gate fleet; the resource gate exists precisely to give scope-sized work its own tier instead of inflating every light child.

## Consequences

Local doc-sync's export-jsdoc leaf runs at medium (its own cgroup and slot) while the rest of the aggregate stays light; a standalone `pnpm run verify-export-jsdoc` under any tier self-escalates and completes. CI behavior is unchanged (direct in-process run). [verify-export-jsdoc.spec.ts](../../../../packages/core/agent/tests/verify-export-jsdoc.spec.ts) pins the gating decision with negative controls for CI, gate-disabled, non-Linux, and the recursion guard. `materializeOfficialPackageScope` documents its `omittedNames` parameter, and the gate is green on the whole repository.
