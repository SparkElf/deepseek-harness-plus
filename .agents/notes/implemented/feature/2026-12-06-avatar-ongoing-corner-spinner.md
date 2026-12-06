# Agent Note: Avatar rows spin ongoing activity in a corner badge

Status: implemented

English | [中文](2026-12-06-avatar-ongoing-corner-spinner.zh.md)

## Problem

The full-wrap ring shipped by [bot avatar rows spin a ring](2026-12-05-bot-avatar-ring-and-preset-menu-avatar.md) drew ongoing activity as a 26px circle around the whole 20px avatar, extending 3px past the mark on every side. The user asked for the avatar itself to stay visually quiet and for activity to read as a small spinner at the avatar's bottom-right corner, the same seat the other status badges already occupy. The wrap also crowded the leading cell against the row title and neighboring rows, and its geometry differed from the done/warning/error badges, so a row's marker jumped size and position as its state changed.

## Decision

**Ongoing activity on a populated avatar row keeps the shared bottom-right badge and spins a small ring inside it.** The status wrapper in the sidebar session row (`Rows.module.css`) and the subagent catalog row (`SubagentCatalog.module.css`) still carries `data-status` with the primary status, and CSS still selects the populated seat through the renderer's stable `data-slot`/`data-slot-item` seam. For `data-status='ongoing'` the badge keeps the shared 9px box at `right: -2px; bottom: -1px` on the surface backing (`--dsw-specific-sidebar-fill` in the sidebar, `--dsw-alias-bg-base` in the catalog) with its 1px same-color shadow, and a `::after` pseudo-element draws a 7px ring (35% of the 20px avatar) centered in that box: `border: 1.5px solid` the ongoing blue with `border-top-color: transparent`, leaving a gap that rotates (`avatarRingSpin` / `catalogAvatarRingSpin`, the `FileCard` spinner precedent). The ongoing blue has no alias token, so it rides `--dsw-static-deepseek-450` (the `StateDot` precedent). The pixel-chase matrix stays hidden and the screen-reader labels stay. `prefers-reduced-motion` stops the spin and fills the ring into a solid ongoing dot. Other states keep their badge dot; rows without an avatar keep the centered dot.

## Alternatives considered

**Keep the full-wrap ring.** Rejected: the user asked for a corner spinner, and the wrap crowds the leading cell and jumps geometry between states. Reusing the existing badge seat keeps every live state in one 9px box, so only the glyph changes.

**Shrink the pixel-chase matrix into the badge.** Rejected: at 7px the matrix's 2px-on-10 cells render near 1.4px and alias into a blob — the same unreadable mark the original ring replaced.

**Render the spinner from the avatar occupant (bot-agent).** Rejected, carried from the prior note: activity state belongs to the row owner, not the avatar occupant; the CSS seam composes the row's status with the occupant's avatar without either importing the other.

## Consequences

The avatar mark stays clear and ongoing activity reads as a small spinning ring on the same backing as the other status badges, so the badge family is geometrically consistent across states and no longer crowds the row. The cost is a smaller ongoing glyph (a 7px ring instead of a 26px wrap), traded for a quieter avatar; it stays legible at the sidebar's actual size and DPR 2 in both themes. The two avatar surfaces keep one treatment, so the catalog row still matches the session row.

## Testing

`browser-styles.client.spec.ts` (session row) and `catalog-avatar-styles.client.spec.ts` (catalog) read the CSS text and pin the shared 9px badge box, the 7px `::after` ring with its rotating transparent gap, the absence of a standalone ongoing stretch rule, the hidden matrix, and the reduced-motion solid dot. The rows and conversation-ui specs still assert the wrapper carries the primary `data-status`.

## Related

This supersedes the avatar-ring realization of [bot avatar rows spin a ring, and the preset menu marks bot entries](2026-12-05-bot-avatar-ring-and-preset-menu-avatar.md); that note's preset-menu avatar decision remains current.