# Agent Note: Adopt dsh-plugins-plus packages into the monorepo

Status: implemented

English | [中文](2026-12-10-adopt-plugins-plus-into-monorepo.zh.md)

## Problem

SparkElf-maintained DSH plugins were developed in the standalone `SparkElf/dsh-plugins-plus` repository while `downstream/packages/plugins/` held a 2026-11-26 migration snapshot of 27 packages. The two lines drifted: the running personal edition installed npm builds from the standalone repo (knowledge-base 0.6.78, proactive-agent 0.1.8, artifact-app 0.1.15), while the monorepo copies stayed at older versions and five packages (data-insight, dolphinscheduler, frontend-dev, proactive-agent, system-patrol) were absent. Ownership, release ownership, and the source of truth disagreed.

## Decision

Sync the standalone repo's `packages/*` at commit `fa2d435` into `downstream/packages/plugins/<name>` as the single source of truth: author `SparkElf`, repository `SparkElf/deepseek-harness-plus` with the package directory, provenance recorded per package in the commit message. Copy only git-tracked files; preserve the monorepo adaptations (bilingual README, per-package vitest config, tsconfig discipline and base-resolution paths, monorepo-layout test scripts). Align `release-manifest.json` (`packages.plugins`, `localPackages`) and `migration-inventory.json` to the synced versions; leave the image pins (`profileDependencies`) and the published `dshPlus.profile.dependencies` untouched, because bumping them is the release step that republishes from the monorepo. `image-hoist` keeps its recorded `excluded` status (no `src`, in no shipped profile; see [retire dsh-image-hoist](../simplification/2026-11-28-retire-dsh-image-hoist.md)); `wechat-miniprogram` syncs as a plain content directory.

Four packages are deliberately not overwritten in this sync: `artifact-app`, `credential-manager`, `dataops-managed`, and `supervisor`. Each carries a monorepo-only team feature the standalone line never had — the external cockpit credential broker, the workspace brand settings, and the supervisor recovery endpoint. Overwriting them with the standalone line would silently remove committed team functionality from the dataops-web image. The dedicated merge is implemented in [the four-package source-line merge](../architecture/2026-12-10-four-package-source-line-merge.md): each package takes the standalone latest as the base and re-wires the monorepo feature with its own tests.

## Alternatives considered

**Overwrite every package with the standalone latest.** Rejected for the four packages above: the monorepo copies are not merely stale, they hold divergent committed features whose removal would regress the team edition.

**Fix the downstream standalone `tsc` build inside this sync.** Rejected as out of scope: the red is pre-existing declaration interop debt (slot augmentations live in the `/client` subpath module, built base `.d.ts` re-export with `.ts` extensions, React JSX brand mismatch), and an unchanged deferred package fails identically. It needs its own base-resolution infrastructure change.

## Consequences

The monorepo becomes the source of truth for 29 plugins, and the four deferred merges are implemented in [the four-package source-line merge](../architecture/2026-12-10-four-package-source-line-merge.md). The standalone repo is archived; the release republish from the monorepo remains the step that moves the edition pins. The downstream standalone `tsc` build remains red on the pre-existing interop debt until a separate infrastructure change resolves base client source resolution for the downstream tier; `tsdown` bundling and the functional vitest gate are unaffected. `verify-config-catalog` is stale on master from an unrelated ui-skill-center line drift.

## Verification

`pnpm run verify:plus-governance`, `verify-plugin-packages`, and `verify-dependency-catalog` pass. The base `typecheck` (5/5) and `artifacts` (8/8) builds pass. A per-package sweep shows 17/32 builds and 11/19 functional test suites green; every remaining red is attributed to the deferred packages, the recorded excluded package, a stale standalone test, or the pre-existing downstream declaration debt, each proven against an unchanged package.
