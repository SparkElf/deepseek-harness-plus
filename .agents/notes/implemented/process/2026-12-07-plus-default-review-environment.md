# Agent Note: Plus defaults auto-review and the execution environment option on

Status: implemented

English | [中文](2026-12-07-plus-default-review-environment.zh.md)

## Problem

The Plus distribution pinned `@deepseek-ai/dsh-experimental-auto-review` and listed it in the full profile's bundles, but the personal and team editions never mounted it, so the Auto permission preset's per-tool LLM review stayed off and the plugin manager showed its switch off. The execution-environment option (`@deepseek-ai/dsh-client-ui-environment`) was not mounted by any edition, and the official plugin manager hides that bundle even while enabled, so a deployment had no visible way to discover or switch it. The user decided both capabilities ship on by default.

## Decision

The edition bundle rows own the default: `personal`, `team`, and `intranet-team` each mount `@deepseek-ai/dsh-experimental-auto-review` and `@deepseek-ai/dsh-client-ui-environment` in `bundles` and name them in `packages`. Auto-review has no `Config`/`enabled` field — mounting its bundle is the enablement — so no official package default changes. `dshPlus.profile.dependencies` pins the environment family (`dsh-client-ui-environment`, `dsh-environment`, `dsh-environment-ssh`, `dsh-environment-ssh-config`, `dsh-tool-environment`) at the reviewed runtime `0.2.3-alpha.4`; the published packages carry exact dependencies, so the install resolves one version of each. The bundle's own patch inserts `environment`, `environment-ssh-config`, `tool-environment`, and the client row without config overrides: SSH-config discovery registers one environment per concrete Host alias of the user's `~/.ssh/config`, and tool-environment keeps its `switch` style with `allowHostSwitch` false, so the model has no `change_host` tool. The new patchSet entry `official-bundles-environment-visible` removes the environment bundle from `HIDDEN_BUNDLES` in `@deepseek-ai/dsh-official-bundles`; the entry is source-linked (`republish: false`), so the mirror builds the package from the patched source through `linkOfficialPackages` and the experimental plugins page lists its card. The plugin manager switch remains the user's off-ramp for both capabilities. `tests/review-env-editions.spec.ts` guards the mount set, the family pins, the config-free inserts, and the visibility patch entry; the edition-projection resolve gate and the boot zero-skip/waiting gate cover the assembled profile.

## Alternatives considered

**Change an official package default.** Auto-review has no enabled config, and changing the official environment or plugin-manager defaults would ship the Plus product decision to every upstream consumer. The edition rows and one Plus patch keep the decision in the distribution that made it.

**Mount the environment family through the Plus `cordis.patch.yml` insert layer.** The official bundle already inserts the four rows in the right order; duplicating them in the Plus layer would create two owners for one composition. Mounting the bundle keeps one owner.

**Leave the environment bundle hidden and rely on the New Session option alone.** The user asked for the capability to be visible and switchable on the experimental plugins page; a hidden bundle offers no off-ramp there.

## Consequences

Every Plus edition boots the review gate and the environment registry; the boot gate refuses a profile that skips either bundle or leaves a row waiting. The environment card appears on the experimental plugins page ranked with the unranked official options, and switching it off removes the New Session environment option while SSH aliases stop being registered. The mirror's `@deepseek-ai/dsh-official-bundles` build must be cut after the patch applies, because the plugin-manager client bundle bakes `HIDDEN_BUNDLES` at build time. Headless and other official profiles are untouched.

## Rollback

Remove the two bundle rows and package names from the three editions, drop the five environment pins and the `official-bundles-environment-visible` entry with its patch file, and delete the regression spec. A profile that already enabled either capability keeps its own bundle rows until the next materialization; the plugin manager switch disables a capability without a release.
