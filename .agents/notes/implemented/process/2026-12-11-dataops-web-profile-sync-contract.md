# Agent Note: DataOps web profile sync reconciles to the workspace protocol contract

Status: implemented

English | [中文](2026-12-11-dataops-web-profile-sync-contract.zh.md)

## Problem

`node downstream/tools/downstream.mjs verify` was red on master and is referenced by neither CI nor run-gates, so the drift persisted. Two causes stacked. The dataops-web profile's `dsh.profile.bundles` and `profile.json` named `dsh-right-bg-anim` without its `@sparkelf` scope while the release manifest names the scoped package, failing the bundles equality check. After the workspace-protocol conversion ([CI baseline three reds](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.md)), the profile — a pnpm workspace member via `downstream/profiles/*` — carries `workspace:*`/`workspace:~` ranges for member dependencies because the CI constraints gate (`checkWorkspaceProtocol`) requires them, while verify's dependency rule still expected the exact manifest pin for every package outside `localPackages`. The two gates cannot both pass on the same file: an exact base pin satisfies verify and violates constraints; the workspace protocol satisfies constraints and violates verify. A raw comparison of the 79 personal-line pins against the profile's 60 dependencies reported 54 range mismatches and 23 absent pins; most mismatches are the intended override/protocol form, and most absent pins are personal-edition packages this team profile does not mount. Real drift hid inside that noise: the scoped right-bg-anim key, the better-sidebar real-name key, the mounted-but-undeclared `dshmarket`, and the stale `dsh-sql-workbench` npm alias at 0.5.4-sparkelf.1 against the 0.6.0 pin.

## Decision

The release manifest is the authority; verify reconciles to the post-conversion contract instead of reverting the protocol. `downstream.mjs verify` resolves workspace membership from `pnpm-workspace.yaml` and expects, per pin: the declared `workspaceSpec` (default `workspace:*`) for `override=enabled` local packages; `workspace:*` for `@deepseek-ai/dsh-*` members, `workspace:~` for vendor/native members, any `workspace:` protocol for other members; the exact pin for npm-only packages. Presence is required only for the bundles and compatibility entries the profile actually mounts, alias-aware: a bundle is covered by its alias key or its real-name key. Official `@deepseek-ai/*` runtime bundles and the distribution itself are exempt — the underlying dsh installation provides them, mirroring the governance gate's ownership rule. The personal-line pin table is a superset; pins the profile does not consume are legitimately absent. Every declared dependency and every npm/workspace alias is checked against the manifest, so a stale alias version fails. The static profile files are synced directly to that authority: right-bg-anim scoped in both bundles lists and declared `workspace:*`, the better-sidebar real-name key carries its `workspaceSpec`, `dshmarket` is declared at the exact pin, the sql-workbench alias follows the 0.6.0 pin, and `profile.json` localPackages maps all 35 manifest entries. No generator is introduced: the static profile is a declarative record plus gate surface, while the current image flow generates its runtime profile through `dsh-plus install --edition` (build-flow v2).

## Alternatives considered

- Reverting member dependencies to exact pins (the pre-conversion form): rejected — it re-reds the CI constraints gate and undoes the intentional workspace-protocol design; publish-time expansion already pins exact versions in artifacts.
- Adding all 79 pins to the profile dependencies: rejected — it forces personal-edition packages (data-insight, bot-agent, proactive-agent, system-patrol, dolphinscheduler, frontend-dev, timeline, liveshare, the environment family) into the team image profile, crossing the edition boundary and bloating the legacy deploy closure.
- Extending localPackages with base/plus members so the old verify rule accepts `workspace:*`: rejected — localPackages records migrated downstream packages; adding upstream members misrepresents the migration inventory and the status command's override counts.
- Writing a generator for the static profile: rejected for this change — new machinery for a legacy declarative surface exceeds the sync-debt scope; the verify rule already encodes the reconciliation contract.

## Consequences

verify and constraints agree on one file, and the sync debt closes with the protocol design intact. The gate now rejects stale alias versions and mounted-but-undeclared bundles that the old rule never reached (it failed earlier, on the first exact-pin mismatch). Personal-line pins absent from the team profile no longer fail verify; a future edition divergence is caught by the bundles/compatibility presence rule and the governance gate rather than by blanket pin presence. The static profile remains hand-maintained against the manifest (README: update the manifest first), and the profile.json localPackages map now matches the manifest exactly.

## Verification

`node downstream/tools/downstream.mjs verify` is green: assertConsistent, bundles equality, dependency/alias authority, localPackages drift, and verify:plus-governance. Negative probes on the synced profile each fail verify and restore green: a wrong exact npm-only pin, a missing mounted-bundle declaration, a stale alias version, and an unscoped bundles entry. `pnpm run constraints` stays green; member ranges are unchanged.

## Related

- [CI baseline three reds](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.md) — the workspace-protocol conversion this reconciles to.