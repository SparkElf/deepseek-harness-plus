# Agent Note: Re-base experimental Agent Teams onto the 0.2.3 subagent API

Status: implemented

English | [中文](2026-12-01-agent-teams-023-subagent-rebase.zh.md)

The fork retention decision is superseded by [the experimental Agent Teams cluster retirement](2026-12-10-retire-experimental-agent-team-cluster.md); the adapter rebase shipped as described.

## Problem

The experimental Agent Teams packages (`agent-team`, `tool-agent-team`, `agent-team-profile`, `agent-team-web-profile`, `client-ui-agent-team`) were written against the 0.1.6 subagent runtime. The 0.2.3 base removed or reshaped every seam they used: `startContinuable` and `drainContinuableChildren` became `startActivation` and managed activations; `@deepseek-ai/dsh-subagent/internal` disappeared; `ModelSelectionRef` and the two-argument `installModelSelection` became a durable `model/selection` projection plus `ctx.subagents.selectModel`; `agent/session-start` became `agent/created`; `ctx.root` became `ctx[Context.root]`; projection registration became an async `ProjectionHandle` with an immutable `apply`; and the base now mounts the mirror `packages/team/agent-team` service and UI by default.

The mirror successor keeps only a task board and treats teammates as ordinary subagents. Adopting it directly would drop the fork's durable roster, peer mailbox, per-member model routing, and archival. The task was to keep those features and re-base them onto the new API, not to adopt the mirror.

## Decision

The fork keeps its five packages, its version-2 durable payloads (`team/member`, `team/task`, `team/message/queued`, `team/message/delivered`), and its projection `stateVersion` 3, because the state fields are unchanged. Only the adapter layer is rewritten.

### Provisioning over managed activations

`spawnTeammate()` still appends and flushes a `provisioning` member first, then calls `ctx.subagents.startActivation()` with the reserved `childId`, the teammate `name`, `agentOptions` carrying the resolved route, and `delivery: 'caller'`. Caller delivery suppresses the automatic settlement notice and the result-delivery guidance, because teammates report through the durable mailbox. The roster retains the returned activation handle until its residency settles and uses it for archival and teardown. The initial prompt is now an `agent-message` framed by the continuation manager; recovery checks for that source instead of a bare `user` message. Teammate names follow the subagent name rules (1–32 lower-case letters, digits, or hyphens starting with a letter), tightened from the old fork rule that allowed up to 64 characters and a leading digit; the kebab-segment discipline is kept.

### Durable model routes

The mutable `ModelSelectionRef` mechanism and `src/model-selection.ts` are removed. At spawn the route is recorded as the child's initial `model/selection` by the manager. `updateTeammate()` commits the roster snapshot, then records the same choice in the member's own Session through `ctx.subagents.selectModel()` under the Lead's ancestor authority; a cold member is restored for maintenance, records the choice, and releases. A legacy roster row whose child Session was never created (`NOT_RESUMABLE`) keeps its roster route alone. The shared model-switch notice is installed by the surrounding composition, not by the Team service.

### Mailbox delivery and de-duplication

Lead-target delivery still calls `Agent.steer()` with the `team-message` source. Teammate delivery uses `ctx.subagents.sendMessage()` from the Lead, which cold-resumes inactive targets and frames content as an `agent-message`. Because the public messaging operation accepts no custom source, the stable `Team message <id> from <name>:` text block — already part of every delivery — becomes the cross-restart de-duplication key, matched in the target's recorded history or pending inbox. The durable queued/delivered format is unchanged.

### Archival and disposal

`archiveTeammate()` commits `archived: true`, then releases the live activation: a spawn-owned handle is disposed directly; a manager-owned cold resume has no public per-child disposal, so it is interrupted and released by idle settlement. Runtime disposal releases the roster's exact live children the same way and leaves the subagent tree's admission open, so a reloaded Team service can spawn again; it does not call `drainDescendants`, whose cutoff lasts until the root leaves the registry.

### Composition and client

The host profile disables the base mirror `agent-team` and `tool-agent-team` rows and the global `tool-subagent-control`, then inserts the experimental rows under new ids; the obsolete `tool-subagent-list-agents` row and `backgroundMode` config are gone. The web profile disables the mirror `ui-agent-team` row before inserting the experimental UI. The browser UI navigates through `ctx.uiWorkspace.openSession(SubagentAddress)` and resolves the Lead through `sessions.subagentAddress`, replacing the removed `openSubagent`/`refreshSubagents`/`list.current` API; locale and slot declarations move to the `/client` module specifier, icons use the current `*OutlineRegular` names, and the package aligns to React 19.

## Alternatives considered

**Adopt the base mirror `packages/team/agent-team`.** Rejected: the mirror keeps only a task board and treats teammates as ordinary subagents, dropping the fork's durable roster, peer mailbox, per-member model routing, and archival. The re-base keeps those features on the 0.2.3 API instead.

## Consequences

- Teammates are managed subagents: a teammate that finishes its turn with an empty inbox settles and becomes `inactive`; a later message cold-resumes it. This replaces the old resident-idle lifecycle.
- An archived cold-resumed member releases asynchronously through interrupt plus idle settlement; already accepted input may still complete.
- `update_teammate` on a cold member with pending inbox input is rejected until that input is consumed.
- The fork's durable format, roster authority, mailbox retry guarantee, and task DAG are preserved; the mirror's task-only model is not adopted.

## Verification

`tsc -b` is green for the four host packages and for `client-ui-agent-team`'s own sources (its full client closure still carries pre-existing errors in `api/gateway`, `api/session-controller`, `client/ui-primitives`, and `schedule`, owned elsewhere). All five packages' vitest suites pass (125 tests). The built-lib plain-Node smoke and the client bundle build pass.

## Related

- [Durable teammate model routes and archival](../feature/2026-10-22-team-member-model-routes-and-archival.md) — partially superseded: its durable optional fields, archive terminality, and name reservation remain; its `startContinuable`, installed-listener, and `agent/session-start` mechanisms are replaced by this re-base.
- [Agent Teams](../feature/2026-08-05-agent-teams.md) — identity, mailbox, task, and shared-checkout decisions.
