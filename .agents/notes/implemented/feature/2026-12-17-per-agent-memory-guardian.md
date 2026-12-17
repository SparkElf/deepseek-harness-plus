# Agent Note: Per-agent memory guardians replace the legacy user-level guardian

Status: implemented

English | [中文](2026-12-17-per-agent-memory-guardian.zh.md)

## Problem

Memory became per-agent (`personal/<user>/agents/<agentId>/个人记忆图谱`), and bot-agent seeds one daily `new_once` guardian automation task per visible agent bound through `target.create.agentId`. Knowledge-base still ran its legacy single user-level guardian: `setupGuardianSchedule` created a user-level `记忆守护会话` task, `guardian.json` recorded one user guardian, and triggers always delivered there. Per-agent guardian sessions were neither recognised as guardian sessions nor reached by idle, compaction, `memory_guardian_send` or storage-error alerts, and the legacy user memory tree still lived at the user-level path.

## Decision

**Retire the user-level schedule.** Personal boot no longer creates, retargets, runs or pins a user-level guardian schedule. Bot-agent's per-agent tasks are the only guardian automation; team-deployment code is unchanged.

**Identify and route by explicit agent binding.** For each guardian schedule task, the bound agent id is `target.create.agentId` before first delivery and the Session header `agentId` after delivery; the guardian title is only the task-type marker, never a standalone identity check. Knowledge-base reconciles those bindings into `<usersRoot>/<userId>/agents/<agentId>/guardian.json` on boot (bounded retry for the schedule service) and on `schedule/changed`, and also refreshes lazily on a guardian-lookup miss. `GuardianSessionStore` now scans legacy user files and per-agent files for `isGuardianSession` and `listSessionIds`, so per-agent guardian sessions are exempt from self-triggering, keep the full tool surface, and pass the guardian-only write gates. `sendToGuardian` takes the source session's `header.agentId`: an agent-bound source resolves its per-agent task/binding session (recreating the same reserved session id when the `new_once` session does not exist yet), and an agent without its own guardian (the hidden proactive resident) routes to the built-in `bot-super` guardian when present. Only a source session without an `agentId` warns and falls back to the legacy user guardian. Idle and compaction triggers capture the source session's agent id when arming, `memory_guardian_send` reads `exec.agent.session.header.agentId`, and storage-error alerts pass the route's optional `agentId`; `onGuardianTurnEnd` already receives the ending guardian session's header agent id, and `memory_guardian_run` already threads its caller's agent id into the viewer.

**Migrate the legacy tree once on personal boot.** Knowledge-base calls `migrateLegacyPersonalMemoryToAgent({ apply: true, agentId: 'bot-super' })` at boot. The helper preflights conflicts before mutating, copies every source directory to a backup under `<actualRoot>/.memory/migration-backups/`, moves both `个人记忆图谱` and `.graphs/personal-memory`, rolls back already renamed pairs if a later rename fails, and returns `skip-missing` without a new backup when the legacy source is gone. Bot-agent's boot backfill ensures the built-in `bot-super` guardian task first, then every other visible bot.

## Alternatives considered

**Keep guardian.json as the only authority and reconcile the schedule to it.** Rejected: bot-agent's per-agent schedule task owns creation, naming and delivery; copying the old direction would create duplicate guardians or overwrite task destinations.

**Match guardian sessions by title only.** Rejected: agent names change and titles are editable; an explicit `create.agentId` or Session header `agentId` identifies the owner without guessing.

**Route every agent with no own guardian to the legacy user guardian.** Rejected: after migration the legacy tree is empty and the hidden resident's memory work belongs to the user's primary `bot-super` memory owner. The legacy fallback is reserved for sessions with no agent binding.

## Consequences

- Per-agent guardian sessions and the legacy user fallback are both recognised; adding a new bot creates its guardian task and the next schedule change reconciles its binding without restart.
- The legacy user-level schedule is no longer maintained; an old user-level task left in storage is not deleted automatically and no longer drives guardian delivery.
- Personal boot performs the memory migration automatically with a backup; repeated boots are no-ops, and a target conflict is logged without overwriting either tree.

## Testing

`guardian-session.spec.ts` covers per-agent binding files, per-agent routing, reserved session creation/reuse, super-agent fallback and the legacy no-agent warning. `guardian-schedule-binding.spec.ts` covers explicit task matching, delivered-session header resolution, binding sync idempotence, retired schedule creation, boot binding sync and boot migration with backup. `memory-triggers.spec.ts`, `memory-guardian-tool.spec.ts` and `memory-agent-scope.spec.ts` cover agent-id trigger routing, tool routing by exec context and migration backup/idempotence; `bot-agent/tests/memory-guardian.spec.ts` covers ensuring the `bot-super` task.

## Related

- [Agent memory isolation](../../../../docs/design/agent-memory-isolation.md) and the session `agentId` change.
- [bot-agent memory guardian automation task](../../../../packages/plus/bot-agent/README.md#what-it-does).
