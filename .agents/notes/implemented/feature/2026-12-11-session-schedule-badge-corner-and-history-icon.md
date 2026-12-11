# Agent Note: Session schedule badge corner and message-history icon

Status: implemented

English | [中文](2026-12-11-session-schedule-badge-corner-and-history-icon.zh.md)

## Problem

The session header toolbar showed two adjacent clock glyphs: the Task Bus message-history button drew a local 16-unit clock SVG, and the ui-schedule catalog action drew the product sprite clock. In the sidebar, the same schedule clock sat inline between the agent avatar and the title on idle avatar rows, while the row's live status already owned a bottom-right badge corner over the avatar.

## Decision

The Task Bus history button and its modal empty state render lucide `MessageSquareText` at 16px with strokeWidth 24/16, the same 1px-at-16 edge the shell's 16-viewBox header glyphs draw (the BotPanelIcon precedent); the local clock SVG is deleted. aria-label, title, and locale copy are unchanged.

ui-workspace wraps the `sidebar.session.row.leading` seat in a row-owned `.rowLeading` wrapper. While the avatar seat renders content, the wrapper takes the live-status badge's exact corner (right -2px, bottom -1px), sidebar-fill backing, and 1px box-shadow ring, with the badge's 1px inner padding rule: an 8px glyph in a 10px box beside the 7px ring in a 9px box. Occupant content is sized through the renderer's data-slot/data-slot-item seam, never an occupant class name. Rows without an avatar keep the centered 16px cell, matching the status dot's no-avatar behavior. The mark keeps its stopPropagation press guard, visually-hidden count label, and hover-card schedule section.

## Alternatives considered

**Keep the inline clock and recolor it.** Rejected: two clocks in one toolbar still read as one duplicated control, and an inline glyph between avatar and title competes with the title axis.

**A new avatar-badge seat owned by ui-schedule.** Rejected: the row owns cell geometry and detects avatar presence only through CSS :has at render time; a second seat would duplicate that detection and split the badge corner between two owners.

**Add a message glyph to the product sprite.** Rejected for this change: lucide-react is already the repo's stroke-family source for plus plugin icons (bot-agent, knowledge-base), and a private bundle copy adds no module-table edge.

## Testing

rows.client.spec.tsx asserts the leading wrapper placement on avatar-less rows and the badge wrapper on avatar rows; ui-schedule's browser-plugin spec keeps the mark registration and disposal coverage. Real-machine acceptance on the isolated :3091 carrier (plus profile plus a task-bus mount overlay, proactive paused) records the toolbar pair, both header surfaces, and a bot-preset session whose scheduled task is created by a real model round; the badge corner is asserted against the avatar rect. The 3000 embedded surface supplies read-only before evidence.

## Consequences

The leading seat's geometry contract now includes the avatar-badge corner; occupants must render a single scalable glyph box. The Task Bus client bundle privately bundles lucide-react (devDependency), adding its license to the distributed browser payload disclosure. Edition reachability: task-bus mounts in the team and intranet-team bundles; ui-workspace and ui-schedule travel in the web-app bundle; the avatar occupant travels in the plus bundle.
