---
kind: upgrade-guide
description: "The Plus shipped profile lockfile records patchedDependencies for npm thirdPartyPatches; releases through 0.2.9-alpha.281 ship a lockfile frozen consumers must not use."
---

# Plus shipped profile lockfile: npm patches materialized

English | [中文](guide.zh.md)

## Change

`@sparkelf/dsh-plus` ships a per-edition `profile-lockfile` for `--frozen-lockfile --offline` installs. The distribution patches `@anysearch/anysearch-dsh` through `dshPlus.thirdPartyPatches`, which `dsh-plus apply` materializes as `patchedDependencies` in the profile `pnpm-workspace.yaml`. Releases through 0.2.9-alpha.281 generated the shipped lockfile without materializing those npm patches, so the lockfile carries no `patchedDependencies` and every frozen consumer install refuses with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` naming `patchedDependencies`. The defect is in the published tarball's lockfile and cannot be retracted.

The next release (0.2.9-alpha.282) regenerates the lockfiles with the npm patches materialized: `dsh-plus manifest` calls `materializeProfileNpmPatches`, which shares `apply`'s npm-patch selection (`selectNpmPatchVariant`) and writes the same `patchedDependencies` and patch payload. A frozen install against the shipped lockfile now succeeds; the host release build's apply install is the regression gate.

## Migration

1. Consumers that frozen-install from the shipped lockfile must use `@sparkelf/dsh-plus@0.2.9-alpha.282` or later; do not frozen-install the lockfile of 281 or earlier. Online installs (`--no-frozen-lockfile`) of any release are unaffected.
2. Host release builds through `build-personal-release.sh --dist-source registry` need no manual step: the shipped lockfile now matches the apply-time profile configuration, so the pre-apply fetch and the apply frozen install succeed.
3. A custom flow that projects a profile with `dsh-plus manifest` now also receives the npm patch payload and `patchedDependencies`; a projection with no npm patch is unchanged.
