# Agent Note: Register the stale permission-presets and workspace fork edits in the Plus patch set

Status: implemented

English | [中文](2026-12-07-plus-patchset-permission-workspace-stale.zh.md)

## Problem

A Plus mirror is reconstructed from the exact official base revision plus the registered patch set, so a fork edit to an official base package whose registered patch no longer reproduces master is lost when the mirror is rebuilt. The [ranged patch-set distribution note](../architecture/2026-08-29-ranged-plus-patchset-distribution.md) owns that mechanism; the [client-package registration note](2026-12-07-plus-patchset-official-client-edits.md) deferred exactly these two covered-but-stale republished packages for a follow-up, and this note records that follow-up.

- `packages/interaction/permission-presets` is covered by the single entry `approval-allow-policy`, whose patch carries `src/index.ts` but not `tests/permission-presets.spec.ts`. #531 added the `retired preset identities in stored sessions` describe block (+29 lines) to that test file without extending the patch, so a mirror rebuild drops it.
- `packages/workspace/workspace` is covered by two entries, `workspace-bootstrap-ordinary-origin` and `workspace-storage-restore`. #510 added the `workspace/session-archive-admission` waterfall seam to `src/index.ts` (+24), `tests/workspace.spec.ts` (+54), and the three READMEs, but registered none of it; the two patches still apply cleanly yet leave five files differing from master.

Both workspace entries patch `src/index.ts`, and `workspace-storage-restore`'s `src/index.ts` section was byte-identical to `workspace-bootstrap-ordinary-origin`'s, so a full base→master diff for the last entry would double-cover the sibling's hunks and fail to apply after it.

## Decision

**Extend the single permission-presets entry with the missing test segment.** `approval-allow-policy` is the only entry covering `packages/interaction/permission-presets` and its patch never touches the test file, so the missing delta is the plain `git diff <base> master -- tests/permission-presets.spec.ts`. Appending that segment leaves the `packages/bundle/base` and `packages/interaction/user-approval` segments untouched, and all three packages still reproduce master.

**Regenerate the last workspace sibling as the post-sibling diff.** `workspace-storage-restore.patch` becomes the diff from (base + `workspace-bootstrap-ordinary-origin`) to master, restricted to `packages/workspace/workspace/`. It applies after bootstrap in patch-set order and carries everything bootstrap leaves unreproduced: the full test delta (+159 = the original storage-restore +105 and the archive-admission +54), the archive-admission `src/index.ts` delta (+24), and the three READMEs. This also removes the redundant `src/index.ts` section that duplicated bootstrap. Its `retireWhen` is broadened to name both behaviors it now carries, so a future retirement does not drop the archive-admission seam.

**Keep the existing republish semantics.** Both packages are republished (`@sparkelf/dsh-permission-presets`, `@sparkelf/dsh-workspace`); neither entry carries `republish: false`, and extending them changes no redirect. No new source-linked entry is introduced.

**Verify by replicating the real apply, not a naive one.** The acceptance check reproduces `preflightSourcePatches`: an isolated index seeded by `read-tree <base>`, then every `dsh-source` patch applied in id order with `git apply --cached --3way`, then each covered package compared file-by-file to `origin/master`. A naive working-tree `git apply --check` is not equivalent — `--3way` merges overlapping hunks through blob hashes that `--check` rejects. Each regenerated patch is also confirmed to pass naive `git apply --check` on a fresh base checkout, which is what `sourcePatchState` requires to classify it as pending.

## Alternatives considered

**Full base→master diff for `workspace-storage-restore`.** Rejected: it re-covers the `src/index.ts` hunks `workspace-bootstrap-ordinary-origin` already patches, so it fails to apply after the sibling. The post-sibling diff is the only form that composes, matching the `client-ui-workspace-plus` precedent.

**A separate `workspace-archive-admission` entry.** Rejected: a new id sorts before bootstrap and would split the test file across two entries, re-creating the overlap the post-sibling form avoids.

**Fix every stale covered package in this change.** Rejected for scope: the full audit also flags `packages/client/ui-sidebar-documentpreview` (eight files) and `packages/experimental/liveshare` (`package.json`) as covered-but-not-reproducing master. Both are pre-existing at `origin/master`, outside the named pair, and registered by the [document-preview/LiveShare follow-up](2026-12-07-plus-patchset-docprev-liveshare-edition-specs.md).

## Consequences

The mirror rebuild reproduces master for `packages/interaction/permission-presets` and `packages/workspace/workspace`, so the retired-preset-identity tests and the archive-admission seam survive a rebuild. The full `--3way` audit applies all 64 source entries with zero failures and leaves only the two out-of-scope packages mismatched. Three edition-projection specs (`edition-bundles-resolve`, `review-env-editions`, `super-assistant-editions`) are red on pristine `origin/master` from the ui-skill-center 138 bump and official-bundles changes; they are baseline failures unrelated to this patch-set change.

## Testing

- `verify-plus-governance` passes.
- Patch-reproduction specs `apply`, `patches`, `apply-marker`, `anchor`, `editions` — 36 passed, 1 skipped.
- Byte-for-byte reproduction: after the real `--cached --3way` apply sequence, `permission-presets`, `workspace`, `bundle/base`, and `user-approval` each match `origin/master` for every tracked file (full audit: 64 source entries, 0 apply failures, the two named packages absent from the mismatch list).
