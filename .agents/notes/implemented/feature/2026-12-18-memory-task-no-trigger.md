# Agent Note: Memory tasks without triggers

Status: implemented

English | [中文](2026-12-18-memory-task-no-trigger.zh.md)

## Problem

Memory tasks carried their own `trigger` (`daily`/`weekly`/`interval`/`event`) and bot-agent reconciled each bound schedulable task into a separate `记忆任务:<taskId> · <agent name>` automation task. That duplicated proactive-agent's resident heartbeat and `proactive:` schedule set, exposed schedule fields in the memory task editor and cards, and made a memory task look like a scheduler entry instead of a reusable instruction set.

## Decision

**Memory tasks are skill-like instruction sets.** `MemoryTaskWire`, `MemoryTaskDraftWire`, validation, normalization, the storage schema, the tool parameters, and the editor no longer carry `trigger`. A retired `trigger` on a stored row or mirror file is tolerated and stripped on read. The built-in proactive heartbeat is named `主动感知心跳` without schedule wording.

**proactive-agent remains the trigger source.** Its resident heartbeat and `proactive:` schedule set stay active and reconcile normally even when bot-agent's `botAgent` service is mounted. Memory task creation, editing, and binding no longer create per-task automations.

**Legacy per-task automations are paused, not deleted.** Boot and policy reconciliation pause active `记忆任务:<taskId> · <agent name>` automations bound to the bot; deleting a memory task deletes its legacy automations; deleting a bot pauses its legacy automations. Titles beginning `记忆守护会话` and proactive-agent's `proactive:` schedules are not touched.

**Memory task cards mirror the skill center.** The library uses single-column skill-center rows: per-kind icon, title, one-line `description` introduction (prompt first-sentence fallback; kind/dims stay in the card tooltip), enable switch, and overflow menu, with the market install button in the row end. The editor has no trigger inputs.

This supersedes the trigger model and per-task automation ownership in [per-agent memory tasks and proactive capability](2026-12-17-agent-memory-policy.md).

## Alternatives considered

**Keep per-task triggers as optional metadata.** Rejected: the user explicitly requires a memory task to be a skill-like instruction set with no schedule field; optional triggers would keep two competing scheduling owners.

**Route all bound tasks through the memory guardian automation.** Rejected: proactive-agent already owns the heartbeat and `proactive:` rrule schedules and its 25-task catalog; duplicating scheduling in the guardian would recreate the duplication this change removes.

**Delete legacy per-task automations immediately.** Rejected: pausing preserves delivery history and user edits; deletion is reserved for explicitly deleted memory tasks.

## Consequences

- Existing memory task rows and mirror JSON files remain readable; their `trigger` is ignored and dropped on the next write.
- Binding a task only updates `Bot.memoryPolicy.taskIds`; the enabled switch controls whether the task runs.
- Old `记忆任务:` automations stop firing after the next boot or policy sync; `proactive:` schedules continue under proactive-agent.
- Memory task UI shows a one-line summary instead of trigger text or the full prompt.

## Testing

`packages/plus/bot-agent/tests/memory-tasks.spec.ts` covers catalog, validation, retired-trigger stripping, and legacy automation cleanup; `memory-task-routes.spec.ts` covers CRUD, copy, boot cleanup, and untouched proactive schedules; `memory-tasks-panel.client.spec.tsx` covers the skill-center rows, editor, and market install; `downstream/packages/plugins/proactive-agent/tests/plugin.spec.ts` covers proactive schedule reconciliation with `botAgent` mounted.