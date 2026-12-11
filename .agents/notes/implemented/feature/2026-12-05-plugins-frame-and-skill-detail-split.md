# Agent Note: Plugins-page frame for skill and agent pages; skill detail splits into preview and install columns

Status: implemented

English | [中文](2026-12-05-plugins-frame-and-skill-detail-split.zh.md)

## Problem

User feedback (12-05): the skill center and agent pages' top/bottom/left/right margins and width do not match the official Plugins page. Measured on the live plus-128 GUI at 1680×1050 with a 280px sidebar: the Plugins page insets its scroller with `clamp(24px, 4vw, 48px)` (48px at this width), centers a 960px column at x=500, opens its head row at 28px, keeps 32px between the head bar and the content, and closes with a 48px bottom inset. The skill page painted a fixed 32px inline inset around an 880px column (x=540) with a 24px head gap; the agent frame was an 880px column (x=540) with 24px vertical padding, a 24px block gap, and a 20px/600 title; the skill detail view opened at 0px. Separately, the skill detail rendered only SKILL.md while a skill package holds references and other files the user wants to browse, per the approved LobeHub reference screenshots.

## Decision

Both pages adopt the Plugins page's container geometry: inline insets `clamp(24px, 4vw, 48px)` with the Plugins 20px inset at ≤767px, a centered 960px column, a 28px top inset on the leading row, 32px between the head and the content, and a 48px bottom inset. The skill page keeps its ≤860px mobile features (fixed bottom tab bar, burger drawer, single-column rows) but no longer overrides the container insets there; the agent frame owns the 28px top inset so every view (grid, market, detail) opens at the same height, and its title matches the Plugins title scale (20px/28px, weight 500).

The skill detail splits into a reading column and a 320px action sidebar, stacked at ≤860px. The reading column previews the selected package file — SKILL.md by default through the shared DetailDocument, other text files verbatim, binary marked, previews capped at 256 KB. The sidebar carries one action row (the enable/disable toggle beside the share action for non-bundled skills), the compact facts card, and the package file tree whose file rows switch the preview and whose folders fold; the action row, the facts placement, and the removal of the run and installation surfaces are owned by [skill detail enable row and compact facts](2026-12-05-skill-detail-enable-row-and-compact-facts.md). The detail is viewport-fixed at every width: the document region and the file tree are the only scrollports and the page itself does not scroll, a contract owned by [skill detail viewport-fixed scroll](../bug-fix/2026-12-07-skill-detail-viewport-fixed-scroll.md). Two host routes serve the package: `files` walks the real skill directory (dot entries and symlinks skipped, bounded at 400 files and depth 8) and `file` reads one selected relative path confined to the package root (absolute paths, parent segments, and backslashes refused; frontmatter stripped only from the main file).

## Alternatives considered

**Keep the 880px LobeHub-reference column.** Rejected by the user's direct comparison with the official Plugins page; cross-page consistency wins over the external reference.

**Promote a shared page-container primitive.** No shared token or primitive exists today; the Plugins and Automation pages each carry the same local values, so this pass mirrors them with reference comments instead of adding a cross-package export (feature plugins must not runtime-import each other).

**Keep the single-document detail.** Rejected: a skill is a multi-file package; the file tree plus selected-file preview is the reference structure the user approved.

## Consequences

Verified with real-browser CDP measurements and screenshots at 1680×1050 against plus-128 after a targeted client deploy (skill-center 0.2.9-alpha.133, bot-agent 0.2.9-alpha.134; no supervisor restart): all three pages measure a 960px column at x=500, title top 28px, head→content 32px, and 48px inline and bottom insets; at 700px both pages take the 20px inline inset and the skill page keeps its fixed bottom tab bar clearance. The detail split's client half is deployed and its component and route tests are green; its two host routes register only after the coordinated supervisor restart, which the lead deferred until the running subagents finish, so the live file-tree verification is pending that restart. This note supersedes the frame realization of [centered frame and explicit skill icon map](2026-12-04-centered-frame-and-explicit-skill-icon-map.md); the icon needle table, flat rows, and avatar recipe stay with the earlier notes.
