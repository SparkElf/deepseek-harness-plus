# Agent memory policy and memory tasks

English | [中文](agent-memory-policy.zh.md)

- Date: 2026-12-18 (Asia/Shanghai).
- Status: design (implemented in this change).
- Context: bots own per-agent presets, memory namespaces, a self-profile, and a memory guardian automation; memory work also needs per-agent task bindings. Memory tasks were given triggers and per-task schedule automations, which duplicated proactive-agent's resident heartbeat and `proactive:` schedules. Memory tasks are skill-like instruction sets: they carry no trigger, and proactive-agent's heartbeat schedules are the trigger source.

## Problem

1. The proactive capability and the memory work an agent performs are not per-agent settings.
2. Giving each memory task its own trigger and automation task duplicates proactive-agent's resident heartbeat and fixed `proactive:` schedules, and exposes schedule fields in the task model and editor where users only need an instruction set.
3. Memory work (guardian, extraction, proactive perception) has no shared task model: the guardian prompt lives inside a seeded automation task while proactive tasks live inside the proactive-agent package.

## Design

### Two concepts: proactive capability and memory policy

- **Proactive capability** is a per-agent switch (`Bot.memoryPolicy.proactive`) for proactive perception: proactive observations, clues, and reminders. Turning it off refuses `memory_record(dim)` perception writes and excludes perception entries from that agent's recall; organizer and extraction tasks keep running.
- **Memory policy** is the per-agent list of bound memory tasks (`Bot.memoryPolicy.taskIds`). A memory task is built-in (read-only) or user-defined (editable); users copy a built-in task to change it.
- The deployment-wide settings key `proactive.enabled` remains a global kill gate for the proactive-agent skill, proactive tools, perception writes, and perception recall. Per-agent capability is authoritative when the global gate is on.

### Memory task model

A memory task is a skill-like instruction set. It carries these fields:

| Field | Meaning |
| --- | --- |
| `id` | Stable identity; built-in ids (`memory-guardian`, `memory-extract`, `proactive-heartbeat`, `proactive-14`, `proactive-a1`, ...) or `task-<hex>` for user tasks |
| `name` | Display name |
| `kind` | `perception` (主动感知观察), `extract` (记忆抽取), or `organize` (整理) |
| `dims` | Perception dimensions 1–9 for `perception` tasks; empty otherwise |
| `types` | Semantic memory types (`preference`, `lesson`, `fact`, `episodic`, `sop`) for `extract`/`organize` tasks; empty otherwise |
| `prompt` | Model-facing instruction; the skill-like task text |
| `enabled` | Task-level switch; a disabled task stays bound but does not run |
| `builtin` | Built-in tasks are owned by the package and read-only |
| `createdAt`, `updatedAt` | Durable timestamps |

There is no `trigger` field: a memory task has no schedule or frequency. A retired `trigger` on stored rows or mirror files is stripped on read. Perception tasks must carry at least one dimension from 1–9 and no memory types; extract and organize tasks must carry at least one memory type from the five and no dimensions.

### Built-in memory tasks

The package catalog contains 28 built-in tasks: the 25 proactive-agent tasks (`proactive-01`–`proactive-17`, `proactive-22`–`proactive-26`, `proactive-a1`, `proactive-a2`, `proactive-b1`), the proactive heartbeat (`proactive-heartbeat`), the memory extraction task (`memory-extract`), and the memory guardian organizing task (`memory-guardian`). Proactive task prompts match proactive-agent's task references; every other task prompts the model to load the relevant skill and its task reference. The built-in catalog is seeded into the `memory_tasks` storage domain at boot and refreshed from the package on each boot; user tasks are never touched.

### Per-agent binding and legacy automation cleanup

