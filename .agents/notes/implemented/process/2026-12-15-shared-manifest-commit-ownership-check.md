# Agent Note: Check who owns each line before committing a shared manifest

Status: implemented

English | [中文](2026-12-15-shared-manifest-commit-ownership-check.zh.md)

## Problem

The 0.2.9-alpha.284 version-bump commit staged `packages/bundle/plus/package.json` for the bump, but that working-tree file also contained another parallel session's uncommitted change raising the `@sparkelf/dsh-cockpit-3d-generator` profile pin from the published 0.1.2 to an unpublished 0.1.3. Staging the whole file committed that session's pin change together with the bump. Master then declared cockpit 0.1.3 while the registry's newest cockpit was 0.1.2, so generating the carrier lockfile refused with `ERR_PNPM_NO_MATCHING_VERSION` — an upgrade that bumped versions without installing the new packages, running checks, or restarting, introduced by this commit rather than by the cockpit session. The existing rule already required confirming ownership of staged files and never committing another session's in-progress changes; this is the recorded violation.

## Decision

**When a shared manifest is staged for one change, compare its diff line by line to confirm ownership before committing, and a pin may only name a published version.** The fix changes only the carrier cockpit pin back to the published 0.1.2 and leaves the parallel session's intent in the downstream cockpit worktree untouched (it will raise the pin itself when it publishes 0.1.3). A version bump that touches a manifest another session is editing must isolate its own hunks (stage only those lines, or use a clean worktree based on the merged base) instead of staging the whole shared file.

## Alternatives considered

**Wait for the parallel cockpit session to publish 0.1.3.** Rejected: it is a separate session the lead cannot command, so the timing is uncontrollable, and master stays in a state where versions were bumped without installing new packages, running checks, or restarting during the wait.

**Revert the files in the downstream cockpit worktree too.** Rejected: that touches another session's in-progress changes; only the carrier pin I mis-committed is for me to correct.

## Consequences

- Master's carrier pins match published registry versions; lockfile generation resolves every pin.
- The parallel cockpit session keeps its uncommitted 0.1.3 changes and changes the pin itself after publishing.
- After the fix, the diff of the version-bump commit can be checked to contain only version changes.

## Testing

`verify-plus-governance` and carrier lockfile generation (`generate-profile-lockfile`) resolve the cockpit pin against the registry; after the revert, generation works without `ERR_PNPM_NO_MATCHING_VERSION`. This is a process lesson (commit ownership); the existing AGENTS rule is now backed by an automated staged-change ownership check (`scripts/deploy/check-staged-attribution.mjs`, test `scripts/deploy/check-staged-attribution.spec.mjs`) that refuses before the lead integrates if a staged path hits another batch's in-progress prefix.

## Related

The [release version-bump flow](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-frozen-fetch-isolated-carrier-restore/guide.md) reads the carrier manifest; this note defines the commit-ownership rule that keeps its pins consistent with published versions.
