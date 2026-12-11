# Agent Note: The built-in super assistant owns one pinned session

Status: implemented

English | [中文](2026-12-06-bot-super-pinned-session.zh.md)

## Problem

The built-in super assistant existed only as a bot record and an agent preset: talking to it required manually creating a session and picking the preset. The memory guardian meanwhile owns a dedicated pinned session that is always present in the session list. The product wants the super assistant equally immediate — on boot its own session exists, sits pinned at the top, and greets the user once with a memory-personalized hello — without greeting again on every restart and without creating sessions for user-built bots.

## Decision

**Activation setup, guardian-style boot ordering.** `apply` starts a deferred (3 s), bounded-retry (15 × 2 s) setup after preset registration, because `schedule`/`workspaceRegistry` may not be committed at activation. The sequential retry chain is the single writer; the effect disposer stops it. `super-session.ts` holds the rules behind a structural `SuperSessionHost`; `ensureSuperSession` implements the seam against the live context and reads only `BUILTIN_BOT_ID`, so custom bots never create sessions.

**The creation vehicle is a schedule `new_once` task.** Title is the bot name, prompt is the greeting instruction, timing is `after` one year, and `create` carries `{cwd: first registered workspace path, agentPreset: bot-super}`. The schedule service natively creates the preset-bound session, joins it to the workspace at that cwd, names it after the task title, and delivers the prompt as a logged schedule-source user message. The task is deleted right after delivery, so its own timed occurrence never fires; the year-long delay only keeps a leftover task (failed delete, crash) from delivering early before the next setup removes it.

The creation-cwd rule is superseded by the [stable-workspace-cwd note](2026-12-07-bot-super-stable-workspace-cwd.md): the cwd is a stable deployment anchor, never the display order's head.

**The greeting is model-executed and memory-first.** The prompt instructs the agent to recall the user's address and preferences through `memory_search` (a set self-profile address wins), greet once including the address, fall back to a default friendly greeting without memory, and never repeat the greeting. The host does not read the memory store.

**The durable marker is the agents domain's global slot** `{sessionId, greetedAt, createdAt, updatedAt}`, additive at version 1. Setup delivers only when the session does not exist: marker + live/stored unarchived session → pin upkeep only; a lost marker adopts a leftover creation task by title (a delivered `session` target is adopted without re-greeting, a reserved `new_once` target is run once); a dead or archived marker session is recreated and its leftover task removed. The marker is written before the task delete, so a failed delete leaves an adoptable task rather than an untracked session. A non-admitted `run` result throws before the marker write, so the retry re-runs the same task.

**Pinning goes through `workspaceRegistry.pinSession`** with bounded retry (8 × 2 s) while the fresh session's persistence catches up. An archived session is left alone: pinning and archival are mutually exclusive. The marker session's own archive-respect rule is superseded by the [archive-guard note](2026-12-06-bot-super-archive-guard.md): an archived marker is rebuilt on boot, and a direct archive of the live marker is refused.

## Alternatives considered

**Keep the schedule task as the durable identity, like the guardian's daily dream task.** Rejected: the super assistant has no recurring work. A paused or far-future task clutters the Automation page, and resuming it would re-deliver the greeting. The marker is the identity; the task is scaffolding deleted after delivery.

**Create the session directly through `agentLoop.createAgent` + `followup`, the guardian's delivery seam.** Rejected: `createAgent` takes no `agentPreset`; preset binding, workspace join, titling, and logged delivery would all be re-implemented. The schedule `new_once` path already owns that whole creation contract.

**Compose the greeting host-side from the memory store.** Rejected: memory recall is the agent's tool surface (`memory_search`); a host read would duplicate the recall path and bake a possibly stale address into a durable message. The prompt makes the greeting memory-first at delivery time.

## Consequences

**The assistant is immediately present.** One pinned session per deployment, greeted exactly once per session; restarts only upkeep the pin. A user-deleted session is recreated on the next boot (missing → create); an archived marker session is likewise rebuilt since the [archive-guard note](2026-12-06-bot-super-archive-guard.md) superseded archive-respect.

**The agents domain gains a global slot.** A unit stored without it reads the initial value; an older reader preserves the stored global on its next write, so the addition is safe in both directions at version 1.

**Greeting quality depends on the model executing the prompt.** The delivery itself is durable and logged; the recall and the wording are the agent's turn, like any scheduled instruction.

## Testing

`super-session.spec.ts` pins the setup rules over the structural host (create/greet/mark/delete/pin, leftover adoption, dead-session and archived-marker recreation, pin retry and exhaustion, non-admitted delivery) and over the real composition (marker persisted in the agents domain, idempotent second setup, seeded-marker boot, custom-bot boundary, absent services, dispose stops the deferred chain).
