# Agent Note: Register fork edits to official client packages in the Plus patch set

Status: implemented

English | [中文](2026-12-07-plus-patchset-official-client-edits.zh.md)

## Problem

A Plus mirror is reconstructed from the exact official base revision plus the registered patch set, so a fork edit to an official base package that is not registered — or whose registered patch no longer reproduces master — is lost when the mirror is rebuilt. The [ranged patch-set distribution note](../architecture/2026-08-29-ranged-plus-patchset-distribution.md) owns that mechanism; this note records the client-package registration it requires. Four client packages had this gap:

- `packages/client/ui-tool` (#542 tool-failure copy localization and its DetailsRow/SearchRow wiring) had no patch-set entry at all.
- `packages/client/ui-conversation` (#542 `locales.ts` Chinese `tool.sessionQuery.failure.*` / `tool.search.failure.timeout` entries) had no entry; a registration audit of all 435 official base packages found it as the only modified official package with no covering patch path.
- `packages/client/ui-workspace` and `packages/client/ui-subagent` had entries, but their patches predated #529 and did not reproduce master: the workspace union left nine files differing (including the `Rows.module.css` corner-ring), and the subagent patch missed the `SubagentCatalog.module.css` corner-ring and its companion edits.

`packages/client/ui-workspace` is covered by three overlapping entries (`workspace-newsession-ordinary-origin`, `workspace-hide-group-rooms`, `client-ui-workspace-plus`), so its patch cannot be a full base→master diff: that double-covers files the siblings already patch and fails to apply after them.

## Decision

**Register the two unregistered packages as source-linked entries.** `client-ui-tool-plus` and `client-ui-conversation-plus` use `target.kind: dsh-source` with `republish: false`, following `tool-session-query-plus`: neither `@sparkelf/dsh-client-ui-tool` nor `@sparkelf/dsh-client-ui-conversation` is published, and `linkOfficialPackages` links the patched official workspace from the mirror source into the profile after install. Each patch is the full `git diff <base> master -- <package>/` because each package has exactly one entry.

**Regenerate the single-entry subagent patch as the full base→master diff.** `client-ui-subagent-plus` is the only entry covering `packages/client/ui-subagent`, so the full diff reproduces master without overlap.

**Generate the overlapping workspace patch against the post-sibling state.** `client-ui-workspace-plus.patch` is the diff from (base + `workspace-newsession-ordinary-origin` + `workspace-hide-group-rooms`) to master, restricted to `packages/client/ui-workspace`. It applies after its siblings in patch-set order and carries only the files they leave unreproduced, so the three together reproduce master with no conflicting hunk.

**Verify by replicating the real apply, not a naive one.** The acceptance check reproduces `preflightSourcePatches`: an isolated index seeded by `read-tree HEAD`, then every `dsh-source` patch applied in manifest order with `git apply --cached --3way`, then each covered official package's source compared file-by-file to `origin/master`. A naive working-tree `git apply` gated by `--check` is not equivalent — `--3way` merges overlapping hunks through blob hashes that `--check` rejects — and reports false failures.

## Alternatives considered

**Full base→master diff for `client-ui-workspace-plus`.** Rejected: it re-covers `navigation.ts`/`tree.ts` and other files the two sibling entries already patch, so it fails to apply after them. The post-sibling diff is the only form that composes.

**Add `ui-tool`/`ui-conversation` to `PATCHED_WORKSPACES` and republish.** Rejected: both are source-linked official client packages with no `@sparkelf` publication; the established `republish: false` pattern reaches the runtime through `linkOfficialPackages` without publishing a new package.

**Fix every stale covered package in this change.** Rejected for scope: the staleness audit also flagged `packages/interaction/permission-presets` (one test file) and `packages/workspace/workspace` (five files) as covered-but-not-reproducing master. Both are pre-existing, outside the named client-package gap, and need their own overlap analysis; they are listed for a follow-up rather than folded in here.

## Consequences

The mirror rebuild reproduces master for `ui-tool`, `ui-conversation`, `ui-workspace`, and `ui-subagent`, so the Chinese tool-failure copy and the avatar corner-ring survive a rebuild. The registration audit reports zero uncovered modified official packages. The two pre-existing stale covered packages it flagged (`permission-presets`, `workspace`) are registered by the [stale-pair follow-up](2026-12-07-plus-patchset-permission-workspace-stale.md).

## Testing

- `verify-plus-governance` passes with the two new `republish: false` entries.
- `packages/bundle/plus/tests` — 101 passed, 5 skipped.
- Byte-for-byte reproduction: each of the four packages, after the real `--cached --3way` apply sequence, matches `origin/master` for every tracked source file (definitive audit: 63 source entries, 0 apply failures, the four packages absent from the mismatch list).
