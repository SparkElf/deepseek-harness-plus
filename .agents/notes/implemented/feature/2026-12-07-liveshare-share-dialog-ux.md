# Agent Note: LiveShare share dialog — searchable member selection and inline relay save

Status: implemented

English | [中文](2026-12-07-liveshare-share-dialog-ux.zh.md)

## Problem

The owner share dialog presented member invitation as a flat checkbox list with no search, and a deployment whose member directory is unavailable or empty — a personal Liveshare server without an organization backend — offered no way to pick invitees at all. The relay address step gated the whole flow behind the imperative sentence "请先保存分享服务地址" while the field itself had no visible save action, so the owner read a blocking instruction with nothing to act on. Users reported the panel as confusing and unusable.

## Decision

`ShareMemberPicker` (packages/experimental/liveshare/src/client/ShareMemberPicker.tsx) is a searchable multi-select over the directory `liveshareShares/members` answers. Matching follows the [client search rule](../../../../packages/client/AGENTS.md#search-and-filter) through `TextSearchIndex`: display name, username, and department match fuzzily, the opaque subject id as a contiguous substring. Picked members stay visible as removable chips and the selection survives every query. When the directory read fails or answers empty, the picker offers manual entry instead: type a member subject and press Enter to add it as a chip, with duplicates and blanks ignored. The directory read in flight shows the shared skeleton pulse. Invitation status stays with `ShareInvitePanel`, whose pending/admitted/ended states now carry semantic ink.

The directory read repeats whenever the address in force changes: the Relay resolves members per address, so a directory that refused before the owner's first save becomes searchable right after it, without reopening the dialog.

The relay address field carries an inline **Save address** action whenever the draft is unsaved; leaving the field and pressing Enter keep saving. Saving immediately probes the address it put in force, so the connectivity, sign-in, and permission steps settle without another click. The blocking sentence is replaced by the neutral inline fact "尚未设置分享服务地址" / "No share service address is set" (`dialog.addressHint`). The address remains owner-saved state, not configuration: no deployment URL is baked into the plugin.

The permission groups render as hairline cards; the long tier and fork explanations collapse into `details` disclosures while the PTC sandbox warning stays visible. Button hierarchy is one primary create action, outline save/copy actions, and ghost row actions. Every new string is locale-owned across the eight `locales.ts` dictionaries.

## Alternatives considered

**Hardcoding a personal-edition VPS relay default** — the host Config explicitly keeps the Relay address out of configuration, and the repository forbids hardcoded deployment tunables in plugins. A deployment-specific prefill belongs to profile or owner-state seeding, not to the client bundle; the inline save action removes the dead end without inventing a default.

**A hand-rolled substring filter over the member list** — the client search rule owns user search over in-memory lists, and `TextSearchIndex` already implements its matching and ranking; a second matcher would diverge from every other search box.

**Creating the share automatically once the address saves** — publishing still requires a verified identity and the ordered connectivity/permission checks; auto-create would publish under an identity the owner has not settled. Saving unlocks the flow instead of completing it.

**Keeping the imperative sentence as an alert** — it named an instruction rather than the page's state, and with no visible save control the owner could not act on it. A neutral state line plus the inline action says the same fact without the block.

## Consequences

Personal deployments can invite members by subject without an organization backend, and team deployments can search a large directory instead of scrolling it. The Plus patchSet entry `liveshare-share-ui` now also carries the `@deepseek-ai/dsh-util-text-search` devDependency, its tsconfig reference, and the README divergence describing member selection; `experimental-liveshare-plus` carries the specs.

The stale assertions in `share-relay-field.client.spec.tsx` — written for the withdrawn account-row UI ("Sign in" button, avatar row, fork switch role) — were repaired to the current contextual verification surface as part of this change; they were red on the base before it. `product-dialog-acceptance.client.spec.tsx` keeps its pre-existing baseline failures unchanged: the failure set is identical before and after this change. New coverage lives in `share-member-picker.client.spec.tsx` (search, chips, manual entry, loading, disabled) and the relay-field inline-save cases.

## Related

[LiveShare protocol and owner surfaces](../../archived/feature/2026-09-13-liveshare-protocol-and-owner-surfaces.md) records the official release surface's decision: the official dialog creates organization-link shares only. This note's UX decision belongs to the Plus patchSet's divergence from the official client (`liveshare-share-ui`); it changes neither the official base's behavior nor that note's protocol decision.
