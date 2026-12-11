# Agent Note: Brief session export retains coordination, plan, and schedule categories

Status: implemented

English | [中文](2026-12-11-brief-export-five-categories.zh.md)

## Problem

The brief export mode ([#811 picker](2026-12-10-session-export-mode-picker.md)) keeps only `user/message` and the text/image/file blocks of `assistant/message`, dropping every other event. A user who exports a multi-agent session for reading or sharing loses the parent-child coordination text, the shared task plan, and the scheduled tasks that give the conversation its structure, and must fall back to the full export, which also ships tool calls and reasoning they did not ask for. The brief artifact is readable but incomplete for exactly the orchestration sessions that most need a shareable summary.

## Decision

Brief retains five categories in every included log (root and subagent descendants), under the unchanged no-leak guarantee ([#823 replay strip](../bug-fix/2026-12-11-brief-export-replay-state-leak.md)):

1. Sub-sessions: the existing recursive `subagents/<id>/` brief filtering applies the same retention to every descendant.
2. Attachments: references are collected from the retained events only, so `media/` and `files/` carry exactly the objects the kept events name (attachmentId-addressed images, sha-addressed files); objects named only by omitted events are not read.
3. Timeline: ignorable `plugin:timeline/*` records are kept, and `timeline-summary.json` folds the terminal task trees (last full snapshot per tree wins, `plugin:timeline/remove` deletes) into task status, note, and progress. The captured model request in `plugin:timeline/request` is stripped because it carries reasoning and tool payloads, while the record's identity (id, contextSeq, prefixLength) survives. Group progress and status derive from leaves, mirroring the Timeline task measure for these two fields only.
4. Parent-child coordination: agent-message relay and subagent settlement notices are `user/message` events kept verbatim, and `agent/inbox/spliced` semantic inbox events are kept. The `send_message` tool call and result stay omitted; the coordination text already arrives through the relay events.
5. Schedule: `schedule/change` events are kept, and `schedule-tasks.json` summarizes the Host tasks involving the exported sessions (id, title, rule, target, active flag, prompt) read through the optional `schedule` service catalog and filtered by `involvedSessionIds`. The raw `schedule_create` tool payload stays omitted.

The schedule service is read through `ctx.get('schedule')` narrowed to a local catalog-only consumer interface (the `connectionOf` pattern), so the package gains no dependency on the schedule or experimental Timeline packages. The two summary files are written only when they have content; a deployment without the schedule service omits `schedule-tasks.json`. Full mode is byte-identical and writes no summaries. The picker copy lists the five categories and still promises no tool calls or thinking.

## Alternatives considered

**Keep every event except tool calls and reasoning.** Rejected: that ships runtime records, attempts, and boundaries the reading artifact does not need; brief is a curated reading export, not a minus-tools full log.

**Import the Timeline fold and the schedule types.** Rejected: Timeline is experimental and release packages must not depend on it, and the schedule service is optional. The export reads Timeline records generically through the durable log and the schedule catalog through a local consumer interface, keeping both owners' business logic in their own packages.

**Keep `plugin:timeline/request` verbatim.** Rejected: its captured model request carries reasoning and tool-call payloads, which would break the no-leak guarantee. Stripping the `request` field keeps the record's identity without the payload.

**Derive the schedule summary from `schedule/change` events alone.** Rejected: those are frozen historical session-local reminders without rrule/target/active; current Host tasks live in the schedule service, so the catalog is the authoritative source for the task summary.

## Consequences

A brief ZIP of an orchestration session carries its coordination, plan, and schedule context alongside the conversation, while reasoning and tool payloads remain absent. The terminal timeline summary reproduces only the progress and status the Timeline measure derives; the Timeline package owns the live measure, so a change to that measure must update the summary projection. The schedule summary reflects current Host task state at export time, not the session's historical task state. The export still holds at most one descendant log in memory: the timeline fold retains terminal trees, never whole logs.

## Verification

`packages/session-query/session-log-export/tests/archive.host.spec.ts` covers five-category presence, the reasoning/tool-payload negative controls (including the stripped `plugin:timeline/request`), subagent recursion, attachment reference closure over retained events, terminal-tree folding (last snapshot, remove, group progress), schedule-summary filtering and graceful absence, and full byte-identity. The negative control is executed: the new behavior tests fail against the pre-change serializer and pass against the current one, and the package suite is green under a single worker.