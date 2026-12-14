# Agent Note: Plus carrier staged dependency: apply owns the restore, builders keep temporary duplicates

Status: implemented

English | [中文](2026-12-15-carrier-staged-dep-ownership.zh.md)

## Problem

The registry release flow ships a per-edition profile lockfile that excludes the carrier `@sparkelf/dsh-plus` self-pin, because the version being published is not on the registry when the lockfile is generated (the [install-merge wave note](2026-12-14-install-merge-wave-lockfile-abi-gate.md) owns `excludeCarrierSelfPin` and the `file:` integrity impossibility). Four facts pull against each other:

- The shipped lockfile and edition manifest must not pin the carrier (`auditEditionManifest` in `scripts/release/rehearse-release.mjs` reports a `carrier-self-pin` finding), yet the profile boots that carrier as its launcher distribution.
- `projectBundleVersions` in `packages/bundle/plus/src/apply.ts` must resolve the carrier's version for the bundle lock, but the carrier is neither a profile-manifest dependency nor an official workspace roster package; the builders stage it by hand into `node_modules/@sparkelf/dsh-plus` (`build-personal-release.sh`: registry `npm pack` or local-dist pack; `apply-plus.sh`: extraction of the installed distribution).
- The frozen install (`pnpm install --frozen-lockfile --offline`) treats the staged carrier as extraneous because the lockfile excludes it, and moves it to `node_modules/.ignored`.
- The carrier-loss defect and the bundle-resolution refusal share one root: `apply` throws inside `projectBundleVersions` before returning, so the builder-side post-apply restore (#1004) never ran on the frozen path.

With no single owner of the staged-carrier guarantee, every consumer of the frozen flow re-discovers the same failure, and the two builder restore copies drift independently of the apply pass they duplicate.

## Decision

**`dsh-plus apply` solely owns the staged-carrier guarantee; the builder restore copies are belt-and-braces duplicates pending a dedup batch.** The contract: the carrier the builder stages is present at `node_modules/@sparkelf/dsh-plus` when `linkOfficialPackages` and `projectBundleVersions` run, and `apply` guarantees it. `runApply` calls `restoreStagedCarrier` after `applySelectedPatches` (the frozen install) and before the link and bundle lock (#1008): when the carrier is absent at the target and present under `node_modules/.ignored`, it moves it back, idempotently. `projectBundleVersions` resolves a bundle that is neither a manifest dependency nor a roster package from the staged `node_modules/<name>/package.json` when that manifest exists, and refuses otherwise.

Builder staging stays the delivery step that feeds `apply`; it is not a second restore owner. The post-apply restore in `build-personal-release.sh` and `apply-plus.sh` (#1004) is demoted to a belt-and-braces idempotent guard: it duplicates `restoreStagedCarrier`, carries no ownership, and the dedup implementation batch owns its removal together with the retarget of `build-release-scripts.spec.ts`. Until that batch lands, the duplicate is deliberate and annotated.

## Alternatives considered

**Re-add the carrier to the profile manifest as a `file:` staged dependency after install.** Rejected: it changes the manifest/lockfile contract surface — the shipped lockfile excludes the carrier, so a manifest that re-adds it risks an `ERR_PNPM_OUTDATED_LOCKFILE` refusal — and a provisional tarball's recorded `file:` integrity can never match the published tarball that contains the lockfile. Resolving the staged manifest inside `apply` keeps the frozen contract intact and is the smaller change.

**Let each builder restore the carrier on its own.** Rejected: two restore copies are duplicate ownership that drifts independently of the apply pass, and a post-apply restore runs too late because `apply` throws inside the bundle lock before returning (the 0.2.9-alpha.284 frozen failure). One restore point inside `apply` covers every consumer of the frozen flow, including future consumers; the builder copies survive only as annotated belt-and-braces until the dedup batch removes them.

## Consequences

- The same-root defect pair cannot recur through the frozen flow: the carrier is restored before the bundle lock, `check-deploy-pins` finds it after apply, and a bundle absent from the manifest, the roster, and `node_modules` still refuses loudly.
- The builder restore copies are explicit duplicate-ownership debt: the dedup implementation batch owns their removal and the spec retarget, and the registry-flow regression-gate batch owns the inventory-diff pin (single restore point in apply, no builder duplicate) that keeps a re-fork from silently dropping the fix, the same shape as the patchSet inventory guard.
- Single ownership here mirrors the patch model's one-owner-per-file rule that keeps zero-fuzz replay clean ([session-query official-base note](../bug-fix/2026-12-14-session-query-patch-official-base.md)); the shared carrier manifest itself stays under the [shared-manifest commit-ownership check](2026-12-15-shared-manifest-commit-ownership-check.md) whenever a release bump stages it.

## Testing

`packages/bundle/plus/tests/apply.spec.ts` pins the staged-carrier resolution from `node_modules` when the manifest excludes the self-pin, the absent-bundle refusal, and the source order (install → `restoreStagedCarrier` → `linkOfficialPackages`) with the idempotent `.ignored` restore. `scripts/deploy/build-release-scripts.spec.ts` pins the two builder restore copies as they stand; the dedup batch retargets those assertions at the single restore point. The host release build's frozen apply install plus `projectBundleVersions` plus `check-deploy-pins` is the end-to-end regression gate.

## Related

The [apply staged-carrier resolution note](../bug-fix/2026-12-15-plus-apply-staged-carrier-resolution.md) owns the apply-internal restore and staged-manifest resolution mechanics (#1008); the [frozen fetch isolated-linker note](../bug-fix/2026-12-15-plus-frozen-fetch-isolated-carrier-restore.md) owns the fetch linker and the builder-side restore as shipped (#1004); this note is the single ownership authority above both. The [install-merge return-to-apply note](2026-12-14-plus-install-merge-return-apply.md) owns apply's single install pass and edition projection, and the [install-merge wave note](2026-12-14-install-merge-wave-lockfile-abi-gate.md) owns the carrier self-pin exclusion rationale.