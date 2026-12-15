# Agent Note: Plus carrier staged dependency: apply owns the restore, builders keep temporary duplicate code

Status: implemented

English | [中文](2026-12-15-carrier-staged-dep-ownership.zh.md)

## Problem

The registry release flow ships a per-edition profile lockfile that excludes the carrier `@sparkelf/dsh-plus` self-pin, because the version being published is not on the registry when the lockfile is generated (the [install-merge wave note](2026-12-14-install-merge-wave-lockfile-abi-gate.md) explains `excludeCarrierSelfPin` and why `file:` integrity cannot hold). Four things conflict with each other:

- The shipped lockfile and edition manifest must not pin the carrier (`auditEditionManifest` in `scripts/release/rehearse-release.mjs` reports a `carrier-self-pin` finding), yet the profile boots that carrier as its launcher distribution.
- `projectBundleVersions` in `packages/bundle/plus/src/apply.ts` must resolve the carrier's version for the bundle lock, but the carrier is neither a profile-manifest dependency nor an official workspace roster package; the builders stage it by hand into `node_modules/@sparkelf/dsh-plus` (`build-personal-release.sh`: registry `npm pack` or local-dist pack; `apply-plus.sh`: extraction of the installed distribution).
- The frozen install (`pnpm install --frozen-lockfile --offline`) treats the staged carrier as extraneous because the lockfile excludes it, and moves it to `node_modules/.ignored`.
- The carrier-loss defect and the bundle-resolution refusal have the same cause: `apply` throws inside `projectBundleVersions` before returning, so the builder-side restore after apply (#1004) never ran on the frozen-install path.

With no single owner for the staged-carrier guarantee, every user of the frozen-install flow runs into the same failure again, and the two builder restore copies change independently and can get out of sync with the apply flow they duplicate.

## Decision

**`dsh-plus apply` alone owns the guarantee that the staged carrier is present; the restore copies in the builders are extra safety duplicates to be removed in a dedup batch.** The agreement: the carrier the builder stages must be present at `node_modules/@sparkelf/dsh-plus` when `linkOfficialPackages` and `projectBundleVersions` run, and `apply` guarantees it. `runApply` calls `restoreStagedCarrier` after `applySelectedPatches` (the frozen install) and before the link and bundle lock (#1008): when the carrier is absent at the target and present under `node_modules/.ignored`, it moves it back, and doing so twice has the same result. `projectBundleVersions` resolves a bundle that is neither a manifest dependency nor a roster package from the staged `node_modules/<name>/package.json` when that manifest exists, and refuses otherwise.

Builder staging stays the delivery step that gives the carrier to `apply`; it is not a second place responsible for the restore. The restore after apply in `build-personal-release.sh` and `apply-plus.sh` (#1004) is changed to an extra duplicate safety check: it duplicates `restoreStagedCarrier`, carries no ownership, and the dedup implementation batch owns removing it together with retargeting the assertion in `build-release-scripts.spec.ts`. Until that batch lands, the duplicate is deliberate and annotated.

## Alternatives considered

**Re-add the carrier to the profile manifest as a `file:` staged dependency after install.** Rejected: it changes the manifest/lockfile agreement — the shipped lockfile excludes the carrier, so a manifest that adds it back risks an `ERR_PNPM_OUTDATED_LOCKFILE` refusal — and a provisional tarball's recorded `file:` integrity can never match the published tarball that contains the lockfile. Resolving the staged manifest inside `apply` keeps the frozen-install agreement intact and is the smaller change.

**Let each builder restore the carrier on its own.** Rejected: two restore copies are duplicate implementations that change with the apply flow and can get out of sync with it; and a restore after apply runs too late because `apply` throws inside the bundle lock before returning (the 0.2.9-alpha.284 frozen-install failure). One restore point inside `apply` covers every user of the frozen-install flow, including future ones; the builder copies survive only as annotated extra safety copies until the dedup batch removes them.

## Consequences

- The two defects with the same cause cannot recur through the frozen-install flow: the carrier is restored before the bundle lock, `check-deploy-pins` finds it after apply, and a bundle absent from the manifest, the roster, and `node_modules` still refuses with a clear error.
- The builder restore copies are explicitly marked duplicate implementations waiting for cleanup: the dedup implementation batch owns removing them and retargeting the tests, and the registry-flow regression-check batch owns an inventory diff check (one restore point in apply, no builder duplicate) that stops a re-fork from silently dropping the fix, the same pattern as the patchSet inventory check.
- This single ownership follows the patch model's one-owner-per-file rule, which keeps patches applying directly to the official source with no manual changes on replay ([session-query official-base note](../bug-fix/2026-12-14-session-query-patch-official-base.md)); whenever a release version bump stages the shared carrier manifest, it remains subject to the [shared-manifest commit-ownership check](2026-12-15-shared-manifest-commit-ownership-check.md).

## Testing

`packages/bundle/plus/tests/apply.spec.ts` pins these checks: resolving the staged carrier from `node_modules` when the manifest excludes the self-pin, refusing when the bundle is absent, the order of operations (install → `restoreStagedCarrier` → `linkOfficialPackages`), and the repeatable `.ignored` restore. `scripts/deploy/build-release-scripts.spec.ts` pins the two builder restore copies as they currently stand; the dedup batch retargets those assertions at the single restore point. The frozen apply install in a host release build, plus `projectBundleVersions` and `check-deploy-pins`, together form the end-to-end regression check.

## Related

The [apply staged-carrier resolution note](../bug-fix/2026-12-15-plus-apply-staged-carrier-resolution.md) explains the restore inside apply and staged-manifest resolution (#1008); the [frozen fetch isolated-linker note](../bug-fix/2026-12-15-plus-frozen-fetch-isolated-carrier-restore.md) explains the fetch linker and the builder-side restore as shipped (#1004); this note is the single ownership authority above both. The [install-merge return-to-apply note](2026-12-14-plus-install-merge-return-apply.md) explains apply's single install pass and edition projection, and the [install-merge wave note](2026-12-14-install-merge-wave-lockfile-abi-gate.md) explains why the carrier self-pin is excluded.
