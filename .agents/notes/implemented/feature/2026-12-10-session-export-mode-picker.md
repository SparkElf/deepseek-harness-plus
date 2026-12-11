# Agent Note: Session export mode picker with brief log filtering

Status: implemented

English | [中文](2026-12-10-session-export-mode-picker.zh.md)

## Problem

The download entries exported the complete session log immediately on click. A user who wants to read or share a conversation receives tool calls, reasoning, and runtime records they did not ask for, and obtaining a message-only artifact required hand-editing the ZIP. At the same time the complete export is an audit artifact: its bytes, default URL, and one-click behavior are an existing consumer expectation that a new option must not silently change.

## Decision

Both download entries — the Session Header menu row and the `/export` command acknowledgement in the submitting browser — open a root-overlay export-mode picker before any request starts. The picker offers two radio modes and starts on Full; `Confirm export` starts the download, while `Cancel`, Escape, and the close button dismiss it without exporting. The controller publishes a `selecting` entry in the same Session-keyed FIFO snapshot the progress dialogs use; confirming reuses that entry's position and runs the existing download operation with the chosen mode. The selection is local React state keyed by Session, so each picker instance starts on Full.

The Host route accepts `mode=brief|full`. An omitted mode resolves to Full, any other value answers 400, and Full is byte-identical to the previous export — including the default URL, which gains no `mode` parameter. Brief serializes each included log, root and subagent descendants alike, as the unchanged canonical header line, one `{"exportMode":"brief"}` marker line, then the retained brief categories: `user/message` events verbatim and `assistant/message` events filtered to their `text`, `image`, and `file` content blocks with the embedded provider stream emptied, plus the coordination, plan, and schedule categories that [the five-category decision](2026-12-11-brief-export-five-categories.md) adds. An assistant message left with no content block is dropped; tool calls and results, attempts, boundaries, and runtime records are omitted. Attachment collection parses the filtered text, so only references named by retained events are read. The Markdown copy route, formatter, and menu row are untouched.

## Alternatives considered

**A second Brief menu row beside the existing download.** It keeps one-click export but doubles the menu surface and still ships an archive without an explicit confirmation; the user asked for a dialog choice, and one entry with a picker keeps the default behavior discoverable and unchanged.

**Client-side filtering after download.** The browser would buffer and rewrite the whole ZIP, losing the bounded streaming guarantee and holding tool content in browser memory. Host-side filtering reuses the existing stream path and never sends omitted events to the browser.

**A header field instead of a marker line.** Adding `exportMode` to the canonical physical header line would diverge from the JSONL backend's header serialization that the export deliberately mirrors. A separate marker line keeps the header byte-identical and the brief artifact auditable.

**Keeping contentless assistant messages.** Preserving them retains turn/step structure but ships empty noise in a reading artifact; brief drops them, and the full export still carries every event for structural needs.

## Consequences

Existing consumers see no change: omitted mode, default URL, and Full bytes are the previous artifact, and the picker's default selection is Full. Every download, including `/export`, now costs one confirmation step; cancel never starts a request. Brief artifacts are distinguishable and auditable through the marker line but are not resumable logs: omitted required events and emptied streams cannot reconstruct a session. Filtering is event-type based, so injected user-role context (`user/message` with a non-`user` source) is retained verbatim, and compaction replacement copies of assistant messages are retained when they carry text.

## Testing

`packages/session-query/session-log-export/tests/` covers brief serialization (unchanged header, marker line, block filter, emptied stream, contentless drop, input purity), Full byte-identity at the serializer and the route, route mode validation and default resolution, descendant filtering with media collected from retained messages only, controller picker/cancel/confirm/FIFO position/mode URL, dialog radio default/confirm/cancel/Escape/localized copy, and the rewired menu and command entry paths through the real slot and menu registries.