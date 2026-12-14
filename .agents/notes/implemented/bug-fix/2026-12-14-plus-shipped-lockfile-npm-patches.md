# Agent Note: Plus shipped profile lockfile materializes npm patches

Status: implemented

English | [中文](2026-12-14-plus-shipped-lockfile-npm-patches.zh.md)

## Problem

The per-edition `profile-lockfile` shipped inside `@sparkelf/dsh-plus` omitted `patchedDependencies`. The distribution's npm patches live in `dshPlus.thirdPartyPatches` (the `anysearch-inject-agents` patch on `@anysearch/anysearch-dsh`, restored by the re-fork), not in `patchSet.entries`. `dsh-plus apply` reads `thirdPartyPatches` through `readPatchSet`, selects the applicable npm patches, and writes `patchedDependencies` into the profile `pnpm-workspace.yaml`; the lockfile generator projected the manifest and wrote the pnpmfile but never materialized those npm patches before `pnpm install --lockfile-only`. A frozen consumer install against the shipped lockfile therefore refused with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` naming `patchedDependencies`. Releases through 0.2.9-alpha.281 carry the defect; the registry frozen path never succeeded (host builds installed online without the shipped lockfile, and the isolated boot-smoke installs online, so both generated a consistent lockfile at install time and masked it).

## Decision

**The CLI `manifest` projection materializes the distribution's npm patches exactly as `apply` does, through one shared selection path.** `selectNpmPatchVariant` in `src/apply.ts` selects one npm patch variant for the profile graph; `apply` selection and the exported `materializeProfileNpmPatches` both call it, then `materializePatchFiles` copies the patch payload and `profilePatchConfiguration` writes `patchedDependencies`. `dsh-plus manifest` calls `materializeProfileNpmPatches` after writing the projection and pnpmfile, so the lockfile generator's `pnpm install --lockfile-only` records the same `patchedDependencies` a frozen consumer install requires.

## Alternatives considered

**Replicate the npm-patch selection in the generator.** Rejected: a second copy of the selection drifts from `apply`, the same failure class as the retired generator-owned pnpmfile template.

**Strip `patchedDependencies` from the profile before the frozen install.** Rejected: it drops the npm patch the distribution ships, changing installed bytes instead of making generation match apply.

**Install the host release online without the shipped lockfile.** Rejected by the deployment owner: it loses the frozen-offline reproducibility proof and registers drift debt.

## Consequences

- Shipped lockfiles of releases through 0.2.9-alpha.281 are unusable for frozen consumers; 0.2.9-alpha.282 regenerates them with `patchedDependencies`, and `latest` moves to 282.
- `dsh-plus manifest` now writes the npm patch payload and `patchedDependencies` into the projected profile; a projection with no npm patch is unchanged.
- The frozen consumer regression gate is a frozen install against the shipped lockfile (the host release build's apply install), which refuses when generation and apply diverge.

## Testing

`packages/bundle/plus/tests/npm-patch-materialization.spec.ts` materializes the real distribution's `anysearch` npm patch into a projected profile and asserts the `patchedDependencies` entry and copied payload; the negative control shows a projection without materialization lacks `patchedDependencies` (the defect); idempotency and the no-npm-patch case are pinned. `scripts/release/generate-profile-lockfile.spec.ts` mock CLI calls `materializeProfileNpmPatches` so the generation path exercises the shared materialization. `apply.spec.ts` and `install-merge.spec.ts` guard the refactored selection.

## Related

The [pnpmfile single-source Agent Note](2026-12-14-plus-shipped-lockfile-pnpmfile-single-source.md) owns the pnpmfile checksum half of the shipped-lockfile frozen contract; this note owns the `patchedDependencies` half.
