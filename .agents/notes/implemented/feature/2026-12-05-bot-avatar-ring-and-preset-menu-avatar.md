# Agent Note: Bot avatar rows spin a ring, and the preset menu marks bot entries

Status: implemented

English | [中文](2026-12-05-bot-avatar-ring-and-preset-menu-avatar.zh.md)

> The avatar-ring realization below is superseded by [Avatar rows spin ongoing activity in a corner badge](2026-12-06-avatar-ongoing-corner-spinner.md); the preset-menu avatar decision remains current.

## Problem

Two bot surfaces read poorly. A session row whose avatar seat is populated still showed the ongoing pixel-chase matrix inside the 9px bottom-right badge; the 14px matrix overflowed the badge and read as a dark blob over the avatar rather than clear activity. And the new-session preset menu listed bot presets (the super assistant included) indistinguishably from the deployment's ordinary presets — nothing marked which entries were bots.

## Decision

**Ongoing activity on an avatar row is a ring spinning around the avatar.** The status wrapper in the sidebar session row (`Rows.tsx`) and the subagent catalog row (`SubagentCatalog.tsx`) carries `data-status` with the primary status. CSS selects the populated avatar seat through the renderer's stable `data-slot`/`data-slot-item` seam and, for `data-status='ongoing'`, stretches the badge box past the 20px avatar into a 2px border ring (ongoing blue from the static scale step, the same precedent as `StateDot`), hides the inner matrix, and keeps the screen-reader labels. Other states keep the bottom-right badge; rows without an avatar keep the centered dot. `prefers-reduced-motion` stops the spin. The wrapper attribute is `data-status`, not `data-state`, so it never collides with `StateDot`'s own `data-state` vocabulary that tests and styles select.

**The preset menu declares an avatar child slot; bot-agent occupies it.** `ui-agent-preset` declares `agentPreset.seat.item.avatar` (list, root, inline; owner `{ presetId }`) as a child of the hero chip and renders it left of each entry's name/description column. `bot-agent` registers `PresetSeatAvatar`, which draws the 16px bot avatar when the entry's preset id names a bot it owns and nothing otherwise. Ordinary presets render no avatar box, so their rows keep the text-only look. The roster carries no avatar metadata; the slot keeps the avatar knowledge in the plugin that owns the bots.

## Alternatives considered

**Render the ring from the avatar occupant (bot-agent).** Rejected: activity state belongs to the row owner, not the avatar occupant; the occupant knows the bot, the row knows the status. The CSS seam composes the two without either importing the other.

**Carry the avatar key in the preset roster.** Rejected: the roster is the preset registry's display contract (id/name/description); adding bot-specific media would couple every preset surface to bot storage. A child slot lets the owning plugin contribute the mark only where it is wanted.

**Reuse `data-state` on the wrapper.** Rejected: `StateDot` already publishes `data-state` on its own element, and existing specs count `[data-state=…]` elements; a second publisher silently doubled those counts. `data-status` names the row's primary status without entering that vocabulary.

## Consequences

**Activity reads at a glance on bot rows.** The ring surrounds the avatar instead of blobbing over it, in both the sidebar and the catalog. The cost is one more CSS `:has()` selector per surface, riding the same addressable seam the badge already uses.

**Bot presets are visually distinct in the menu.** The mark appears only for entries bot-agent owns; a deployment without the plugin renders the menu unchanged. The slot is declared by `ui-agent-preset`, so the occupant registers through `slots.inject` and lifts with its fiber.

## Testing

The rows and catalog specs assert the wrapper carries the primary `data-status`; the preset component spec asserts the avatar seat is offered for every entry with its preset id; `preset-seat-avatar.client.spec.tsx` pins the occupant's own/foreign/empty-list behavior.
