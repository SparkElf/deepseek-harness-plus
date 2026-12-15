---
kind: upgrade-guide
description: "dsh-plus apply fetches the profile store after writing npm patch files to disk; frozen host builds need the 283-or-later carrier plus the host/team script fix."
---

# Plus apply: fetch after npm patches are written to disk

English | [中文](guide.zh.md)

## Change

A frozen/offline profile install reads the pnpm store, which `pnpm fetch` populates. The host release builder (`build-personal-release.sh`) and the team image `apply-plus.sh` ran that fetch before `dsh-plus apply` wrote the npm patches to disk. With the shipped lockfile recording `patchedDependencies`, the early fetch refuses with `ERR_PNPM_PATCH_FILE_PATH_MISSING` because the patch contents are not on disk yet. Releases through 0.2.9-alpha.282 ship a correct lockfile but a build flow whose fetch comes before the patches are written; online installs are unaffected.

The next release (0.2.9-alpha.283) moves the fetch into `dsh-plus apply`: `applySelectedPatches` writes the npm patch files to disk, then fetches the store when the install is frozen/offline, then installs. The host builder and `apply-plus.sh` drop their early fetch and only copy the shipped lockfile before calling apply. Every user of apply gets the correct order from one place.

## Migration

1. Frozen host release builds need `@sparkelf/dsh-plus@0.2.9-alpha.283` or later (the release whose apply owns the fetch) together with the updated `build-personal-release.sh` / `apply-plus.sh` that no longer fetch early. Sync the deploy tools from the repository (`install-deploy-tools.sh --mode copy`).
2. Online installs (`--no-frozen-lockfile`) of any release are unaffected.
3. A custom flow that fetched the profile store before calling apply must drop that fetch; apply fetches after writing the patch files.
