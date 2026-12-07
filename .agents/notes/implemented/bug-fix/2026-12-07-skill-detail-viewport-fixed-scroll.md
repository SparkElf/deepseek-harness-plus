# Agent Note: Skill detail scrolls inside its columns, not the page

Status: implemented

English | [中文](2026-12-07-skill-detail-viewport-fixed-scroll.zh.md)

## Problem

User report (12-07): in the skill center detail page the whole page scrolls with the package file tree, so the back action and the skill head scroll out of reach while browsing a long package. The page container (`.page`) is the only scrollport; the detail's two-column grid is content-sized (`align-items: start`, no height bound), and the file tree has no height limit at all, so a long package list stretches the page. The shared DetailDocument caps its Markdown region at `min(560px, 60vh)`, but that cap neither bounds the tree nor guarantees the header plus document fit a short viewport.

## Decision

At every width the detail is a viewport-fixed layout. While a detail is open the page carries `pageDetail` (`overflow: hidden`, flex column), and a flex height chain page → SafeArea → pageContent → detailPage → detailColumns bounds both regions to the panel height; the grid row is `minmax(0, 1fr)` with `align-items: stretch`.

The reading column's previewCard and previewBody flex-fill the column. The DetailDocument region keeps its own keyboard-focusable scrollport; the skill-center stylesheet lifts only the primitive's viewport cap through the stable `data-detail-document` section attribute and its `role="region"` child (`flex: 1; min-height: 0; max-height: none`), so the region fills the card with exactly one scrollbar. The raw-text `bodyPre` fills the same way.

The sidebar's file tree card (`sideTreeCard`) takes the sidebar's remaining height (`flex: 1`, a 160px floor), and a new `treeScroll` wrapper around the tree rows is its scrollport; the truncation note stays pinned below it. `detailSide` itself is `overflow-y: auto` as the escape hatch when the action row and facts card alone exceed the column. Narrow screens (≤860px) stack the two regions into two bounded grid rows (`minmax(0, 1fr) minmax(0, 1fr)`); each region still scrolls inside itself and the page never scrolls. Folder fold/unfold and file selection are unchanged.

## Alternatives considered

**A literal `max-height: 60vh` tree cap without the height chain.** Rejected: the head, action row, facts card, and a 60vh tree can still exceed the viewport together, so the page would keep scrolling; the flex fill computes the exact remaining height instead of a guess.

**Make previewBody the scrollport and disable the document's own overflow.** Rejected: it nests two scrollports and drops the primitive's labeled, keyboard-focusable region. Lifting only the cap keeps the region the single scrollport.

**Add a fill/height prop to DetailDocument in ui-primitives.** Rejected for this pass: a shared-component API change for one consumer. The attribute-scoped override stays inside the feature package; a second consumer that needs fill is the trigger to promote a real prop.

## Consequences

The back action and skill head stay visible while long documents and long package lists scroll inside their own columns. The override couples the skill-center stylesheet to DetailDocument's `data-detail-document` attribute and `role="region"` child — both are part of the primitive's accessibility contract, and a future markup change must preserve them or update the override. The [Plugins-frame and detail-split note](../feature/2026-12-05-plugins-frame-and-skill-detail-split.md) keeps ownership of the column structure; this note owns the scroll contract.

Verified by the package's focused client specs (including the scroll-container and CSS-contract assertions), the tsrs client typecheck, and a real-browser :3091 acceptance at 390, 854, and 1440 widths: wheel input over the tree and over the document each moves only that region while the page scrollTop stays 0 and scrollHeight equals clientHeight, fold/unfold still works inside the scroll container, and the narrow stacked layout keeps both regions internal-scrolling with the page locked.