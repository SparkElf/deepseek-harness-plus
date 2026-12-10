# Agent Note: Publish the downstream plugins from the monorepo

Status: implemented

English | [中文](2026-12-10-publish-downstream-plugins-from-monorepo.zh.md)

## Problem

After the [plugin adoption](2026-12-10-adopt-plugins-plus-into-monorepo.md) the downstream plugins live in the monorepo, but the release chain could not publish them from there: `scripts/release/publish-plus.mjs` published only the `@sparkelf/dsh-plus` distribution, and the per-package tarball gate (`publish-package.mjs`, workspace-protocol resolution, entry-file verification, prepublish guard) lived only in the standalone `dsh-plugins-plus` repo. Inter-plugin dependencies still pinned npm ranges (`@sparkelf/dsh-workbench-vault: ^0.1.2`) instead of consuming the workspace source.

## Decision

Port the standalone publish gate into `scripts/release/plugins/` (`publish-package.mjs`, `workspace-protocol.mjs`, `verify-package-main.mjs`, `prepublish-guard.mjs`) and expose it as `pnpm run publish:plugin -- --dir <package>`. Adapt `workspaceVersions` to the monorepo layout: it scans every `pnpm-workspace.yaml` glob (`packages/*/*`, `downstream/packages/*/*`, `vendor/*`, `apps/*`, `patches/npm/*`, `native/system`) instead of the standalone flat `packages/*`, so a `workspace:` spec resolves to the linked package wherever it lives. Extend `publish-plus.mjs` with `--with-plugins`, which publishes every publishable downstream plugin (scoped `@sparkelf/`, not private, with a build script) through that gate before the distribution. Convert the inter-plugin npm ranges to `workspace:*` for internal consumption; the gate expands them to concrete versions in the packed tarball, so no `workspace:` protocol reaches npm. Point each plugin's `prepublishOnly` at the ported guard.

## Alternatives considered

**Add the plugins to `PlusFamily.patterns`.** Rejected: the family payload policy forbids source files, but `sql-workbench` and `mobile-bridge-server` legitimately ship `src`, and the Plus release model uses the dedicated `bump-plus`/`publish-plus` scripts rather than `release:ship --family plus`. The per-package gate fits the plugins' payload without forcing the family policy.

## Consequences

A plugin publishes from the monorepo through `publish:plugin` or `publish-plus --with-plugins`; the tarball is verified to carry every declared entry file and to carry no `workspace:` spec before it reaches npm. The published `dshPlus.profile.dependencies` pins stay exact versions; bumping them to the synced plugin versions remains the release step.

## Verification

`node scripts/release/plugins/publish-package.mjs --dir downstream/packages/plugins/api-client --dry-run` resolves `@sparkelf/dsh-workbench-vault: workspace:* -> 0.1.2` and verifies the tarball. `node scripts/release/publish-plus.mjs --dry-run --skip-build` verifies the distribution tarball and reports a dry-run publish. `pnpm run verify:plus-governance` passes.