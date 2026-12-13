# Agent Note: A plus-family bump must move the reviewed profile pins, not only the member ranges

Status: implemented

English | [中文](2026-12-13-plus-bump-profile-pin-sync.zh.md)

## Problem

A plus-family bump moved each member's `version` and the distribution's `workspace:>=` ranges on its members, but left the concrete `dshPlus.profile.dependencies` pins on plus-family members at the previous version. A registry consumer installing the bumped distribution then resolved a plus-line version the public registry never carried, and `pnpm` failed `NO_MATCHING`. The defect surfaced twice in the rc.1 batch: first the knowledge-base and cockpit-3d-generator pins (fixed by hand in #911), then the five plus-line pins (bot-agent, mcp-server, proactive-toggle, skill-center, web-runtime-compat) when the public-registry acceptance failed on `@sparkelf/dsh-web-runtime-compat@0.2.9-alpha.272`. The local verdaccio acceptance had stayed green because the old plus-line versions were staged there, masking the stale pin.

## Decision

`bump-plus` moves the reviewed `dshPlus.profile.dependencies` pins on every plus-family member to the family version, through the pure exported `syncProfileMemberPins`, alongside the member-range move. Downstream plugins on their own version lines (knowledge-base, cockpit-3d-generator, mineru, officecli) are not plus-family members and keep their pins. A full-class consistency scan asserts every concrete plus-family pin spells a version the public registry carries. The stale `0.2.9-alpha.273` distribution is deprecated toward `0.2.9-alpha.274`; the plus-line `0.2.9-alpha.273` builds stay published (harmless, correctly pinned by the new distribution).

## Alternatives considered

Hand-patching the five pins each release (the #911 approach) was rejected: it leaves the bump tool able to forget a pin again, which is exactly how the second round happened. Pointing the profile pins at `workspace:>=` ranges was rejected because the reviewed deployment table requires exact versions. Skipping the public-registry acceptance and trusting the local verdaccio install was rejected because the local registry staged versions the public registry never carried, hiding the defect.

## Consequences

The bump tool is the single authority for the family version: member versions, member ranges, and reviewed profile pins move together, so no release can ship a distribution whose own install command resolves an unpublished sibling. The local staging registry is a packaging convenience, not an acceptance caliber: a version staged only locally must not be treated as published. The public-registry acceptance is the gate that exposes a stale pin, because it resolves exactly what a consumer resolves.