- Creating or updating a bot updates its `memoryPolicy` binding; memory tasks create no schedule automations of their own.
- When bot-agent is mounted, each visible agent gets one consolidated proactive schedule (`proactive:agent:<agentId>`, every 30 minutes) whose prompt merges all enabled proactive/perception tasks bound to that agent; the legacy resident `proactive:` multi-schedule set is retained only in standalone mode.
- Earlier releases created one automation task per bound memory task titled `记忆任务:<taskId> · <agent name>`. Boot and policy reconciliation pause these legacy per-task automations bound to the agent (never deleting stored history), and deleting a memory task removes its legacy automations.
- Guardian tasks titled `记忆守护会话` and proactive-agent's `proactive:` schedules are not modified by this cleanup.
- Unbinding a task removes the reference without deleting stored data. Deleting a bot pauses its legacy per-task automation tasks.
- Hidden bots (the proactive resident) are excluded from policy reconciliation.

### Default policy

The built-in super assistant and a new blank self-evolving agent start with the same editable default policy: `proactive: true` and `taskIds: [memory-guardian, proactive-heartbeat, proactive-14, proactive-a1, proactive-a2, proactive-b1]`, matching the previous default behavior (memory guardian, proactive heartbeat, and the A1/A2/B1/14 proactive tasks). A bot record without a stored `memoryPolicy` reads the same default; an explicit empty list or `proactive: false` is preserved.

### Proactive execution and memory namespaces

Proactive execution runs through proactive-agent's resident heartbeat session and `proactive:` schedules; memory tools derive the scope from `SessionHeader.agentId`, so `memory_record(dim=1..9)` observations land under `<personalScope>/agents/<agentId>/个人记忆图谱/主动感知/0N-*` in the agent's own namespace. Knowledge-base and proactive-agent read the per-agent switch through the optional `botAgent` service (`memoryPolicyFor(agentId)`), falling back to the global `proactive.enabled` key when the service or agent policy is absent.

## Non-goals and current limits

- Memory tasks carry no trigger or schedule; in-session proactive tasks (5, 24, 25, 26) remain model-side skill behavior.
- The proactive-agent ledger directory remains per user (`<usersRoot>/<userId>/proactive-agent`); isolation is on memory namespaces and task bindings.
- Proactive-agent's code-enforced fallback round summary tracks the resident session id.
- The global settings toggle pauses every proactive-agent `proactive:` schedule (including the 30-minute patrol heartbeat), disables the proactive-agent skill, and stops proactive tools, perception writes, and recall; ordinary memory and the memory guardian stay active.

## Implementation surfaces

- `packages/plus/bot-agent`: `memoryPolicy` on the bot entity, the `memory_tasks` storage domain (retired `trigger` stripped on read), the built-in memory task catalog, memory task CRUD/copy/install routes under `/bot-agent/api`, legacy per-task automation cleanup, the `botAgent` policy service, the memory task UI rows and editor, and memory policy controls on the agent detail page.
- `downstream/packages/plugins/proactive-agent`: resident heartbeat and `proactive:` schedule reconciliation remains the trigger source when `botAgent` is mounted; per-agent switch gates proactive tools and writes.
- `downstream/packages/plugins/knowledge-base`: per-agent proactive gating for `memory_record(dim)` writes and perception recall, with global settings fallback.

## Verification

- `packages/plus/bot-agent/tests/memory-tasks.spec.ts`: catalog, validation, retired-trigger stripping, legacy automation cleanup, and storage defaults.
- `packages/plus/bot-agent/tests/memory-task-routes.spec.ts`: memory task CRUD, built-in read-only, copy, legacy cleanup, and bot boot reconciliation.
- `packages/plus/bot-agent/tests/memory-tasks-panel.client.spec.tsx` and `bot-detail.client.spec.tsx`: memory task tab, skill-center rows, editor, and policy controls.
- `downstream/packages/plugins/proactive-agent/tests/plugin.spec.ts`: proactive schedule reconciliation with `botAgent` mounted and tool gating.
- `downstream/packages/plugins/knowledge-base/tests/memory-perception.spec.ts`: per-agent perception gating.