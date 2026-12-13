# Agent Note: Review core-js as a denied build, do not disable the pnpm strictDepBuilds guard

Status: implemented

English | [中文](2026-12-13-pnpm-core-js-allowbuilds-scoped-review.zh.md)

## Problem

The rc.1 workspace image source install (`dsh-plus apply` running `pnpm install --no-frozen-lockfile` in the official tree) failed with `ERR_PNPM_IGNORED_BUILDS: core-js@3.51.0`. pnpm 11 `strictDepBuilds` defaults to true: any dependency shipping an install/build script that is not explicitly reviewed in the official `pnpm-workspace.yaml` `allowBuilds` map is a hard install error. core-js ships a funding-banner postinstall (a no-op advertisement, not a build) that the official release does not list. Two attempted fixes had no effect: exporting `npm_config_strict_dep_builds=false` and writing `strict-dep-builds=false` to the source `.npmrc`. pnpm 11 reads `strictDepBuilds` only from `pnpm-workspace.yaml` or a CLI `--config` flag, not from the environment or `.npmrc`.

## Decision

A residual source patch adds `core-js: false` to the official `allowBuilds` map, explicitly reviewing core-js as a denied build whose postinstall is a harmless no-op. The deny-by-default `strictDepBuilds` guard stays intact for every other unlisted install script. The patch is registered as a source-carried patchSet entry (`republish: false`) targeting `pnpm-workspace.yaml`, and the distribution is republished so registry consumers receive it. A global `--config.strictDepBuilds=false` on the source install was rejected: it disables the supply-chain guard for every unlisted dependency, silently running any postinstall.

## Alternatives considered

Disabling `strictDepBuilds` globally through the install CLI was rejected because it removes the reviewed-build guard for all dependencies, not just core-js. Setting the flag through the environment or `.npmrc` was attempted and empirically does not work in pnpm 11. Adding core-js to `onlyBuiltDependencies` (allowing its postinstall to run) was rejected because the funding banner is a no-op the build does not need; denying it explicitly is the narrower review.

## Consequences

The scoped `allowBuilds` review keeps the supply-chain guard while letting the source install succeed. The empirical finding stands: pnpm 11 `strictDepBuilds` is honored only from `pnpm-workspace.yaml` or the CLI, so a context script cannot relax it through env or `.npmrc`; the reviewed allowlist must travel with the source patchSet. The negative control asserts the patch adds only core-js and never disables the guard, so a future unlisted install script still fails the build.