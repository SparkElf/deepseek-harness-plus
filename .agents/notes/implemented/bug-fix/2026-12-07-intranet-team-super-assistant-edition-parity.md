# Agent Note: intranet-team edition installs the super-assistant pair

Status: implemented

English | [中文](2026-12-07-intranet-team-super-assistant-edition-parity.zh.md)

## Problem

The plus bundle's `cordis.patch.yml` mounts `plus-bot-agent` (`@sparkelf/dsh-bot-agent`) and `plus-skill-center` (`@sparkelf/dsh-client-ui-skill-center`) in every edition, but `editions.intranet-team.packages` declared neither carrier while `personal` and `team` declared both. An edition selects the package set a deployment installs, with versions from `profile.dependencies`; a mount row whose package is absent fails at boot with `Cannot find package`, the entry stays inactive, and the super assistant never initializes. `dsh-plus install --edition intranet-team` therefore materialized a profile without the super assistant even though the release pinned the package.

The workspace image pin overlay (`images/workspace/context/profile-defaults/plugin-pins.json`) also held `@sparkelf/dsh-knowledge-base` at 0.6.41 and `@sparkelf/dsh-data-insight` at 0.1.0 below the release pins (0.6.43 / 0.1.1), keeping the image behind the reviewed release it installs.

## Decision

`editions.intranet-team.packages` declares `@sparkelf/dsh-client-ui-skill-center` and `@sparkelf/dsh-bot-agent`, adjacent to `dsh-sql-workbench` as in the team edition. Versions stay in `profile.dependencies` (bot-agent 0.2.9-alpha.150, skill-center 0.2.9-alpha.137). The pair has no bundle row in any edition: the plus patch layer owns the mount, the same arrangement as `brand-official`.

The image pin overlay raises `@sparkelf/dsh-knowledge-base` to 0.6.43 and `@sparkelf/dsh-data-insight` to 0.1.1, matching the release pins, so the tarball rewrite, the profile projection and the installed tree resolve one reviewed version.

## Alternatives considered

- **Add bundle rows for the pair in intranet-team.** A bundle row would give the pair a second mount owner beside the plus patch rows; personal and team keep the mount in the patch layer, and intranet-team follows the same owner instead of diverging.
- **Keep injecting the package through a deployment-side tarball bridge.** A bridge edits installed trees without a release pin: the template tree can declare a dependency its `node_modules` does not carry, `prepare_profile()` skips the volume refresh while the markers match, and the mount fails at boot. The formal release pin keeps the tarball, the projection and the running tree on one reviewed version.
- **Drop the plus patch mount rows for intranet deployments.** That removes the super assistant from the team edition instead of closing the parity gap.

## Consequences

`install --edition intranet-team` now materializes the super-assistant pair, and the edition declaration matches what the workspace image installs (the image build installs the full distribution and restores the intranet-team bundle rows). The pin raise moves the next image to knowledge-base 0.6.43 and data-insight 0.1.1. Edition package lists remain the single install-set authority; a future carrier mounted by the plus patch must be declared in every edition's packages.

## Testing

`packages/bundle/plus/tests/super-assistant-editions.spec.ts` projects all three editions over the real manifest: each package list contains the pair, no bundle row names it, the materialized dependencies carry the pinned specs, and the plus patch keeps both mount rows.