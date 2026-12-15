# Agent Note: Personal frozen release builds apply the source patches before the profile phase

Status: implemented

English | [中文](2026-12-15-personal-frozen-two-phase-apply.zh.md)

## Problem

The shipped per-edition lockfile records a `pnpmfileChecksum` of the profile `.pnpmfile.cjs`, whose `OMITTED_OFFICIAL` set enumerates the official workspace roster. The lockfile generator enumerates the roster after the distribution's `dsh-source` patches are applied (486 packages), while the single-phase personal `dsh-plus apply` wrote the pnpmfile from the unpatched official checkout (477 packages) and installed the profile before it applied the source patches. The frozen install then refused the shipped lockfile with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` (`pnpmfileChecksum`). The team image already runs apply in two phases (`--source-only` then `--skip-build`), so its profile phase sees the patched roster; the personal host builder and the registry-frozen-apply pre-publish gate ran a single unflagged apply and could not.

## Decision

**The personal host builder and the frozen-apply gate apply in two phases, mirroring the team flow.** `build-personal-release.sh` runs `dsh-plus apply --source-only` (source patches, `build:official`, build marker) and then `dsh-plus apply --skip-build` (profile composition, pnpmfile from the patched roster, frozen install, official links). `registry-frozen-apply.mjs` splits its single apply at phase 5 into the same two invocations. Carrier bytes are unchanged, so the already-packed release tarball remains valid.

## Alternatives considered

**Change `apply` to enumerate the roster after patching inside the single-phase path.** Rejected for this fix: it changes the carrier's apply flow for every consumer and needs another carrier version bump; the two-phase form already exists and is proven by the team image.

**Generate the lockfile checksum from the unpatched roster.** Rejected: the team flow installs after patching, so that would reintroduce the mismatch there.

## Consequences

- The personal frozen build and the frozen-apply gate compare the same patched-roster pnpmfile bytes the shipped lockfile records; the frozen install accepts the shipped lockfile.
- No carrier change: the 0.2.9-alpha.286 tarball built from master with this script fix is the published artifact.
- Single-phase `dsh-plus apply` still writes the unpatched-roster pnpmfile; a consumer that installs before applying the source patches must split the phases.

## Testing

`scripts/deploy/build-release-scripts.spec.ts` pins that `build-personal-release.sh` calls `--source-only` before `--skip-build` and no unflagged single-phase apply remains. `scripts/deploy/registry-frozen-apply.spec.mjs` pins the same ordering in the gate. The end-to-end proof is the registry-frozen-apply gate green on the 286 tarball.