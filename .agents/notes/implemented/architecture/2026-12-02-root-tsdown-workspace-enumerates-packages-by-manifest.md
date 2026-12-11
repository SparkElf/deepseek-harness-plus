# Agent Note: The root tsdown workspace enumerates packages by manifest

Status: implemented

English | [中文](2026-12-02-root-tsdown-workspace-enumerates-packages-by-manifest.zh.md)

## Problem

The root `tsdown.config.ts` selected workspace members with directory globs (`vendor/*`, `packages/*/*`). The 0.2.3 base alignment added `vendor/im/` as a group directory holding five packages, so `vendor/*` matched the group directory itself: it has no `package.json` and no `lib/types`, tsdown gave it the root entry glob, and its manifest lookup walked up to the repository root. The Host pass failed with `[@deepseek-ai/dsh-root] Cannot find entry: ["lib/types/{index,invariant,startup}.js"]`. The same glob never reached `vendor/im/*`, so the five IM packages were never built by the workspace pass and had no `lib/index.js` on disk.

`apps/desktop` was still a member of the concurrent workspace pass. Its main bundle inlines workspace devDependencies from their `lib/` output, which the pass does not order ahead of it, so the desktop bundle failed on bare imports whose packages had not been built yet.

## Decision

The root config discovers members by manifest glob — `vendor/*/package.json`, `vendor/im/*/package.json`, `packages/*/*/package.json` — through `scripts/workspace-package-globs.ts`, the same enumeration the repository gates use (`verify-client-packages`, `verify-runtime-closure`, `gen-official-bundle-catalog`). A group directory without a manifest never enters the build as a package.

`apps/desktop` leaves the workspace pass. `build:lib:host` runs `pnpm --filter @deepseek-ai/dsh-desktop run bundle` after the pass, the ordering `apps/desktop/tsdown.config.ts` already documents and upstream uses.

## Alternatives considered

**Exclude `vendor/im` through the tsdown workspace `exclude` option or a negated glob.** Rejected: tinyglobby prunes an ignored directory's whole subtree during the crawl, so the `vendor/im/*` members disappear together with the group directory.

**Give the group directory a skip config or a manifest.** Rejected: it is not a package. A manifest would make pnpm treat it as a workspace package, and a skip config would leave the five real packages unbuilt.

## Consequences

The Host and Client passes build the five IM packages: `core` keeps its own two-entry config (`lib/index.js`, `lib/testing.js`), and the other four inherit the root entry. The desktop bundle runs once per `build:lib:host`, after every workspace `lib/` output exists.

## Testing

`scripts/workspace-package-globs.spec.ts` covers Windows and POSIX manifest paths. `pnpm run build:lib:client` and `pnpm run typecheck` (Host tsc, Host tsdown, desktop bundle, contracts-ready tsc) pass, and `vendor/im/*/lib/index.js` is emitted.

## Related

- [TypeScript project layout](../../../../docs/development.md#typescript-project-layout) — the source and artifact planes the workspace pass consumes.