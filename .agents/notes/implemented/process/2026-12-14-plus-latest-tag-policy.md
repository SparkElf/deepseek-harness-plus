# Agent Note: Plus latest-tag policy

Status: implemented

English | [中文](2026-12-14-plus-latest-tag-policy.zh.md)

## Problem

A tagless `npm install <pkg>` resolves the `latest` dist-tag, and a stale `latest` serves pre-fix builds that a newer baseline rejects: the DataOps overlay's required-plugins install once pulled old versions by `latest` and failed against the new baseline. The 2026-12-14 audit of the 94-package published population (34 downstream plugins, 9 packages/plus members, 50 republished patched-official packages, and the distribution bundle) found 13 stale `latest` tags — 4 downstream plugins and all 9 plus members — while the republish flow's per-version promotion kept the 50 repaired-official packages aligned. The publish-plus plugin path published under the `alpha` tag and never moved `latest`, and the plus members had no promotion step at all. Lead decision: 「repaired/plus-line 插件的 npm latest tag 应追踪最新兼容版」, with the bundle explicitly exempt.

## Decision

Three rules, one owner. Deployments (release mirrors, workspace images, profiles) keep explicit version pins; registry tags are a consumer entry point, not the deployment's version source. Every repaired/plus-line package's `latest` tracks its newest compatible version, defined as the semver-highest published version: every published version in these populations is a gated build of our release flow, so the highest one is the line the current baseline ships. The distribution bundle `@sparkelf/dsh-plus` is exempt: its `latest` stays frozen at 0.2.9-alpha.253 by product release-channel decision, and the `alpha` tag carries the new line. The bundle freeze exception was retired later on 2026-12-14 by user approval; see [bundle-latest-unfreeze](2026-12-14-bundle-latest-unfreeze.md).

[sync-latest-tags.mjs](../../../../scripts/release/sync-latest-tags.mjs) owns the policy: `planLatestMoves` computes the moves from registry packuments, `LATEST_TAG_EXEMPT` and `BUNDLE_FROZEN_LATEST` encode the bundle exception, and `syncLatestTags` applies them with `npm dist-tag add` — it never publishes and never unpublishes. `publish-plus.mjs` syncs the plus-line population after a successful non-dry-run publication; `publish-patched-official.mjs` replaces its per-version `promoteLatest` with the same shared sync, which also repairs a registry already carrying a higher version than the one being republished. The CLI `--check` mode audits live drift, including a bundle `latest` that drifted from the frozen value, and exits 1 without writing. The 2026-12-14 alignment moved the 13 stale tags with per-package readback proof (evidence: /root/.dsh/evidence/latest-tag-policy/).

## Alternatives considered

**Manual per-package dist-tag repair.** Rejected: drift returns with the next publish that does not promote; the fix must live in the publish flow.

**Publishing under `--tag latest` directly.** Rejected: prerelease publications would move `latest` as a side effect of publishing, the bundle must never move, and a tag write can fail independently of the publication — the two writes stay separate.

**A live-registry assertion in the CI spec.** Rejected: network nondeterminism; [sync-latest-tags.spec.ts](../../../../scripts/release/sync-latest-tags.spec.ts) pins the ordering, exemption, and population logic offline, and the CLI `--check` owns the live assertion.

## Consequences

Tagless installs of repaired/plus-line packages resolve the current line; deployments are unaffected because they pin. The bundle's release channel is unchanged, and a drifted frozen value is reported instead of silently corrected. Unpublished packages (e.g. @sparkelf/dsh-dataops-model-default) are skipped and named, not published by this module. The spec pins numeric prerelease ordering (alpha.279 > alpha.253, sparkelf.10 > sparkelf.9), the frozen-bundle exemption, and the population boundaries (private packages and the bundle excluded).
