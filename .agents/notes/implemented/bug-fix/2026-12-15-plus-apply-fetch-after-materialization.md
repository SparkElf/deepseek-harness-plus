# Agent Note: Plus apply fetches the profile store after materializing npm patches

Status: implemented

English | [中文](2026-12-15-plus-apply-fetch-after-materialization.zh.md)

## Problem

A frozen/offline profile install reads the pnpm store, so the store must be populated by `pnpm fetch` first. The host release builder and the team image `apply-plus.sh` ran that fetch before `dsh-plus apply` materialized the npm patches. Once the shipped lockfile recorded `patchedDependencies` (the `anysearch` third-party patch), the premature fetch refused with `ERR_PNPM_PATCH_FILE_PATH_MISSING`: the lockfile names a patch payload that does not exist on disk until `materializePatchFiles` copies it. The online boot-smoke masked the defect because an online install carries no shipped lockfile and never validates `patchedDependencies`; only the frozen consumer path (the host release build) hit it. Releases through 0.2.9-alpha.282 ship a correct lockfile but a build chain whose fetch precedes materialization.

## Decision

**`dsh-plus apply` owns the fetch inside its install pass, after the npm patches are materialized.** `applySelectedPatches` runs `materializePatchFiles` and `profilePatchConfiguration`, then — when the profile carries a lockfile and the install is frozen/offline — runs `pnpm fetch` to populate the store, then the frozen install. The host builder and `apply-plus.sh` drop their premature fetch and only copy the shipped lockfile before calling apply. Every apply consumer (personal mirror, team image, future editions) gets the fetch in the correct order from one place.

## Alternatives considered

**Materialize the patches in the host builder before its fetch.** Rejected: it fixes only the personal host script; the team image `apply-plus.sh` keeps its premature fetch and does not benefit, and projecting the manifest to materialize would write a carrier self-pin that conflicts with the carrier-excluded shipped lockfile.

**Fetch with a flag that skips patch validation.** Rejected: it bypasses the reviewed install model instead of ordering the steps correctly.

## Consequences

- The frozen consumer install (host release build) succeeds: fetch sees the materialized `patchedDependencies` payload, then the offline install reads the populated store.
- 0.2.9-alpha.282 and earlier ship a correct lockfile but require the 283 carrier (apply owns fetch) plus the host/team script fix to build frozen; online installs of any release are unaffected.
- A fetch before materialization refuses with `ERR_PNPM_PATCH_FILE_PATH_MISSING`; the negative-control spec pins that refusal.

## Testing

`packages/bundle/plus/tests/install-merge.spec.ts` pins the source order (materialize → fetch → frozen install) and runs a real `pnpm fetch` negative control: a lockfile whose `patchedDependencies` payload is absent refuses with `ERR_PNPM_PATCH_FILE_PATH_MISSING`. `scripts/deploy/build-release-scripts.spec.ts` pins that the host builder and `apply-plus.sh` no longer fetch prematurely and still copy the shipped lockfile. The host release build's frozen apply install is the end-to-end regression gate.

## Related

The [shipped-lockfile npm-patches Agent Note](2026-12-14-plus-shipped-lockfile-npm-patches.md) owns the `patchedDependencies` content; this note owns the fetch ordering that lets a frozen consumer install it.
