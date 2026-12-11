# Agent Note: publish-plus rewrites the source manifest transiently; never commit in that window

Status: implemented

English | [中文](2026-12-11-publish-plus-dry-run-transient-manifest.zh.md)

## Problem

`scripts/release/publish-plus.mjs` temporarily rewrites `packages/bundle/plus/package.json`'s top-level `dependencies`, `peerDependencies`, `devDependencies`, and `optionalDependencies` from the workspace protocol to exact pins while it builds and packs, then restores the workspace form. During the alpha.260 batch, staging and committing inside that transient window captured the exact-pin form into #869, while the `pnpm-lock.yaml` committed alongside it kept the workspace form — the authoritative master/#782 state. The seven mismatched dependency specifiers failed CI's `Install (immutable)` step across four jobs (Dependency layout, Pack npm tarballs twice, contract gates, declarations after) with `ERR_PNPM_OUTDATED_LOCKFILE`, and would fail the mirror build's frozen install.

## Decision

The authoritative source form of the Plus bundle's runtime dependency sections is the workspace protocol; publish-plus's exact-pin rewrite is a transient pack-time state and never a commit target. Never stage or commit while publish-plus (dry-run or formal) is running. After it finishes, confirm `git status` shows the manifest restored to the workspace form and the tree clean before any commit; the restore target is master's workspace form, not a commit that already captured the transient. A release bump PR that edits profile dependencies regenerates the lockfile from the committed manifests and proves `pnpm install --frozen-lockfile` passes before push, so manifest and lockfile agree. #870 restored the four sections to the pre-PR workspace form with version, sourceBase, pins, and patchSet unchanged, turning the frozen install green.

## Alternatives considered

- Committing the exact-pin form and rewriting the lockfile to exact: rejected — the workspace protocol is the master/#782 authority and `check-workspace-constraints.ts` requires it for member references; exact pins in the source manifest re-red constraints.
- Restoring the manifest with `git checkout` to the committed state after the dry-run: rejected when the committed state itself captured the transient — that restores the mistake, not the authority.

## Consequences

Release bump PRs carry a frozen-lockfile proof, and the publish window is a no-commit zone. The alpha.260 batch REPORT records the same lesson beside its handoff.

## Verification

`pnpm install --frozen-lockfile --ignore-scripts --offline` is green after #870 (6s, exit 0); the four restored sections are byte-equal to the pre-PR master form, and version/sourceBase/pins/patchSet are unchanged.

## Related

- [DataOps web profile sync contract](2026-12-11-dataops-web-profile-sync-contract.md) — the same alpha.260 batch's profile sync reconciliation.