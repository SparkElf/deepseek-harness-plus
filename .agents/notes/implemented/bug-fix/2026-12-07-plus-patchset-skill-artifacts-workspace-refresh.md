# Agent Note: Drop the compiled artifacts skill-plus re-adds and refresh workspace for #619

Status: implemented

English | [中文](2026-12-07-plus-patchset-skill-artifacts-workspace-refresh.zh.md)

## Problem

#614 deleted eight compiled artifacts (`index`/`error` `.js`/`.d.ts`/`.js.map`/`.d.ts.map`) wrongly committed under `packages/skill/skill/src`, fixing the clean-tree cordis entry-resolution failure (#613): a directory entry resolves `.js` before `.ts`, so the artifacts hijacked `tsconfig` paths. `skill-plus.patch` still carried all eight as `new file` ADD segments, so a mirror rebuilt from official base + patch set re-created them and re-broke #613. Separately, #619 added a `defaultWorkspace` stable read to `packages/workspace/workspace` (README×3, `src/index.ts`, tests) without registering it, re-staling the package after the [stale-pair fix](2026-12-07-plus-patchset-permission-workspace-stale.md).

## Decision

**Remove the eight artifact ADD segments from `skill-plus.patch`.** The patch keeps only its real source delta (`src/index.ts`, `tests/skill.spec.ts`); base + skill-plus then reproduces master's artifact-free `src`. This is the patch-set counterpart of #614's source deletion.

**Refresh `workspace-storage-restore.patch` as the post-sibling diff against the new master.** Regenerated as diff(base + `workspace-bootstrap-ordinary-origin` → master) so it also carries #619's `defaultWorkspace` remainder. The mechanism is unchanged from the stale-pair fix; only the payload grows.

## Alternatives considered

**Leave workspace stale and fix only skill.** Rejected: the acceptance bar is a full `--3way` audit with zero mismatch, and #619 had just re-staled workspace; the refresh is the same mechanical post-sibling regeneration, so folding it in meets the bar for the release being held.

## Consequences

A mirror rebuild no longer resurrects the skill compiled artifacts, so #613 stays fixed, and reproduces master's `defaultWorkspace`. The full `--3way` audit applies all 64 source entries with zero failures and zero mismatched packages. The [document-preview/LiveShare note](2026-12-07-plus-patchset-docprev-liveshare-edition-specs.md)'s deferred skill follow-up is now closed.

## Testing

- `verify-plus-governance` passes; focused patch specs `apply`/`patches`/`apply-marker`/`anchor`/`editions` — 36 passed, 1 skipped.
- Byte-for-byte: after the real `--cached --3way` sequence, `skill/skill` and `workspace/workspace` match `origin/master`; full audit 59 covered packages, 0 mismatch. `skill-plus` and `workspace-storage-restore` pass naive `git apply --check` on a fresh base checkout.
