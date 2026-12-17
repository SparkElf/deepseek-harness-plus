# Agent memory policy and memory tasks

English | [中文](agent-memory-policy.zh.md)

- Date: 2026-12-17 (Asia/Shanghai).
- Status: design (implemented in this change).
- Context: a bot already owns a persona, scopes, a self-profile, per-agent memory namespaces, and a daily memory guardian task. Proactive perception and memory work are still configured globally through `proactive.enabled`, `enabledTasks`, and fixed `proactive:` schedules, so agents cannot choose which memory work they run.

## Problem

1. The proactive capability and the memory work an agent performs are not per-agent settings.
2. The proactive-agent schedule set is fixed and globally scoped to one resident session; its tasks write nothing isolated per agent.
3. Memory work (guardian, extraction, proactive perception) has no shared task model: the guardian prompt lives inside a seeded automation task while proactive tasks live inside the proactive-agent package.

## Design

### Two concepts: proactive capability and memory policy

- **Proactive capability** is a per-agent switch (`Bot.memoryPolicy.proactive`) for proactive perception: proactive observations, clues, and reminders. Turning it off pauses the agent's proactive-perception automation tasks, refuses `memory_record(dim)` perception writes, and excludes perception entries from that agent's recall; organizer and extraction tasks keep running.
- **Memory policy** is the per-agent list of bound memory tasks (`Bot.memoryPolicy.taskIds`). A memory task is built-in (read-only) or user-defined (editable); users copy a built-in task to change it.
- The deployment-wide settings key `proactive.enabled` remains a global kill gate for the proactive-agent skill, proactive tools, perception writes, and perception recall. Per-agent capability is authoritative when the global gate is on.

### Memory task model

A memory task carries these fields:

| Field | Meaning |
| --- | --- |
| `id` | Stable identity; built-in ids (`memory-guardian`, `memory-extract`, `proactive-heartbeat`, `proactive-14`, `proactive-a1`, ...) or `task-<hex>` for user tasks |
| `name` | Display name |
| `kind` | `perception` (主动感知观察), `extract` (记忆抽取), or `organize` (整理) |
| `dims` | Perception dimensions 1–9 for `perception` tasks; empty otherwise |
| `types` | Semantic memory types (`preference`, `lesson`, `fact`, `episodic`, `sop`) for `extract`/`organize` tasks; empty otherwise |
| `prompt` | Model-facing instruction; automation tasks use it as their prompt |
| `trigger` | `daily` at `HH:MM`, `weekly` on ISO weekday 1–7 at `HH:MM`, `interval` in minutes, or `event` with an event name (all wall-clock times are `Asia/Shanghai`) |
| `enabled` | Task-level switch; a disabled task stays bound while its automation is paused |
| `builtin` | Built-in tasks are owned by the package and read-only |
| `createdAt`, `updatedAt` | Durable timestamps |

Perception tasks must carry at least one dimension from 1–9 and no memory types; extract and organize tasks must carry at least one memory type from the five and no dimensions. Trigger fields are validated on create and update.

### Built-in memory tasks

The package catalog contains 28 built-in tasks: the 25 proactive-agent tasks (`proactive-01`–`proactive-17`, `proactive-22`–`proactive-26`, `proactive-a1`, `proactive-a2`, `proactive-b1`), the 30-minute proactive heartbeat (`proactive-heartbeat`), the memory extraction task (`memory-extract`), and the daily memory guardian organizing task (`memory-guardian`). Scheduled proactive prompts match the legacy `PROACTIVE_SCHEDULES` one-liners; every other task prompts the model to load the `proactive-agent` skill and its task reference. The built-in catalog is seeded into the `memory_tasks` storage domain at boot and refreshed from the package on each boot; user tasks are never touched.

### Per-agent binding and automation reconciliation

