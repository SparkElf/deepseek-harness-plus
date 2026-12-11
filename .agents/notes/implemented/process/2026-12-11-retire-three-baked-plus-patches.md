# Agent Note: Retire three Plus patches baked into master by #857/#860/#861

Status: implemented

English | [中文](2026-12-11-retire-three-baked-plus-patches.zh.md)

## Problem

After `dshPlus.sourceBase` advanced to `0795d9fa1f` (tag `plus260-source-base`), three `dsh-source` patches fail both apply directions against a clean checkout of the tag, which blocks `dsh-plus apply` at mirror build — the same failure mode as the [responses-reasoning-status retirement](2026-12-11-retire-responses-reasoning-status-patch.md). `client-ui-primitives-plus`, `client-ui-workspace-plus`, and `image-offload-hoist-replay` carry Plus behaviors that recent PRs implemented natively in master: #857 (skill-center icon size normalization) for `ui-primitives`, #860 (lucide message icon, single clock) for `ui-workspace`, and #861 (CI contract suite rebuild) for `session-query`/`compaction-image-offload`. With the changes already present, forward application would duplicate them; with the surrounding context drifted by those PRs, reverse application no longer matches. Neither direction classifies, so `sourcePatchState` throws.

## Decision

Retire the three patches: remove their `dshPlus.patchSet.entries` and delete the patch files. Every residual hunk is verified natively present in master at the tag — `ui-primitives` carries the `dsh-util-text-search` dependency, its tsconfig reference, the `BackLink`/`SemanticFileIcon`/`CatalogPicker`/`SKILL_LOGO_ARTWORK` exports, and the DetailDocument prose CSS; `ui-workspace` carries the `workspace/archive-rejected` runtime (`src/client/index.ts:124/286/386`) and its test (`tests/apply.client.spec.ts:633`); `session-query-sqlite` carries `_persistObservedSession` (`src/index.ts:724`) and its call site (`:571`) as a single copy. The mirror builds from monorepo source, which already carries these behaviors, so retirement is lossless for the host. The three packages exit the republish set; registry consumers install the official `0.2.3-alpha.4` variant until the next dsh base release, the same disclosure pattern as the responses-reasoning-status retirement. After retirement the 59 remaining entries all classify (forward or reverse). `anysearch-inject-agents.patch` is an npm-class patch applied to the installed package graph, not a `dsh-source` entry, and is absent from `patchSet.entries`; its both-direction failure on a source checkout is expected and pre-existing.

## Alternatives considered

- Refreshing the patches against current master: rejected — every hunk is already baked, so a refresh yields an empty patch or duplicate insertions at shifted context; retirement records the honest state.
- Reverting #857/#860/#861 to restore reverse-match: rejected — it undoes reviewed native fixes and regresses the icon and session-query behavior this batch verifies.
- Leaving the patches and bypassing classification: rejected — `dsh-plus apply` fails closed and the mirror build cannot proceed.

## Consequences

`dsh-plus apply` classifies all remaining source patches against the new base and the mirror build proceeds. The republish set shrinks by `dsh-client-ui-primitives`, `dsh-client-ui-workspace`, and the `session-query`/`compaction-image-offload` packages; npm consumers see the official variant until the next base release while source-built mirrors carry the baked behavior. The orphan `anysearch-inject-agents.patch` remains a known npm-class artifact, disclosed and out of this batch's scope.

## Verification

A clean worktree at `plus260-source-base` confirms bake-in by per-hunk `git apply --reject` analysis plus master content greps (each residual change present exactly once). The post-retirement both-direction scan of the 59 entries reports zero source both-failures. `node downstream/tools/downstream.mjs verify` and `verify:plus-governance` are green.

## Related

- [responses-reasoning-status retirement](2026-12-11-retire-responses-reasoning-status-patch.md) — the identical bake-in retirement pattern from the plus258 batch.
- [DataOps web profile sync contract](2026-12-11-dataops-web-profile-sync-contract.md) — the same alpha.260 batch's profile sync reconciliation.