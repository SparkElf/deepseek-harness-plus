# Agent Note: Plus frozen fetch uses the isolated linker and the builder restores the staged carrier

Status: implemented

English | [中文](2026-12-15-plus-frozen-fetch-isolated-carrier-restore.zh.md)

## Problem

Two defects blocked the frozen registry release build once the shipped lockfile carried `patchedDependencies`. First, `dsh-plus apply` fetched the store under the profile's hoisted `nodeLinker`; a hoisted `pnpm fetch` applies patches while laying out `node_modules` and `chdir`s into `node_modules/@anysearch/anysearch-dsh` before that directory exists, failing with `ENOENT` (exit 254). The `anysearch` patch is a valid `thirdPartyPatches` entry and its payload is materialized — the failure is the fetch layout order, not an orphan patch reference. Second, the registry builder stages the carrier `@sparkelf/dsh-plus` into `node_modules` by hand, but the shipped lockfile excludes the carrier self-pin, so the frozen install moves the staged carrier to `node_modules/.ignored` and `check-deploy-pins` can no longer resolve it. The online boot-smoke masked both: an online install resolves the carrier into the lockfile and never runs the hoisted fetch.

## Decision

**The frozen fetch runs under the isolated linker, and the builder restores the staged carrier after apply.** `applySelectedPatches` fetches with `--config.node-linker=isolated`: the isolated fetch only fills the content-addressable store, and the hoisted frozen install then links from that store and applies patches in its own layout pass. `build-personal-release.sh` and `apply-plus.sh` restore the carrier idempotently after apply — when `node_modules/@sparkelf/dsh-plus` is absent and present under `node_modules/.ignored`, move it back. Releases through 0.2.9-alpha.283 ship a correct lockfile but a carrier whose fetch is hoisted and a registry build that loses the staged carrier.

## Alternatives considered

**Fetch under the hoisted linker with a flag that skips patch application.** Rejected: pnpm fetch offers no such flag, and skipping patch validation would bypass the reviewed install model.

**Keep the carrier self-pin in the shipped lockfile.** Rejected: the carrier is unpublished at lockfile-generation time (the chicken-and-egg the carrier exclusion solves); a frozen install would refuse the unpublished pin.

**Re-extract the carrier tarball after install instead of restoring from .ignored.** Rejected as heavier; the moved directory is byte-identical, so restoring it is the idempotent minimal action.

## Consequences

- The frozen registry release build succeeds: isolated fetch fills the store, the hoisted frozen install links and patches, and the restored carrier passes `check-deploy-pins`.
- 0.2.9-alpha.283 and earlier require the 284 carrier (isolated fetch) plus the builder carrier restore to build frozen; online installs of any release are unaffected.
- A hoisted fetch with `patchedDependencies` fails with `ENOENT`/exit 254; a missing carrier fails `check-deploy-pins`. The specs pin the isolated fetch, the carrier restore, and the absent-payload fetch refusal.

## Testing

`packages/bundle/plus/tests/install-merge.spec.ts` pins the source order (materialize → isolated fetch → frozen install) and the isolated-linker flag, plus a real `pnpm fetch` negative control refusing an absent patch payload. `scripts/deploy/build-release-scripts.spec.ts` pins that both builders restore the carrier from `.ignored` and no longer fetch prematurely. The host release build's frozen apply install plus `check-deploy-pins` is the end-to-end regression gate.

## Related

The [apply fetch-after-materialization Agent Note](2026-12-15-plus-apply-fetch-after-materialization.md) owns the fetch ordering; this note owns the fetch linker and the staged-carrier restoration. The [carrier staged-dep ownership note](../process/2026-12-15-carrier-staged-dep-ownership.md) demotes the builder restore to a belt-and-braces duplicate: apply solely owns the staged-carrier guarantee, and the dedup batch owns removing the builder copies.
