---
kind: upgrade-guide
description: "Brief session-log ZIP export now retains sub-sessions, attachments, timeline, agent coordination, and schedule summaries instead of only user and assistant messages."
---

# Brief session export retains coordination, plan, and schedule categories

English | [中文](guide.zh.md)

## Change

The Web `Download session log` picker's Brief mode (`api/session.export?mode=brief`) previously filtered every included log to `user/message` events and the text/image/file blocks of `assistant/message` events, omitting everything else. Brief now retains five categories in each included log (root and subagent descendants): verbatim `user/message` (human input, agent-message relay, subagent settlement notices, schedule deliveries); reduced `assistant/message`; `agent/inbox/spliced` semantic inbox events; `schedule/change` events; and ignorable `plugin:timeline/*` records, with the captured model request stripped from `plugin:timeline/request`. Reasoning, provider replay state, embedded streams, and tool-call payloads are still removed. Brief also writes `timeline-summary.json` (terminal task trees) and `schedule-tasks.json` (Host tasks involving the exported sessions, read through the optional schedule service) when they have content. Full mode and the default URL are unchanged. Users who download a Brief ZIP observe the added categories and summary files.

## Migration

1. No action is required. Full export (the default) is byte-identical; only an explicit `mode=brief` request changes.
2. If you consume Brief artifacts programmatically, expect the added event types and the two optional summary files; a deployment without the schedule service omits `schedule-tasks.json`.
3. Confirm by downloading a Brief ZIP of a session that used subagents, the timeline plugin, or scheduled tasks: the root and `subagents/<id>/` logs carry the retained categories, and `timeline-summary.json` / `schedule-tasks.json` appear when present. Reasoning and tool-call payloads remain absent.