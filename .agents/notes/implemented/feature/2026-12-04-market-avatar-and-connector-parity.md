# Agent Note: Market avatars seed per item and connectors own a detail page

Status: implemented

English | [中文](2026-12-04-market-avatar-and-connector-parity.zh.md)

## Problem

The skill market painted every row of one category with the same gradient hue tile, and the bot market reused the same recipe, so rows inside a category were indistinguishable — the LobeHub reference gives every item its own colored mark. The connector tab rendered bordered cards with the enable switch and every capability switch inline, while the reference lists brand rows under category groups and moves all configuration behind a detail page. The frames also drifted from the reference: a 960px skill column with inner padding, an 880px bot frame whose 24px padding shrank the content to 832px, 24px column gaps, and two-line summaries.

## Decision

Measure the reference instead of guessing it. Every public LobeHub market endpoint (`app.lobehub.com/marketplace/*`, `lobechat.com/discover*`, `lobehub.com/marketplace/*`, the preview host) answers with a sign-in wall or a dead route, so anonymous computed-style capture is impossible; the parameters come from pixel measurement of the product screenshots, calibrated against our own screenshot whose CSS is known (a 40px tile measures 80 device pixels, fixing DPR=2). The measured contract: an 880px frame flush to its edges, 16px column gap, flat rows with 8px padding and 4px row gap, a 40px dark tile (`#121212` fill, `#292929` hairline, ~10px radius) carrying a ~24px colored shape with two eyes, 15px/600 names over 13px single-line summaries, 15px/600 group heads with a plain count and the view-all control at the head's right, and hairline separators between groups.

`BotAvatar`'s catalog draws that mark originally: ten self-written filled shapes (blob, hexagon, ghost, star, cat, book, cup, cloud, bulb, lens) and a ten-color palette sampled from the screenshots. A bot key maps through the curated catalog and unknown keys seed the same way; skills left the creature recipe for semantic file icons — see [ui width and semantic skill icons](2026-12-04-ui-width-and-semantic-skill-icons.md). The category hue table survives as the functional glyph path source. Tile fill, hairline, and pupils read the shared alias tokens so both themes work.

The connector tab becomes a market: category groups of the same flat two-column rows, a brand tile per row, and a `+` connect control at the row end. `BrandLogo.tsx` maps vendor needles to `@lobehub/icons` (MIT) marks and falls back to a self-written monogram tile for vendors the set does not carry. The row body opens a detail page that owns the enable control, the capability switches, and an information card (developer, integrator, category, website); `Connector` gains optional `category`, `website`, `developer`, `integrator` wire fields with `DSH Plus` as the integrator default.

## Alternatives considered

**Copy LobeHub's avatar or market components.** Rejected: the application layer is Community-Licensed; only the visual recipe and sampled color values are reproduced, with original paths and components.

**Import `@lobehub/icons` from its aggregate or brand index.** Rejected: both re-export avatar wrappers that require `antd-style` → `antd`, which this plugin does not carry. The brand `components/Mono` entries are plain SVG and are imported directly. That set ships provider brands only (Notion, Github, Google, Microsoft, Tencent, Cloudflare, Aws, Azure, OpenAI, Anthropic), so `simple-icons` 14 (CC0-1.0) supplies the product brands — Gmail, Google Calendar, Slack, Linear, Jira, YouTube, WhatsApp, X, WeChat, ClickUp, Cal.com, Figma, Confluence, Dropbox, Zoom, Discord, Telegram — as path data drawn in each brand's own color. Vendors neither set carries (Feishu, DingTalk, WeCom, Tencent Meeting/Docs) take the monogram tile.

**Keep the connector switches on the card.** Rejected by the product reference: configuration belongs to the detail page; the list keeps only the connect affordance and the connected state.

**Scrape computed styles from a logged-in session.** Rejected: no credentials are requested or used; pixel calibration against a known-CSS screenshot gives the same parameters without an account.

## Consequences

Rows read apart inside a category and both markets share one measured frame; the skill client bundle grows to ~210kB (gzip ~51kB) with the inlined brand marks. The connector list no longer exposes switches, so the page-level tab specs drive the row → detail → connect path instead. The [skill center market note](2026-12-04-skill-center-market-ui.md) keeps the group/search/install decisions; this note owns the avatar recipe, the measured frame, and the connector row/detail split. A shared avatar module across the two packages remains deferred: a feature plugin may not import another feature plugin's values, so each package keeps its own copy of the shape set.
