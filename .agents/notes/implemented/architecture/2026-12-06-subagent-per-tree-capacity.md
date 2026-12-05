# Agent Note: Bound one subagent tree's capacity without touching the others

Status: implemented

English | [中文](2026-12-06-subagent-per-tree-capacity.zh.md)

## Problem

The subagent service caps every subagent tree with one global volatile `maxActiveSubagents` value (default `8`). A host plugin that needs a tighter bound for its own background tree has no per-tree API. The knowledge-base memory guardian (user setting `guardianMaxSubagents`, default `4`) therefore committed its value into the global config through the cosmokit volatile write symbol, and the guardian's `4` became the admission limit of every ordinary session: a fifth child rejected with `ACTIVATION_LIMIT_REACHED` (`active child limit: 4`) while the configured default stayed `8`. One global value cannot express two different tree policies, and a plugin writing another service's volatile config bypasses that service's ownership of its own state.

## Decision

Capacity is per-tree with an explicit override owned by the activation manager:

- `SubagentManager` holds `treeCapacities`, a `Map<SessionId, number>` keyed by the durable root session id. `setTreeCapacity(rootSessionId, limit)` stores a positive safe integer; `undefined` revokes the entry. A limit that is not a positive safe integer throws `SubagentError` with the new `INVALID_CAPACITY` code.
- Admission (`materialize`) reserves against the tree's effective limit — its override, else the configured default getter — and `capacityOf(caller)` reports the same effective limit for the caller's root. Lowering either value below the occupied count keeps resident children running and refuses further admissions, unchanged.
- `SubagentRuntime.setTreeCapacity(rootSessionId, limit)` is the public service face; it requires the bound manager (`CONTINUATION_UNAVAILABLE` without the agents service).
- The durable session id key lets a host bound a known tree before its root Agent exists and keeps the bound across cold resume, with no re-application hook on creation or resume paths.
- The knowledge-base plugin calls this API with the guardian schedule's session id inside `setupGuardianSchedule`, after the session id is resolved. The guardian's concurrency bounds only the guardian tree; ordinary trees keep `maxActiveSubagents`. The `guardianMaxSubagents` setting semantics (integer `1–8`, default `4`) are unchanged.

## Alternatives considered

**Raise or restore the global value.** Setting the global default to `8` everywhere leaves the guardian unbounded; restoring the global value after guardian setup races concurrent admissions in other trees and still expresses one policy for all trees.

**Override keyed by the live root Agent (`WeakMap<Agent, number>`).** Matches the `rootPools` retention pattern, but the guardian root Agent does not exist when the schedule setup runs (`new_once` creates the session later), and a WeakMap entry dies with the Agent on every cold resume, forcing re-application hooks on every guardian creation and resume path. The durable id key applies once and survives resume.

**Keep the plugin's volatile write and scope it by tree.** The volatile config reference is one global number; it has no per-tree dimension to scope. Writing it through `Symbol.for('cosmokit.volatile.write')` also reaches another service's private commit mechanism, which the shared-state ownership rule forbids.

**A user-settings section per tree.** There is no durable tree registry to key settings against, and the only current consumer is a host plugin that already knows its own tree's session id. A runtime service method is the smaller surface.

## Consequences

Ordinary sessions admit up to the configured default (`8`); the guardian tree admits up to the user's `guardianMaxSubagents`. The override map is manager-owned process-local state that persists until revoked, one entry per explicitly bounded tree. The model-facing delegation guidance text still quotes `ctx.subagents.maxActiveSubagents` because guidance rendering receives no caller Agent; a bounded tree's model learns its effective cap from the `ACTIVATION_LIMIT_REACHED` message, and `list_agents` reports the effective limit through `capacityOf`. Making the guidance text per-tree needs caller plumbing through the tools/system-prompt seam and is deferred.

## Testing

`packages/subagent/subagent/tests/tree-capacity.spec.ts` pins: a guardian tree bounded at `4` while an ordinary tree admits `8` in the same manager; member-visible effective limits; an override applied before its root Agent exists; revocation restoring the default; override precedence over configured-default edits; lowering below the occupied count keeping residents alive; and `INVALID_CAPACITY` for invalid values with the prior limit intact. The plugin's `guardian-subagent-limit.spec.ts` pins the per-tree call, invalid-limit refusal, absent/older-service tolerance, and a negative control proving the global volatile config is never written.

## Related

- [Subagent capability seam](../feature/2026-06-21-subagent-capability-seam.md) — the service/provider/consumer split this method belongs to.
