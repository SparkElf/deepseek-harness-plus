# Agent Note: Shared-manifest commits require line-by-line ownership verification

Status: implemented

English | [中文](2026-12-15-shared-manifest-commit-ownership-check.zh.md)

## Problem

The 0.2.9-alpha.284 bump commit staged `packages/bundle/plus/package.json` for the version bump, but that working-tree file also carried a parallel session's in-flight change raising the `@sparkelf/dsh-cockpit-3d-generator` profile pin from the published 0.1.2 to an unpublished 0.1.3. Staging the whole file committed the other session's pin change together with the bump. Master then declared cockpit 0.1.3 while the registry's newest cockpit was 0.1.2, so the carrier lockfile generation refused with `ERR_PNPM_NO_MATCHING_VERSION` — a half-promotion introduced by the commit, not by the cockpit session. The standing rule already requires confirming staged-file ownership and never committing another session's in-flight changes; this is the evidenced violation.

## Decision

**A shared manifest staged for one change must be diffed line by line for ownership before commit, and a pin may only name a published version.** The remediation reverts solely the carrier cockpit pin to the published 0.1.2, leaving the parallel session's downstream cockpit worktree intent untouched (it re-raises the pin when it publishes 0.1.3). A release bump that touches a manifest another session is editing must isolate its own hunks (partial staging or a clean worktree at the merged base) rather than staging the whole shared file.

## Alternatives considered

**Wait for the parallel cockpit session to publish 0.1.3.** Rejected: it is a separate session the lead cannot command, so the timing is uncontrollable and master stays half-promoted meanwhile.

**Revert the downstream cockpit worktree files too.** Rejected: that touches another session's in-flight intent; only the carrier pin I mis-committed is mine to correct.

## Consequences

- Master's carrier pins match published registry versions; lockfile generation resolves every pin.
- The parallel cockpit session keeps its uncommitted 0.1.3 intent and owns raising the pin after it publishes.
- The bump commit's diff is auditable as version-only after the remediation.

## Testing

`verify-plus-governance` and the carrier lockfile generation (`generate-profile-lockfile`) resolve the cockpit pin against the registry; the revert restores `ERR_PNPM_NO_MATCHING_VERSION`-free generation. The lesson is procedural (commit ownership); the standing AGENTS rule is now backed by a mechanical staged-attribution check (`scripts/deploy/check-staged-attribution.mjs`, spec `scripts/deploy/check-staged-attribution.spec.mjs`) that refuses a staged path hitting another batch's in-flight prefix before the lead integrates.

## Related

The [release bump flow](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-frozen-fetch-isolated-carrier-restore/guide.md) consumes the carrier manifest; this note owns the commit-ownership discipline that keeps its pins published-consistent.
