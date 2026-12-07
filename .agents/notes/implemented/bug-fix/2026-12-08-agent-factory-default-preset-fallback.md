# Agent Note: Agent factory default preset composition fallback

Status: implemented

English | [中文](2026-12-08-agent-factory-default-preset-fallback.zh.md)

## Problem

A persisted Session can be resumed by more than one owner in the same process. The Web auto-resume path resumes through the API Session controller, which resolves the deployment default preset and mounts it in the Agent setup. A plugin trigger can resume the same Session through the raw `ctx.agentLoop.resume()` factory with no setup, which binds no preset. Whichever owner wins the race decides the live tool set: the API path composes the preset's core tools, the raw path composes only host-plane plugin tools. The losing composition is durable — the agent-loop request builder diffs the new tool list against the last logged request header and appends a `tool-removal` developer message for every missing tool, and later resumes by the same raw owner keep the reduced set. A memory guardian Session exhibited exactly this: header tool counts of 232 across API-path resumes, then 198 with a single 34-tool removal event after a plugin-trigger resume won the race, and 198 on every later resume.

## Decision

`AgentLoop.initializeAgent` calls `AgentPresetRegistry.composeFallback(agentCtx, session)` after the caller setup settles and before the setup commit and publication, under the same creation abort signal. `composeFallback` leaves an Agent that already joined a revision unchanged; otherwise it mounts the Session's recorded preset (`presetForSession`) or, when none is recorded, the deployment default (`defaultId`), and appends `agent-preset/selected` when the bound preset differs from the Session projection. With neither a recorded selection nor a default, or without the preset service, the Agent keeps host composition. An unavailable resolved preset rejects creation with the registry's `agent-preset/not-found` or `agent-preset/invalid`, matching the API path. The fallback covers `createAgent`, `resume`, `createFromData`, and config-driven startup because they share `initializeAgent`. The registry owns the resolution rule; the loop only places the call in the unpublished creation window. `dsh-agent-loop` declares `dsh-agent-preset-registry` as an optional peer dependency.

## Alternatives considered

- **Fix only the guardian plugin wiring.** Making one plugin inherit or mount a preset repairs that caller alone; every other raw-factory caller keeps the race-dependent tool set. The plugin-side inheritance fix proceeds separately and is complementary.
- **Mount the default in an `agent/created` listener.** Publication has already happened: a mount failure there cannot roll the Agent back through the creation transaction, and the first request assembly races the listener.
- **Exempt subagent-origin Sessions.** A business branch in the loop, and restored children without a saved preset had the same host-only defect; they now join the deployment default under their descriptor's tool restriction.

## Consequences

The live tool set no longer depends on which owner resumes a Session first, and a raw resume of a preset-composed baseline logs no removal. Restored historical subagents without a saved preset join the deployment default and log that selection; their tests assert the new record. A deployment that configures a default preset without registering its definition now rejects unbound creation instead of silently running host composition, consistent with the API path; the tool-subagent settings tests boot without a default when they compose no definition. Preset-free deployments (no registry service, or no default and no recorded selection) are unchanged.

## Testing

`packages/core/agent-loop/tests/preset-fallback.spec.ts` boots the real factory, registry, and JSONL persistence: no-preset creation joins the default and logs the selection; a preset-composed baseline followed by a raw resume keeps the header tool set identical with no removal event; a genuine composition change still logs addition and removal; recorded preset beats default; setup-bound presets are not overridden; preset-free and no-default deployments stay unbound. `packages/preset/agent-preset-registry/tests/registry.spec.ts` pins the `composeFallback` contract: already-bound skip, recorded-selection preference without a duplicate event, no-target undefined, and unavailable-preset rejection.

## Related

- [Agent preset registry](../../../../packages/preset/agent-preset-registry/README.md)
- [Agent loop creation and teardown](../../../../packages/core/agent-loop/README.md#understand-the-implementation)