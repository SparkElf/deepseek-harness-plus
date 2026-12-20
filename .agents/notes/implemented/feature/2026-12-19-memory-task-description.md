# Agent Note: Memory task one-line description

Status: implemented

English | [中文](2026-12-19-memory-task-description.zh.md)

## Problem

Memory task cards showed the kind/dimensions meta line (`整理 · 记忆类型 偏好 / 教训 / 事实 / 情景 / SOP`, `主动感知观察 · 维度 1, 2, 3…`) as the second row instead of an introduction. Users read the card library like the skill center, where each row shows a title and a one-line description of what the entry does; the meta line only repeated the card icon and filter pills without saying what the task is for.

## Decision

**Memory tasks carry an optional `description`.** `MemoryTaskWire.description` is a required string (empty when unset) and `MemoryTaskDraftWire.description` is optional. Validation trims it, collapses whitespace and line breaks to one line, and rejects values over 200 characters (`MEMORY_TASK_DESCRIPTION_MAX_LENGTH` in `src/api.ts`). The durable `memory_tasks` schema stores it with an empty-string default so existing rows and mirror JSON files without it stay readable; create, update, copy, install, the model tools, and the HTTP routes all carry it, and install copies the catalog task's description.

**Built-in descriptions come from the task references.** The 25 proactive-agent tasks take their `**人话说明**` sentence verbatim from `downstream/packages/plugins/proactive-agent/skills/proactive-agent/references/tasks/`; the guardian, extraction, and heartbeat tasks carry short Chinese one-liners derived from their prompts.

**Cards show the description as the second line.** `memoryTaskSummary` prefers `description`, falls back to the first sentence of the prompt capped at 60 characters, and uses the kind/dimensions meta line only when both are empty. The kind/dims/types meta line moves to the card tooltip; the editor dialog gains an optional 一句话介绍 single-line input, and the agent memory-policy picker shows the same summary and matches description text in search. The built-in, installed, and disabled badges, switch, menu, tabs, search, and kind filter are unchanged.

This refines the card-summary choice in [memory tasks without triggers](2026-12-18-memory-task-no-trigger.md).

## Alternatives considered

**Keep the meta line and append a description.** Rejected: the user explicitly asked for a title plus a one-line introduction, and two summary lines would make the row taller than the skill center.

**Make description required on user tasks.** Rejected: existing stored tasks have no description and a required field would block saving edits to them; the prompt fallback already gives those rows a readable second line.

**Store built-in descriptions only in client UI code.** Rejected: the host catalog is the single source of built-in task fields for routes, tools, and install copies; duplicating the text in the client would drift.

## Consequences

- Existing local tasks without a description read `description: ''` and show their first prompt sentence on cards until edited.
- Editing a task without a description keeps the stored value; a supplied description is trimmed and capped at 200 characters.
- Model tools (`memory_task_list/create/update`) expose and accept `description`; installed and copied tasks keep it.
- The card's visible second line is the introduction; kind, dimensions, and memory types remain available in the card tooltip and the editor.

## Testing

`packages/plus/bot-agent/tests/memory-tasks.spec.ts` covers catalog descriptions, extraction of the proactive reference sentences, whitespace/length validation, and legacy rows defaulting to empty. `memory-task-routes.spec.ts` and `memory-task-install.spec.ts` cover create/update/copy/install round-trips, mirror persistence and hydration, and model-tool description handling. `memory-tasks-panel.client.spec.tsx` covers card description rendering, the prompt fallback and meta last resort, editor prefill/validation, and search; `bot-detail.client.spec.tsx` covers the picker summary.
