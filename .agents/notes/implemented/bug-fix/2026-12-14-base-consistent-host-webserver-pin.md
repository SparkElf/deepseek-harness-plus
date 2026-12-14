# Agent Note: dsh-host-webserver is pinned to the reviewed base, not a drifted same-day upstream release

Status: implemented

English | [中文](2026-12-14-base-consistent-host-webserver-pin.zh.md)

## Problem

The pnpm supply-chain policy (`minimumReleaseAge`, 24h default, exact-version `minimumReleaseAgeExclude` only for governance-reviewed same-day releases) rejected `@deepseek-ai/dsh-host-webserver@0.3.0-rc.2`, published 2026-12-14T08:33Z inside the cutoff. Every PR's immutable CI install went red on this master lockfile entry, unrelated to the PR diff. Open consumer ranges (`>=0.3.0-alpha.1` in `packages/plus/mcp-server`, `downstream/packages/plugins/knowledge-base`, and `>=0.2.3-alpha.4` peers) drifted the npm resolution to rc.2, while the reviewed official base is `dsh-v0.3.0-rc.1` (`dshPlus.sourceBase` at that release tag, `dshPlus.runtime.version` 0.3.0-rc.1; the workspace source `packages/host/webserver` is 0.3.0-rc.1).

## Decision

`pnpm-workspace.yaml` overrides pin `@deepseek-ai/dsh-host-webserver` to `0.3.0-rc.1`, the base runtime version. `linkWorkspacePackages: true` maps that exact version to the workspace source, so the lockfile carries `link:packages/host/webserver` and no npm snapshot of dsh-host-webserver at a drifted version (the rc.2 and rc.2-era 0.2.3-alpha.4 npm entries are gone). rc.1 was published more than 24h ago, so the policy admits it without an exclude. The lockfile is refreshed to this resolution. `scripts/base-consistent-host-webserver.spec.ts` pins the invariant durably: the workspace override and the lockfile override both equal `dshPlus.runtime.version`, and the lockfile has no npm snapshot key `@deepseek-ai/dsh-host-webserver@<version>`.

Consuming `0.3.0-rc.2` (or any newer base) waits for the base-upgrade batch, which moves `dshPlus.sourceBase`, `dshPlus.runtime.version`, and this override together after governance review. The policy is not relaxed and rc.2 is not added to `minimumReleaseAgeExclude`: an unreviewed same-day consumption would defeat the policy's purpose.

## Alternatives considered

**Add rc.2 to `minimumReleaseAgeExclude`.** Rejected: the exclude set names only governance-reviewed exact versions; rc.2 is an unreviewed upstream generation, and exempting it would let any same-day release bypass the age window.

**Relax `minimumReleaseAge`.** Rejected: weakens the supply-chain guarantee for every package to admit one unreviewed release.

**Leave the drift and rebuild the lockfile hoping it converges to rc.1.** Rejected: the open ranges admit rc.2, so a fresh resolution re-drifts; only an explicit base-consistent override holds the resolution at the reviewed generation.

## Consequences

Every PR's immutable CI install stays green against the reviewed base without weakening the supply-chain policy: an explicit override holds the resolution at the base runtime version rather than an age-window exemption. The cost is that consuming a newer upstream webserver generation waits for the governance-reviewed base-upgrade batch, which moves `dshPlus.sourceBase`, `dshPlus.runtime.version`, and the override together; `scripts/base-consistent-host-webserver.spec.ts` fails any future drift between the override and the runtime version, or any reappearing npm snapshot of the package.

## Verification

`scripts/base-consistent-host-webserver.spec.ts` (3 tests) passes; `pnpm install --lockfile-only` reports "Lockfile passes supply-chain policies"; the lockfile has zero `dsh-host-webserver@0.3.0-rc.2` entries and resolves the package to `link:packages/host/webserver`.
