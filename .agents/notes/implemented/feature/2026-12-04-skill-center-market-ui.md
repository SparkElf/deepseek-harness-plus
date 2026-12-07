# Agent Note: Skill center reads as a category-tiled market

Status: implemented

English | [中文](2026-12-04-skill-center-market-ui.zh.md)

## Problem

The skill center listed skills as plain vertical cards grouped by discovery source, with a generic glyph on every row, an inline `.includes()` search, and every action (publish, unshare, delete, detail) rendered as a separate button. It did not read as a market: no category identity, no grouped preview, no install affordance for a repository, and no narrow-screen layout. The Plus design reference asks for the LobeHub skill-market language — category hue tiles, a six-row group preview with view-all, a local-first search that also offers to add a pasted GitHub repository, an installed row whose secondary actions live in an overflow menu, and a mobile frame.

## Decision

Rewrite the panel inside `packages/plus/ui-skill-center` only. A self-written `categories.ts` owns the category → hue + lucide-style stroke glyph table and resolves each skill from its explicit `category` frontmatter, else keyword classification over its name and routing text, else `general` (slate). The filter pills are text plus count, and the row mark is a semantic file icon (`SkillFileIcon.tsx`): document kinds delegate to the shared primitives file artwork, functional kinds stroke the category table's lucide-style glyph over a dark hairline tile — see [ui width and semantic skill icons](2026-12-04-ui-width-and-semantic-skill-icons.md). The frame, type scale, and connector row/detail split follow the measured market reference — see [market avatar and connector parity](2026-12-04-market-avatar-and-connector-parity.md). `SkillRow.tsx` replaces the vertical card with a market row (semantic file icon, name/summary body, inline switch, overflow `Menu` holding publish/unshare/detail/danger-delete — see [skill row overflow and delete confirmation](2026-12-07-skill-row-overflow-and-delete-confirmation.md)) and a detail dialog with a stats head, facts, and the skill's own `SKILL.md`.

The page indexes the tab's skills through the shared `TextSearchIndex` (the client search rule) with a 250ms debounce, previews six rows per source group with a view-all toggle, and collapses to one flat list when a category pill or a query is active. A pasted `github.com` URL surfaces an add card whose `+` calls a new `install-github` host route: an injectable clone runner shallow-clones the repository, the handler scans the conventions it may hold skills under, copies each into the user skill root, and always removes the temporary checkout. The host scanner also reads the optional `category` frontmatter.

The mobile framework (`TabBar`, `SafeArea`, `Burger`) is package-local. One `tablist` stays in the DOM across breakpoints; CSS moves it to a fixed bottom bar with safe-area clearance at ≤860px, collapses the grid to one column, folds the category filter into a burger drawer over a scrim, grows touch targets to 44px, and gives hover-only fills focus and active equivalents.

## Alternatives considered

**Import the sibling bot-agent `HueTile`/market components.** Rejected: a feature plugin may not runtime-import another feature plugin's values, and bot-agent is being rebuilt on another thread. The tile and color table are written originally in this package.

**Promote the mobile framework to `ui-primitives` now.** Deferred: it would widen the change into a base package with its own gates while the agent-market consumer (bot-agent) is off-limits this round. The framework stays package-local; promotion and the agent-market application are a coordinated follow-up.

**Move every row action into the overflow menu.** Rejected for the publish CTA: the plaza/publish/scope specs locate the visible `上架` button, and publishing is the row's primary action. The CTA stays inline; detail/unshare/delete move into the menu, and the one plaza assertion that read `取消共享` as inline copy now opens the menu. Superseded by [skill row overflow and delete confirmation](2026-12-07-skill-row-overflow-and-delete-confirmation.md): an explicit user directive moved the publish CTA into the menu.

**Add a global bottom navigation (sessions / bots / skills / mine).** Rejected: that belongs to the shell frame (`ui-layout`), which is another thread's WIP. This round adapts the skill center's own tabs and filter only.

## Consequences

The skill center reads as a market with category identity, grouped preview, local-first search, a GitHub add state machine, and a narrow-screen layout. The `install-github` route shells out to `git clone --depth 1`, so a host without git reports a readable clone failure and installs nothing; the clone runner is injectable, so the route tests drive it without real git. The affected plaza/styles specs were updated with the intentional behavior; the package suite is green. The shared `TextSearchIndex` adds `fuzzysort` to the private client bundle (an inline-safe layer). The mobile framework's shared promotion, the agent-market application, and the global bottom navigation remain deferred follow-ups.
