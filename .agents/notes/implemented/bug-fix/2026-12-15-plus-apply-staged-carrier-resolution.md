# Agent Note: Plus apply restores the staged carrier and resolves its bundle version

Status: implemented

English | [中文](2026-12-15-plus-apply-staged-carrier-resolution.zh.md)

## Problem

The frozen registry release build failed at the bundle lock after the official build succeeded. The shipped lockfile excludes the carrier `@sparkelf/dsh-plus` self-pin (the unpublished-pin chicken-and-egg), so the frozen install moves the builder's manually staged `node_modules/@sparkelf/dsh-plus` to `node_modules/.ignored`, and `projectBundleVersions` then refuses the carrier bundle: it is neither a profile manifest dependency nor an official workspace package. The builder's carrier restore ran after `dsh-plus apply` returned, but `apply` throws inside `projectBundleVersions` before returning, so the restore never ran. The online boot-smoke masked it because an online install resolves the carrier into the lockfile and keeps it. Releases through 0.2.9-alpha.284 ship the isolated-fetch fix but still lack the apply-internal carrier restoration and bundle resolution.

## Decision

**`dsh-plus apply` restores the staged carrier inside the apply pass and resolves its bundle version from the staged manifest.** `runApply` calls `restoreStagedCarrier` after `applySelectedPatches` (the frozen install) and before `linkOfficialPackages`/`projectBundleVersions`: when `node_modules/@sparkelf/dsh-plus` is absent and present under `node_modules/.ignored`, move it back (idempotent). `projectBundleVersions`, when a bundle is neither a manifest dependency nor a roster package, resolves it from `node_modules/<name>/package.json` if that staged manifest exists — the staged distribution carrier case — before refusing. The builder scripts' post-apply restore remains as a belt-and-braces idempotent guard.

## Alternatives considered

**Re-add the carrier as a file: dependency to the profile manifest after install.** Rejected: it changes the manifest/lockfile contract surface (the frozen lockfile excludes the carrier) and risks an outdated-lockfile refusal; resolving the staged manifest is the smaller, design-consistent change.

**Restore the carrier only in the builder scripts after apply.** Rejected: apply throws inside the bundle lock before returning, so a post-apply restore is too late — the root cause of the 284 failure.

## Consequences

- The frozen registry release build completes: the carrier is restored before the bundle lock, its version resolves from the staged manifest, and `check-deploy-pins` finds `node_modules/@sparkelf/dsh-plus`.
- 0.2.9-alpha.284 and earlier require the 285 carrier (apply-internal restore + staged resolution) to build frozen; online installs of any release are unaffected.
- A bundle absent from the manifest, the roster, and node_modules still refuses (the staged fallback only resolves a manifest that exists).

## Testing

`packages/bundle/plus/tests/apply.spec.ts` pins `projectBundleVersions` resolving the staged carrier from node_modules when the manifest excludes its self-pin, the absent-bundle refusal still holding, and the source order (install → restoreStagedCarrier → linkOfficialPackages) with the idempotent .ignored restore. The host release build's frozen apply install plus `projectBundleVersions` plus `check-deploy-pins` is the end-to-end regression gate.

## Related

The [frozen fetch isolated-linker Agent Note](2026-12-15-plus-frozen-fetch-isolated-carrier-restore.md) owns the fetch linker and the builder-side restore; this note owns the apply-internal restoration and bundle resolution that make the frozen build complete. The [carrier staged-dep ownership note](../process/2026-12-15-carrier-staged-dep-ownership.md) is the ownership authority: apply solely owns the staged-carrier guarantee, and the builder restore is a belt-and-braces duplicate pending the dedup batch.
