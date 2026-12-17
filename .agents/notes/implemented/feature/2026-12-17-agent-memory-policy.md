# Agent Note: Per-agent memory tasks and proactive capability

Status: implemented

English | [中文](2026-12-17-agent-memory-policy.zh.md)

Superseded in part by [memory tasks without triggers](2026-12-18-memory-task-no-trigger.md): memory tasks carry no trigger and proactive-agent owns the schedules.

## Problem

Proactive perception and memory work were configured globally (`proactive.enabled`, `enabledTasks`, and fixed `proactive:` schedules on one resident session), while bots already carry per-agent presets, memory namespaces, and a seeded guardian task. An agent could not choose which memory tasks it runs or turn proactive perception off without affecting every agent.

## Decision

**Split proactive capability from memory policy.** `Bot.memoryPolicy.proactive` is the per-agent proactive-perception switch; `Bot.memoryPolicy.taskIds` binds memory tasks. The deployment-wide `proactive.enabled` settings key remains a kill gate for the skill, proactive tools, perception writes, and perception recall.

**One memory task model with a built-in catalog.** A memory task has `id`, `name`, `kind` (`perception` / `extract` / `organize`), `dims` (1–9), `types` (five semantic types), `prompt`, `trigger` (`daily` / `weekly` / `interval` / `event`), `enabled`, and `builtin`. Built-in tasks live in package code, are seeded into the `memory_tasks` storage domain at boot, and are read-only through the API; copying creates a user task. The catalog holds the 25 proactive-agent tasks, the 30-minute heartbeat, extraction, and the guardian.

**Memory tasks own automation tasks.** Binding a schedulable task ensures one `new_once` automation titled `记忆任务:<taskId> · <agent name>` whose creation spec carries `{ cwd, agentId }`. Boot and policy reconciliation adopt existing tasks without overwriting their prompts; editing a memory task syncs prompt and timing onto bound automations; unbinding pauses; deleting a task unbinds it from every bot and removes its automations. Legacy `记忆守护会话` tasks are adopted as `memory-guardian`. Boot pauses legacy global `proactive:` schedules once.

**Defaults match the previous behavior.** The super assistant and a new blank agent default to `proactive: true` and `[memory-guardian, proactive-heartbeat, proactive-14, proactive-a1, proactive-a2, proactive-b1]`.

**Proactive work runs per agent.** Each agent's bound proactive tasks run in agent-bound Sessions, so `memory_record(dim=1..9)` writes under `<personalScope>/agents/<agentId>/个人记忆图谱/主动感知/0N-*`. Bot-agent provides an optional `botAgent` service exposing `memoryPolicyFor(agentId)`; knowledge-base and proactive-agent read it for per-agent gating and fall back to global settings. Proactive-agent skips legacy global schedule reconciliation when `botAgent` is mounted.

## Alternatives considered

**Keep the proactive-agent fixed schedule set and only add a per-agent switch.** Rejected: tasks would still share one resident session and one user-level memory scope, and two schedule systems would compete.

**Store memory tasks in the `agents` domain.** Rejected: that domain is whole-unit layout; independent memory task writes belong in their own domain.

## Consequences

- Event-triggered tasks are bindable catalog entries without schedule automation.
- User edits to an automation task's prompt survive boot/policy reconciliation, but a later edit of the source memory task overwrites them with the task prompt.
- The global settings toggle no longer pauses per-agent automations; it gates the skill, proactive tools, perception writes, and perception recall.
- Proactive-agent's code-enforced fallback round summary still tracks the legacy resident session id; per-agent heartbeat sessions rely on model-written summaries.

## Testing

`bot-agent` unit tests cover the built-in catalog, validation, title/timing mapping, reconciliation, sync, pause/unbind/delete cleanup, storage defaults, memory task routes, the memory task tab, and the detail-page policy controls. `proactive-agent` tests cover per-agent mode and tool gating. `knowledge-base` perception tests cover per-agent gating through the host callback.
