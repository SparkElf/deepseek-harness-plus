---
kind: upgrade-guide
description: "The Plus shipped profile lockfile records patchedDependencies for npm thirdPartyPatches; releases through 0.2.9-alpha.281 ship a lockfile frozen installs must not use."
---

# Plus shipped profile lockfile: npm patches written to disk

English | [中文](guide.zh.md)

## Change

`@sparkelf/dsh-plus` ships a per-edition `profile-lockfile` for `--frozen-lockfile --offline` installs. The distribution patches `@anysearch/anysearch-dsh` through `dshPlus.thirdPartyPatches`; `dsh-plus apply` writes the patch files to disk and records them as `patchedDependencies` in the profile `pnpm-workspace.yaml`. Releases through 0.2.9-alpha.281 generated the shipped lockfile without writing those npm patch files, so the lockfile carries no `patchedDependencies` and every frozen install refuses with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` naming `patchedDependencies`. The defect is in the published tarball's lockfile and cannot be retracted.

The next release (0.2.9-alpha.282) regenerates the lockfile with the npm patch files written to disk: `dsh-plus manifest` calls `materializeProfileNpmPatches`, which shares `apply`'s npm-patch selection (`selectNpmPatchVariant`) and writes the same `patchedDependencies` and patch contents. A frozen install against the shipped lockfile now succeeds; the apply install in the host release build is the regression check.

## Migration

1. Users doing frozen installs from the shipped lockfile must use `@sparkelf/dsh-plus@0.2.9-alpha.282` or later; do not do a frozen install with the lockfile of 281 or earlier. Online installs (`--no-frozen-lockfile`) of any release are unaffected.
2. Host release builds through `build-personal-release.sh --dist-source registry` need no manual step: the shipped lockfile now matches the profile configuration at apply time, so the pre-apply fetch and the apply frozen install succeed.
3. A custom flow that generates a profile with `dsh-plus manifest` now also receives the npm patch contents and `patchedDependencies`; a result with no npm patch is unchanged.
