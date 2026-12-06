# Agent Note: Build-chain rebuild, pre-push, and deploy-pin guards

Status: implemented

English | [中文](2026-12-07-build-chain-rebuild-prepush-deploy-pin-guards.zh.md)

## Problem

Four build/deploy chain defects let stale or wrong artifacts reach a release, and made local gates heavier than the change they checked:

- The shared client tsdown preset keeps `clean: false` because the browser half and the independently emitted Node half share `lib/`, and the tsc-emitted `lib/types` entries live there too. A targeted rebuild therefore never removed a renamed chunk, a dropped asset, or the output of a previous failed build, so `lib/` could carry stale bytes beside fresh ones.
- [rebuild-client.mjs](../../../../scripts/rebuild-client.mjs) injected the official build environment but skipped its artifact checks when a file was missing: a build that emitted no `lib/client.js` still reported `OK`, and it never refreshed `lib/types`, so a source edit could bake stale declarations.
- The lefthook pre-push hook ran the repository-wide `pnpm run typecheck` (both face aggregates and every referenced project) for every push, including documentation-only pushes and one-leaf-package edits.
- [check-deploy-pins.mjs](../../../../scripts/deploy/check-deploy-pins.mjs) read the dev checkout's `packages/bundle/plus/cordis.patch.yml` and refused a switch when that working tree lacked a critical insert row. The dev checkout can lag the published distribution, so a correct mirror was refused because an unrelated working tree was behind.

The companion release gate (the packed-tarball `lib/` content gate in [publish-plus.mjs](../../../../scripts/release/publish-plus.mjs), the root cause of the empty-`lib` alpha.169 package) already landed in #540; this note covers the remaining rebuild, hook, and deploy-guard defects.

## Decision

**`clean: true` is not viable for these configs; the rebuild wrapper clears stale outputs instead.** tsdown 0.22 resolves `clean: true` to a glob of the whole `outDir` and removes every file under it before building. For [packages/bundle/plus/tsdown.config.ts](../../../../packages/bundle/plus/tsdown.config.ts) the entries are the tsc-emitted `lib/types/*.js`, so `clean: true` deletes its own inputs; for the client preset it wipes the independently emitted Node half. The bundle config instead uses `clean: ['lib/*.js', 'lib/*.map']`, which removes only the top-level bundle outputs and preserves `lib/types`. The client preset keeps `clean: false` (its comment already records why), and `rebuild-client.mjs` owns freshness for targeted rebuilds.

**`rebuild-client.mjs` refreshes types, clears stale outputs with a backup, and gates every declared artifact.** It runs `tsc-compat -b` on the target packages first, backs `lib/` up to a temporary directory, removes everything under `lib/` except `types/`, then runs tsdown with the official environment. The content gate reads the `lib/*.js` targets declared by `package.json` `exports` and asserts each exists, is non-empty, and passes `node --check`; a browser `client*` artifact additionally must not contain an unbaked `process.env.DSH_CLIENT_BUILD_PROFILE`. A missing declared artifact is a failure, not a skip. The manifest-driven target list covers dynamic (`lib/client.js`), static (`lib/index.js`), and dual-client packages without guessing from the directory layout.

**Pre-push checks only the projects the outgoing change touches.** [typecheck-changed.ts](../../../../scripts/typecheck-changed.ts) resolves the committed scope against `origin/master` through [change-scope.ts](../../../../scripts/change-scope.ts), then classifies it: a documentation-only change skips the compiler; a change confined to package/app projects runs Typert generation plus `tsc -b` on those projects' own `tsconfig.json` (whose references build their dependencies); a change reaching build infrastructure (root configs, `scripts/`, `vendor/`, `native/`, `python/`, `benchmarks/`), or an unresolvable base ref, falls back to the full `pnpm run typecheck`. CI still owns the exhaustive repository-wide gate.

**The deploy pin guard is scoped to the deployed tree.** `check-deploy-pins.mjs` no longer reads the dev checkout. The mirror's installed `@sparkelf/dsh-plus` is the deployment pin authority, and its `cordis.patch.yml` critical-insert check already runs against that installed copy. Source-to-distribution alignment is a publish-time concern owned by `verify-plus-governance`, not a switch-time guard. This refines the switch-time enforcement added by the [build/deploy reconciliation note](../process/2026-12-06-build-deploy-cli-and-docs-reconciliation.md), which stays in force for the rest of the deploy-script contract.

## Alternatives considered

**Set `clean: true` in the client preset and the bundle config.** Rejected after measuring tsdown 0.22's `cleanOutDir`: it globs the resolved `outDir` and removes every file under it, including the `lib/types` entries the build consumes. It would delete the build's own inputs. The surgical glob (bundle) and the wrapper-owned cleanup (client) achieve freshness without that.

**Keep the full pre-push typecheck.** Rejected: it is the heaviest local gate and runs even for documentation-only pushes. The focused script keeps the hook narrow, matching the repository's "hooks narrow, CI exhaustive" model, and falls back to full whenever the change reaches infrastructure.

**Re-source the deploy guard's drift check to the installed plus instead of removing it.** Rejected as redundant: the installed-plus `bundlePatch` check already validates the same critical insert rows. Sourcing a second identical check from the same file adds no coverage; removing the dev-checkout read eliminates the false refusal.

## Consequences

A targeted client rebuild starts from clean outputs and fails loudly when a declared artifact is missing, empty, unparseable, or unbaked. The bundle build removes its previous top-level outputs each run. Documentation-only and leaf-package pushes no longer trigger the repository-wide typecheck. A switch is refused only for defects in the deployed tree, never because an unrelated dev checkout lags. The temporary `lib/` backup path is printed so a failed rebuild can be restored.

## Testing

- [typecheck-changed.spec.ts](../../../../scripts/typecheck-changed.spec.ts) pins the classification: empty/docs-only skip, package/app source focuses on the project directories, manifest/tsconfig edits focus, infrastructure paths force full, a mixed change is dominated by infrastructure, Windows separators normalize, and an unrecognized top-level directory falls back to full.
- `node --check` passes on `rebuild-client.mjs` and `check-deploy-pins.mjs`; the modified guard run against the served `plus-130` profile reports `PASS` over 34 `@sparkelf` packages with no dev-checkout dependency.
- The bundle `clean` globs were verified against tsdown 0.22's `cleanOutDir` glob semantics: `lib/*.js` matches the top-level outputs and not `lib/types/*.js`.
