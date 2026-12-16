# Agent memory isolation and agent-bound sessions

English | [中文](agent-memory-isolation.zh.md)

- Date: 2026-12-17 (Asia/Shanghai).
- Status: design (implementation in progress).
- Context: the knowledge-base memory store is keyed by user only; every agent (bot-agent bot) shares one personal memory tree, one memory guardian automation task, and the connector binds a room to a preset rather than to an agent.

## Problem

1. Memory has no agent dimension: `personalMemoryRoot` resolves to `<root>/personal/<userId>/个人记忆图谱` for every caller.
2. The memory guardian session is a DSH automation task whose session is not bound to an agent, so its memory scope is shared.
3. The WeChat connector stores a per-room `preset`, but the product unit is the agent (bot); a room should be bound to an agent.

## Design

### Memory namespace per agent

- Path: `<root>/personal/<userId>/agents/<agentId>/个人记忆图谱/...` (one `agents/<agentId>` layer above the current personal memory tree).
- Identity: the session header carries `agentId` (direct binding, `SessionHeader.agentId`). Memory tools read the calling session's header `agentId`; there is no preset-to-agent derivation.
- Default: an agent reads and writes only its own namespace.
- Existing `<root>/personal/<userId>/个人记忆图谱` moves to the built-in super agent's namespace (one-time migration); the super agent then uses only that namespace by default.
- The FTS index keeps full paths, so per-agent scoping is a path filter on the same index.

### Additional access to other agents' memory

- Per-agent setting `memoryAccess: [{ agentId, mode: 'read' | 'shared' }]`, default `[]`.
- `read`: the agent's memory search/context may also read that agent's namespace (read-only).
- `shared`: shared editing — the agent may also write into that agent's namespace.
- The super agent's default is own-only; extra access is explicit.

### Memory guardian automation task per agent

- A memory guardian session is an ordinary DSH automation task (schedule, "new session and reuse" mode) whose content is the prompt.
- Per-agent isolation means one such task per agent; its session is bound to that agent, so the memory scope it sees is that agent's.
- Creating an agent may seed such a task; editing its prompt is edit
 the automation task content.

### Agent-bound connector sessions

- The connector room record stores `agentId` instead of `preset`.
- Creating a room's DSH session uses the agent's preset (bot-agent registers a preset per bot, id = bot id).
- The connector page picks an agent (the bot list) rather than a preset.

## Non-goals

- No new "memory policy" subsystem: the guardian prompt stays the automation task's prompt.
