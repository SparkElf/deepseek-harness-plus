# Agent Note: Left-aligned 880 frames and semantic file icons for skills

Status: implemented

English | [中文](2026-12-04-ui-width-and-semantic-skill-icons.zh.md)

## Problem

The alpha.128 parity pass measured the market views but left the management view and the page placement behind the reference. The bot "mine" grid still painted bordered cards (16px padding, 1px hairline, 14px radius, layer-1 fill) with 48px avatars, and its frame shrink-wrapped: the seat is a flex column, `margin: 0 auto` disables cross-axis stretch, so a one-bot list collapsed to ~329px and centered at x≈695 in a 1439px viewport with a 280px sidebar. The skill center and both bot views centered the 880px column in the leftover space (x≈420) instead of opening flush after the sidebar. Skill rows wore seeded creature avatars and the category pills carried hue-tile icons, while the user's reference asks for text-plus-count pills and semantic icons in the DSH file-artwork family (the blue MD document mark), not creatures.

## Decision

Center every measured frame with symmetric side margins (the left-aligned first pass was superseded — see [centered frame and explicit skill icon map](2026-12-04-centered-frame-and-explicit-skill-icon-map.md)). `BotPanel.module.css` `.frame` gets `margin: 0 auto; width: min(880px, calc(100% - 64px)); max-width: 880px` — the explicit width because auto cross margins shrink-wrap in the flex-column seat — and the skill page paints `padding: 0 32px 48px` with `.pageContent { margin: 0 auto }`; narrow screens drop the side margin. The mine grid becomes the market's flat row: 8px padding, no border, 12px radius, transparent hover fill, 12px gap, 40px avatar, 15px/600 name over a single-line 13px summary, 16px column gap.

`SkillFileIcon.tsx` resolves one semantic kind per skill: name tokens (pdf, excel/xlsx/csv/表格, chart/dashboard/看板, ppt/slide/deck/pitch/morph, git, cloud) win, then the category (data→excel, coding→code, devops→cloud, search→search, security→shield, design→design, browser→html, git→git), then the Markdown document. Document kinds delegate to the primitives `FileTypeIcon` — the shared rounded-body, white-fold, white-type-mark artwork the file tree uses. Functional kinds later became gradient logo bodies on the dark neutral tile, each in its semantic hue — see [centered frame and explicit skill icon map](2026-12-04-centered-frame-and-explicit-skill-icon-map.md). Pills and the detail category tag drop their tiles; the GitHub add card wears the git file artwork. `HueTile.tsx`, `SkillAvatar.tsx`, and `skillAvatar.ts` retire from ui-skill-center; the creature catalog stays in bot-agent because agents keep their seeded marks.

## Alternatives considered

**Keep the centered 880 column.** Rejected by the reference placement: the column opens after the sidebar with a normal margin; centering reads as a right-shifted narrow page on wide windows.

**Extend the primitives `FileType` union with chart/cloud/search/shield/pen kinds.** Rejected: a shared base package with its own coverage gate and consumers; the functional glyph tile belongs to the feature package, and the document kinds already cover the file semantics.

**Import primitives outline icon components for the functional glyphs.** Rejected: icon export names drift between shells (`glyphs.tsx` precedent); self-written stroke paths over the tile render on every shell that mounts the plugin.

## Consequences

Verified with real-browser screenshots at 1439×711, DPR 2, against the running plus-128 after a supervisor restart: the mine frame measures 880px centered with flat rows and 40px avatars; the skill and connector columns measure 880px centered; pills are text plus count; skill rows show the file artwork or the gradient logo tile. This note supersedes the skill-avatar and pill-tile realization of [market avatar and connector parity](2026-12-04-market-avatar-and-connector-parity.md) and the `HueTile` realization of [skill center market UI](2026-12-04-skill-center-market-ui.md); those notes keep the bot creature recipe, the measured row contract, and the connector row/detail split.