- Creating or updating a bot reconciles its bound schedulable tasks: each bound task with a `daily`, `weekly`, or `interval` trigger ensures one DSH automation task titled `记忆任务:<taskId> · <agent name>` in `new_once` mode whose creation spec carries `{ cwd, agentId }`. The prompt is the memory task prompt and the timing maps to the task trigger (`daily`/`weekly`/`every`).
- Event-triggered tasks are recorded as bound `eventDriven` tasks and create no schedule automation; their runtime hooks remain outside the schedule service.
- Automation tasks are found by the stable title prefix plus the agent binding (`target.create.agentId` before first delivery, Session header `agentId` after). The legacy `记忆守护会话` title is adopted for `memory-guardian`; boot and policy reconciliation never overwrite the prompt of an existing automation task.
- Editing a user memory task synchronizes its new prompt and timing onto existing automation tasks of every bot bound to that task.
- Unbinding a task pauses its automation without deleting stored data. Deleting a memory task unbinds it from every bot and deletes its derived automation tasks. Deleting a bot pauses its automations.
- Boot reconciliation pauses legacy global `proactive:` schedules once so they do not double-fire beside per-agent automations.
- Hidden bots (the proactive resident) are excluded from policy reconciliation.

### Default policy

The built-in super assistant and a new blank self-evolving agent start with the same editable default policy: `proactive: true` and `taskIds: [memory-guardian, proactive-heartbeat, proactive-14, proactive-a1, proactive-a2, proactive-b1]`, matching the previous default behavior (daily guardian, 30-minute heartbeat, and the A1/A2/B1/14 proactive tasks). A bot record without a stored `memoryPolicy` reads the same default; an explicit empty list or `proactive: false` is preserved.

### Proactive execution and memory namespaces

Each agent with bound proactive tasks runs its own heartbeat and task automations, each in a Session whose header carries that agent's `agentId`. Memory tools derive the scope from `SessionHeader.agentId`, so `memory_record(dim=1..9)` observations land under `<personalScope>/agents/<agentId>/个人记忆图谱/主动感知/0N-*` in that agent's own namespace. Knowledge-base and proactive-agent read the per-agent switch through the optional `botAgent` service (`memoryPolicyFor(agentId)`), falling back to the global `proactive.enabled` key when the service or agent policy is absent. Proactive-agent skips its legacy global schedule reconciliation when `botAgent` is mounted.

## Non-goals and current limits

- Event-triggered memory tasks do not create schedule automations.
- In-session proactive tasks (5, 24, 25, 26) remain model-side skill behavior; they are catalog entries without a schedule.
- The proactive-agent ledger directory remains per user (`<usersRoot>/<userId>/proactive-agent`); isolation is on memory namespaces and task bindings.
- Proactive-agent's code-enforced fallback round summary still tracks the legacy resident session id; per-agent heartbeat sessions rely on the model writing their own summary.
- The global settings toggle no longer pauses per-agent memory-task automations; it gates the skill, proactive tools, perception writes, and perception recall, while per-agent `memoryPolicy.proactive` controls per-agent proactive automations.

## Implementation surfaces

- `packages/plus/bot-agent`: `memoryPolicy` on the bot entity, the `memory_tasks` storage domain, the built-in memory task catalog, memory task CRUD/copy routes under `/bot-agent/api`, boot and policy reconciliation onto schedule automations, the `botAgent` policy service, the third「记忆任务」tab, and memory policy controls on the agent detail page.
- `downstream/packages/plugins/proactive-agent`: per-agent switch gating for proactive tools, legacy schedule fallback when `botAgent` is absent, and legacy `proactive:` schedule pause in per-agent mode.
- `downstream/packages/plugins/knowledge-base`: per-agent proactive gating for `memory_record(dim)` writes and perception recall, with global settings fallback.

## Verification

- `packages/plus/bot-agent/tests/memory-tasks.spec.ts`: catalog, validation, title/timing mapping, reconciliation, cleanup, and storage defaults.
- `packages/plus/bot-agent/tests/memory-task-routes.spec.ts`: memory task CRUD, built-in read-only, copy, sync, unbind, and cleanup routes.
- `packages/plus/bot-agent/tests/memory-tasks-panel.client.spec.tsx` and `bot-detail.client.spec.tsx`: memory task tab and policy controls.
- `downstream/packages/plugins/proactive-agent/tests/plugin.spec.ts`: per-agent mode and tool gating.
- `downstream/packages/plugins/knowledge-base/tests/memory-perception.spec.ts`: per-agent perception gating.
