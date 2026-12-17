# Agent Note: Workspace Plus image build follows the native dsh-plus mechanism

Status: implemented

English | [中文](2026-12-17-workspace-image-native-plus-mechanism.zh.md)

## Problem

The workspace Plus image carried the pre-alignment `@sparkelf/dsh-plus` shape: the image edited the published tarball to add anysearch and dataops-im to the team edition, repacked it to expand `workspace:` ranges and pin CLI npm dependencies, ran `dsh-plus install --edition team --dry-run`, moved the skeleton profile and extracted the tarball carrier into its `node_modules` by hand, and split apply into `apply-plus.sh --phase source` and `--phase profile` while copying the legacy per-edition lockfile into the profile. The native-alignment distribution instead declares personal plugins as ranges in top-level `dependencies`, team extras in `dshPlus.profile.dependencies`, and projects a fresh profile manifest that declares `@sparkelf/dsh-plus` itself; `dsh-plus install --edition team` then performs profile materialization and apply in one command.

## Decision

The image installs the published tarball as the CLI with `npm install -g /tmp/sparkelf-dsh-plus.tgz` and runs `dsh-plus install --edition team --dsh-root /opt/dsh-source`, renames `profiles/plus` to `profiles/dataops-web`, and keeps only the DataOps-specific pieces around it: `apply-plus.sh prepare` applies the pre-build source text patches; `apply-plus.sh repair` adds the `@sparkelf/dsh-dataops-im` bundle row, repairs the compiled chat bundle, flattens slots, prunes build-only files, and runs the optional runtime prune in the same layer. The source `xlsx` CDN→`file:/opt/dsh-vendor/xlsx-0.20.3.tgz` rewrite stays because the CDN is unreachable in image builds; the profile side resolves the vendored tarball through the generated `.pnpmfile.cjs`. The tarball edits, repack/pin loop, dry-run plus manual carrier extraction, and phased apply/lockfile copy are removed; the obsolete `APPLY-SPLIT.md`, `PROFILE-SPEEDUP.md`, and `build-plus-staged.sh` split notes and measurement entry are deleted.

`writeProfileRequirements` in `packages/bundle/plus/src/apply.ts` now adds the distribution's own name (`readDistributionFacts(distributionDirectory).name`) to the stale-dependency keep set, matching `ensureProfile`'s owned dependency set, so a fresh profile keeps `@sparkelf/dsh-plus` in its manifest after apply and pnpm installs the carrier. Two fresh-install path fixes accompany it: `resolveProfileDistribution` returns undefined instead of throwing when a profile declares the carrier before its first install, and `runApply` uses `resolveDistributionFromProfileOrPackage` (the installed CLI's package directory) as the fallback; profile range dependencies without an installed tree resolve their versions from the distribution's install graph until apply installs the profile. The workspace-specific `@sparkelf/dsh-dataops-im` bundle row is added to the installed profile by `apply-plus.sh repair` rather than by editing `dshPlus.editions.team.bundles`, keeping the published team edition unchanged; the runtime-cli and acceptance checks that require the row stay in place. `DSH_SOURCE_REVISION` defaults to the current `dshPlus.sourceBase` revision, and the distribution/image/bake version defaults to `0.2.9-alpha.293`, the release carrying the fresh-install fixes.

## Alternatives considered

**Keep the tarball edits and carrier extraction.** Rejected: they duplicate the edition projection, hide drift, and are unnecessary once the profile manifest declares the distribution and the published manifest owns the range/workspace expansion.

**Add dataops-im to `editions.team.bundles` in the distribution.** Rejected for this change: the reviewed team edition intentionally installs the package without mounting it, and DataOps is the only deployment that wants the admin settings page. The image adds the row to its own profile after install.

**Keep the phased source/profile split.** Rejected: the phase machinery depended on the manually staged carrier and legacy lockfile that the native mechanism removes; the one-shot install owns the profile and source apply in one layer. `--skip-build` remains for host release builds.

## Consequences

The image build no longer edits or repacks the distribution tarball, no longer performs a dry-run profile skeleton or manual carrier extraction, and no longer copies a per-edition lockfile. The profile is materialized by the public install path with the carrier as a normal manifest dependency. A clean clone still needs the untracked source/Plus/vendor inputs from `prepare-inputs.sh`.

## Verification

- `packages/bundle/plus/tests/install-count.spec.ts` (10 tests) passes, including "keeps the distribution self-pin in the profile manifest after apply", "resolves a fresh profile range dependency from the distribution install graph", and the fresh-profile resolution checks; the carrier-free negative path still passes.
- `scripts/deploy/build-workspace-image.spec.mjs`, `scripts/deploy/stage-gates.spec.mjs`, `scripts/deploy/build-release-scripts.spec.ts`, and `scripts/deploy/registry-flow-inventory.spec.ts` pin the new Dockerfile/apply-plus shape and pass.
- A temporary `DSH_HOME` run of the one-shot `dsh-plus install --edition team --dsh-root <fixture> --skip-build` (published 0.2.9-alpha.292 payload with the three minimal `apply` fixes applied in the test copy) completed successfully: 44 profile dependencies including `@sparkelf/dsh-plus`, 36 bundles, carrier installed, 203 patches applied, and patchset lock written. The Docker build was not run on this host (heavy multi-GB build); see the change report.

## Related

- [dsh-plus plugin fusion](../../../../docs/design/dsh-plus-plugin-fusion.md) — native-alignment design.
- [Workspace image new mechanism](../../../../docs/design/workspace-image-new-mechanism.md) — build differences and removed steps.
