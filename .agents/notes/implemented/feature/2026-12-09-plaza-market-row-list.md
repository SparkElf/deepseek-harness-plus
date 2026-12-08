# Agent Note: Plaza public-market row list

Status: implemented

English | [中文](2026-12-09-plaza-market-row-list.zh.md)

## Problem

The plaza tab's public-market section rendered its entries as bordered cards in a multi-column grid (`marketCard`), while the built-in and personal sections on the same page render flat rows: a semantic file icon, the name with inline badges, one description line, and the action on the row's right edge. The user rejected the card grid and required the market section to reuse the built-in section's row shape, category chip row, and inline source badge, with the install button taking the invocation switch's position. Sources that cannot answer (needs-auth, error, rate-limited) had to stay explicitly visible in the same row style.

## Decision

`MarketSection.tsx` renders the merged listing through the same primitives and style tokens as the installed-skill rows: `css.row`/`rowMain`/`rowBody`/`rowTitleRow`/`rowTitle`/`rowSummary`/`rowEnd`, `SkillFileIcon` at 40px, and the shared `Pill` atom inside the `Burger` drawer wrapper. The category chip row (全部 + per-category counts) reuses `classifySkill`/`categoryCounts` over the market entries and filters the list client-side. `CategoryPill` moves out of `SkillCenterPage.tsx` into `CategoryPill.tsx`, shared by the built-in, personal, and market lists.

- The source badge stays inline beside the name (`marketBadge` with the publishable/read-only capability span); the row face carries only icon, name, badge, and one description line.
- The install button sits in `rowEnd` where the invocation switch sits on installed rows; the row body opens the same confirmation dialog as the button. The confirm-before-post gate, risk notice, and overwrite hint are unchanged.
- Each blocked source renders an explicit status row of the same shape in `data-market-source-rows` (`rowMainStatic` composes `rowMain` without the pointer cursor); the host message rides in the row's `title`. The compact source chip strip stays as the status overview.
- The card-grid classes (`marketCard`, `marketCardTop`, `marketName`, `marketOrigin`, `marketDesc`, `marketMeta`, `marketEnd`) are deleted; installs/tags/origin metadata no longer paints on the row face, and origin/url/risk remain in the confirmation dialog.

## Alternatives considered

- **Keep the card grid.** Loses: the user explicitly rejected it; two visual languages on one page read as two different products.
- **A separate market style system.** Loses: the directive is to reuse the built-in section's components and tokens; a parallel system would drift from the row measurements the styles spec pins.
- **A market detail inner page behind the row body.** Loses: market entries have no local package to preview before install; the confirmation dialog already carries source, origin, url, and risk, so the row body opens it directly.
- **Drop the source chip strip in favor of status rows only.** Loses: the strip carries the ok/stale per-source counts the status rows do not; both surfaces answer different questions (overview vs. explicit blocked reason).

## Consequences

The plaza tab reads as one list language across all three sections. The market row loses the installs/tags/origin faces the cards carried; the confirmation dialog remains the place where source trust is inspected. Category filtering is client-side over the merged listing, so a category with zero entries hides its pill exactly as the built-in section does.

## Testing

`tests/SkillCenterPage.market-section.client.spec.tsx` asserts the row shape (li, icon, badge, one description line, install on the right, no installs face), the category pill filter, the explicit needs-auth status row with its message tooltip, and the unchanged confirm-before-post/cancel flows. The package suite and the styles layout spec pass against the reused tokens.

## Related

- [Skill plaza public-market aggregation](2026-12-08-skill-plaza-public-market-aggregation.md) owns the sources and install gate this section renders.
- [Skill center market UI](2026-12-04-skill-center-market-ui.md) owns the local-row visual design the market rows now share.