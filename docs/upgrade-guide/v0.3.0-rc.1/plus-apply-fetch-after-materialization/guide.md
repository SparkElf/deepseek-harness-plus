---
kind: upgrade-guide
description: "dsh-plus apply fetches the profile store after materializing npm patches; frozen host builds need the 283 carrier plus the host/team script fix."
---

# Plus apply: fetch after npm-patch materialization

English | [中文](guide.zh.md)

## Change

A frozen/offline profile install reads the pnpm store, which `pnpm fetch` populates. The host release builder (`build-personal-release.sh`) and the team image `apply-plus.sh` ran that fetch before `dsh-plus apply` materialized the npm patches. With the shipped lockfile recording `patchedDependencies`, the premature fetch refuses with `ERR_PNPM_PATCH_FILE_PATH_MISSING` because the patch payload is not on disk yet. Releases through 0.2.9-alpha.282 ship a correct lockfile but a build chain whose fetch precedes materialization; online installs are unaffected.

The next release (0.2.9-alpha.283) moves the fetch into `dsh-plus apply`: `applySelectedPatches` materializes the npm patches, then fetches the store when the install is frozen/offline, then installs. The host builder and `apply-plus.sh` drop their premature fetch and only copy the shipped lockfile before calling apply. Every apply consumer gets the correct order from one place.

## Migration

1. Frozen host release builds need `@sparkelf/dsh-plus@0.2.9-alpha.283` or later (the carrier whose apply owns the fetch) together with the updated `build-personal-release.sh` / `apply-plus.sh` that no longer fetch prematurely. Sync the deploy tools from the repository (`install-deploy-tools.sh --mode copy`).
2. Online installs (`--no-frozen-lockfile`) of any release are unaffected.
3. A custom flow that fetched the profile store before calling apply must drop that fetch; apply fetches after materializing the patches.
