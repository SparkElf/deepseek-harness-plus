# Agent Note: Release families attribute workspace manifests by npm scope

Status: implemented

English | [中文](2026-12-07-release-family-scope-attribution.zh.md)

## Problem

The fork tree carries two publish scopes: the official `@deepseek-ai` packages and the Plus `@sparkelf` distribution, plugins, and patch packages under `packages/bundle/plus`, `packages/plus/*`, and `patches/npm/*`. The re-fork alignment ([gate machinery mirror alignment](2026-12-01-gate-machinery-mirror-alignment.md)) rewrote `scripts/release/families.ts` to the upstream two-family form, dropping `PlusFamily` and the ownership hooks while the `@sparkelf` manifests stayed in the workspace. The `dsh` globs (`packages/*/*/package.json`, `apps/*/package.json`) select those manifests, and the hard `@deepseek-ai` name check fails `release:verify --family dsh` on `packages/bundle/plus/package.json`. `releaseFamily('plus')` resolves to nothing, so `ship.ts` (whose default family is `plus`), `local-publish.ts --family plus`, and `sync-plus-mirror.ts` cannot run. The Plus stale-build gate and the fork payload policy (`validateTarballPayload`) left with the family.

## Decision

`families.ts` owns three families — `dsh`, `plus`, `vendor` — and attributes members by npm scope. The base `ReleaseFamily` declares `packageScope`; `members()` skips a manifest whose scope another registered family owns and refuses a scope no family owns, so a misnamed official package still fails loud. `DshFamily` keeps the broad workspace globs and owns `@deepseek-ai/`; `VendorFamily` is unchanged. `PlusFamily` owns `@sparkelf/` with patterns `packages/plus/*/package.json`, `packages/bundle/plus/package.json`, `patches/npm/*/package.json`, tag prefix `plus-npm-v`, and per-package version lines: a patch package's version names the runtime it patches, so it stays behind when only the distribution advances. The alpha/canary channel dist-tag mapping is one `channelDistTag` helper shared by `dsh` and `plus`. `PlusFamily.verifyBuildArtifacts` compares each member's newest `lib/` mtime against its newest `src/` mtime and refuses a pack without a build; `validatePayload` enforces the restored fork policy (`validateTarballPayload` in `scripts/publication-payload.ts`): built artifacts only, never source or map intermediates. The installed entry is `@sparkelf/dsh-plus` `lib/bin.js`. `publish-plus.mjs` remains the distribution's direct publisher with `workspace:` ranges expanded; the family owns the same member set for verification, bumping, packing, and mirror sync. `sync-plus-mirror.ts` runs `main()` only under `isEntry`, so importing `plusMemberNamesAt` in a spec does not start a mirror sync. `discoverNpmBaselineManifests` excludes the Plus family's patterns, so the official baseline publisher discovers only `@deepseek-ai` manifests.

## Alternatives considered

**Directory negation in the dsh globs.** Excluding `packages/plus/**` and `packages/bundle/plus/**` from the patterns fixes the scan but hardcodes Plus directories into the official family: a new Plus directory needs edits in two families, and an `@deepseek-ai` package placed under a Plus directory would drop out of its own release. The npm scope is the publish authority; directories only select candidates.

**Skip every foreign name silently.** The pre-alignment `ownsPackage` form skipped any non-`@deepseek-ai` name, so a typo-scoped official package would vanish from the release without a diagnostic. The registry lookup skips only scopes a registered family owns.

**Leave Plus without a family.** `publish-plus.mjs` alone publishes the distribution, but `ship.ts`, `local-publish.ts`, and `sync-plus-mirror.ts` resolve members through `releaseFamily('plus')`, and `bump-plus.mjs` already carries a hand-written member list that drifted once. One family authority serves every consumer.

## Consequences

`release:verify --family dsh` passes with the official set only; `--family plus` verifies the distribution, plugins, and patch packages across their independent version lines. The Plus ship/local-publish/mirror-sync chain resolves again, and a Plus pack demands a current build and a source/map-free payload. `families.spec.ts` guards the negative case on the real tree (no `@sparkelf` member in `dsh`), the scope attribution on fixtures, and the restored Plus judgements; its experimental list carries the five public `agent-team` packages the base redo landed. `sync-plus-mirror.spec.ts` runs on fixtures instead of a hardcoded release version, so it does not drift with each publication. The dependency-policy exemption for the `@sparkelf` publish model and the Subagent Settings retirement are recorded in [ranged-compatibility dependency exemption](2026-12-07-ranged-compatibility-dependency-exemption.md).

## Related

- [NPM release sequences](2026-08-10-npm-release-sequences.md)
- [Gate machinery mirror alignment](2026-12-01-gate-machinery-mirror-alignment.md)