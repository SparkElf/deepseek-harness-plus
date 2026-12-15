# Agent Note: One source for image plugin pins and changed-only Plus bumps

Status: implemented

English | [中文](2026-12-15-pin-single-source-and-member-bumps.zh.md)

## Problem

Two places hand-copied the same plugin versions: the image's `images/workspace/context/profile-defaults/plugin-pins.json` (with a mirrored copy in the dataops repository) and the distribution's `packages/bundle/plus/package.json` `dshPlus.profile.dependencies`. Raising one plugin version meant editing both repositories and refreshing the `inputs.lock.json` digest row. `pin-plus-plugins.mjs` rewrote the tarball metadata from that table and then verified the installed tree against it, even though every row already matched the distribution's own dependencies.

Separately, `bump-plus.mjs` moved the distribution and all nine `packages/plus/*` members to one version on every release, even when only one member changed. No governance check requires those members to share a version; only the official `@deepseek-ai` packages are pinned to the runtime version.

## Decision

`packages/bundle/plus/package.json` `dshPlus.profile.dependencies` is the single plugin-version source. The image `plugin-pins.json` and `pin-plus-plugins.mjs` are deleted from both repositories; the Dockerfile no longer copies or rewrites tarball metadata, and the post-install pin verifier and stage-gate pin-guard calls are removed. `build-workspace-final.sh` reads `version_pins` directly from the packed tarball's `dshPlus.profile.dependencies` and passes them to `verify-workspace-image.mjs`, which now builds its expected-version map from `--version-pins` (no pins file). `build-dataops-workspace.sh` no longer copies a pin file into the Plus build context, `box-build-arm-repro.sh` drops its pin-table prechecks, and the `inputs.lock.json` rows for both deleted files are removed.

`bump-plus.mjs` bumps the distribution and only the members whose files under `packages/plus/<member>` changed since the previous release commit (or a `--since` ref / explicit `--members` list). Unchanged members keep their version; only the changed members' distribution dependency ranges and profile pins move to the new version.

## Alternatives considered

**Generate one checked-in pin file from the other.** Rejected: it still leaves a digest row and two files to refresh; reading the tarball's own metadata at build time removes the duplicate entirely.

**Keep per-repo override for DataOps-only plugin fixes.** Rejected: a plugin fix now ships through the normal Plus release (`bump-plus` + `publish-plus`), which keeps the image and the reviewed package version the same without a second table.

**Keep bumping every member to one version.** Rejected: it publishes unchanged packages under every new version and forces every profile pin to move; no check requires the shared line.

## Consequences

A plugin version bump happens once, in the Plus bundle manifest; both repositories' image builds consume it from the tarball tarball metadata, and `inputs.lock.json` no longer tracks a pin file. A release only publishes the distribution plus the members that actually changed, and unchanged member pins stay valid. `bump-plus.mjs` fails loudly when it cannot find the previous release commit instead of silently bumping every member; `--since` or `--members` supplies the baseline.

## Testing

`scripts/release/bump-plus.spec.ts` proves unchanged members stay untouched, changed members and their pins/ranges move, dry-run writes nothing, and an unknown member name is refused. `scripts/verify-workspace-image-dynamic-pins.spec.mjs` proves expected versions come from `--version-pins` and the image carries no checked-in pin override. The workspace image build scripts pass `node --check` / `bash -n`; the dataops mirror changes were applied to its own worktree.

## Related

- [Build and release flow simplification](2026-12-15-build-flow-simplify.md) removes the duplicate release entrypoints and pre-gates.
