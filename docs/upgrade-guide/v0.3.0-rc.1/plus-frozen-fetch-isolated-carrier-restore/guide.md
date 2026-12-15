---
kind: upgrade-guide
description: "Plus frozen installs fetch with the isolated linker and the registry builder restores the staged carrier; frozen host builds need the 284-or-later carrier plus the builder fix."
---

# Plus frozen fetch: isolated linker and carrier restore

English | [中文](guide.zh.md)

## Change

Once the shipped lockfile carries `patchedDependencies`, two defects block the registry-based frozen release build. `dsh-plus apply` fetched the store under the profile's hoisted `nodeLinker`; a hoisted `pnpm fetch` applies patches while laying out `node_modules` and changes into a package directory that does not exist yet (`ENOENT`, exit 254). Also, the registry builder stages the carrier `@sparkelf/dsh-plus` by hand, but the shipped lockfile excludes the carrier self-pin, so the frozen install moves the staged carrier to `node_modules/.ignored` and `check-deploy-pins` cannot find it. The online boot-smoke misses both problems: an online install resolves the carrier into the lockfile and never runs a hoisted fetch.

The next release (0.2.9-alpha.284) fetches under `--config.node-linker=isolated` (the isolated fetch fills the content-addressable store; the hoisted frozen install links from it and applies patches during its own install), and `build-personal-release.sh` / `apply-plus.sh` restore the carrier from `.ignored` after apply, with the same result if run twice.

## Migration

1. Frozen host release builds need `@sparkelf/dsh-plus@0.2.9-alpha.284` or later (the release whose apply fetches with the isolated linker) together with the updated `build-personal-release.sh` / `apply-plus.sh` that restore the staged carrier. Sync the deploy tools from the repository (`install-deploy-tools.sh --mode copy`).
2. Online installs (`--no-frozen-lockfile`) of any release are unaffected.
3. A custom frozen install flow must fetch with the isolated linker and restore the staged carrier after install; a hoisted fetch with `patchedDependencies` fails with `ENOENT`.
