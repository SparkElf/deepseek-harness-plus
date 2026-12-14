# Agent Note: Bundle latest unfreeze

Status: implemented

English | [中文](2026-12-14-bundle-latest-unfreeze.zh.md)

## Problem

The [Plus latest-tag policy](2026-12-14-plus-latest-tag-policy.md) exempted the distribution bundle `@sparkelf/dsh-plus`: its `latest` stayed frozen at 0.2.9-alpha.253 while the `alpha` tag carried the new line. A tagless `npm install @sparkelf/dsh-plus` therefore kept resolving the old line even after newer releases shipped. The user approved retiring the exception: 「移 latest 随发布」 — the bundle's `latest` moves to the newest published version on every release.

## Decision

The bundle follows the same rule as every repaired/plus-line package: `latest` tracks the semver-highest published version. `BUNDLE_FROZEN_LATEST` and `LATEST_TAG_EXEMPT` are removed from [sync-latest-tags.mjs](../../../../scripts/release/sync-latest-tags.mjs); `planLatestMoves` no longer skips any package. `publish-plus.mjs` syncs `distributionSyncNames` (the plus-line population plus the bundle) after a successful non-dry-run publication, so the 0.2.9-alpha.280 publication moves `latest` to 0.2.9-alpha.280 and every later publication moves it again. The CLI `--check` audits the bundle like any other package: a stale bundle `latest` is drift and exits 1. Deployments keep explicit pins and are unaffected.

## Alternatives considered

**Keep the freeze and move `latest` manually per release.** Rejected: the user retired the freeze, and a manual step drifts exactly like the stale plugin tags the policy exists to prevent.

**Keep an exemption mechanism with an empty set.** Rejected: dead machinery; the exemption constants and the skip branch are removed outright.

## Consequences

After the 0.2.9-alpha.280 publication, `latest` names 0.2.9-alpha.280; tagless installs resolve the current line. The spec pins the reversal (a bundle `latest` at the old frozen value plans a move to the newest alpha), the aligned-bundle no-op, and the publish-plus sync set containing the bundle. The [policy note](2026-12-14-plus-latest-tag-policy.md) stays active and cross-links this retirement; its freeze decision is historical, not current authority.
