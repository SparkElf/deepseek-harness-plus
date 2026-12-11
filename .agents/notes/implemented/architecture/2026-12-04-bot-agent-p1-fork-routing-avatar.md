# Agent Note: Bot subagents — fork preset selection, retrieval-summary routing, and source-tool-call avatars

Status: implemented

English | [中文](2026-12-04-bot-agent-p1-fork-routing-avatar.zh.md)

## Problem

P0 ([bot agents are storage-domain entities](2026-12-03-bot-agent-management.md)) binds a session to a bot by running its preset, but a delegated subagent could not run a bot preset while inheriting the parent's conversation: the fork backend rejected `agentPreset`, and the service vetoed preset selection on any context-inheriting provider. There was also no way to route a delegation to a bot by its advertised scenario, and no durable marker telling a subagent list which children a tool spawned.

## Decision

**Fork accepts an optional `agentPreset`.** The fork provider declares `capabilities.agentPreset: true`, and the service's `assertCapabilities` and the tool's `SubagentPresetSelection.assertProvider` drop the `inheritsParentContext` veto: the capability flag is the sole authority, matching the existing contract that `inheritsParentContext` is descriptive only. The creation flow is unchanged — the manager already receives the seed and `composition.agentPreset` separately. A seeded child appends its own `agent-preset/selected` after the inherited prefix, so the last-wins preset projection and cold resume pick the selected preset while the history stays the parent's. Spawn behavior is unchanged.

**Routing is a delegation-tool waterfall answered by bot-agent.** When neither the model nor the deployment named a preset and the provider supports `agentPreset`, `dsh-tool-subagent` emits `subagent/preset-proposal` with the task's description and prompt. `@sparkelf/dsh-bot-agent` answers with the best-covering custom bot: `matchBotPreset` scores the fraction of a bot's `retrievalSummary` tokens (lowercase ASCII words plus CJK character bigrams) present in the task, gated by the `routingMinCoverage` config (default `0.3`). The built-in is excluded and only bots whose preset registration succeeded are offered, so a proposal always names a mountable preset; no match inherits the parent's composition. The business rule stays in bot-agent, attached through the event registration surface.

**A tool-spawned child carries its source tool call in the parent catalog.** `SubagentStartRequest.sourceToolCallId` rides the delegation's `exec.callId` through the manager into a new catalog version 4 (`sourceToolCallId` optional), following the catalog's established 0→3 additive versioning; the released-format validator accepts version 4 beside version 3, and the projection state version bumps so stale checkpoints re-fold. The session header and descriptor versions are untouched, so existing children resume unchanged. `ui-subagent` declares a `subagent.catalog.row.avatar` seat rendered only for entries carrying a source tool call, and bot-agent registers the same `SessionRowAvatar` occupant (shared bot store) it uses for the session-row seat. The seat is declared by the Session panel section only: a slot has one declaring entry, and the shared catalog tree renders the seat only on the surface that declares it.

## Consequences

**A forked bot subagent keeps the conversation but changes persona and tools forward.** The inherited prefix is the parent's; the selected preset owns the child's system prompt and tool scope from its first request. Cold resume reads the child's own saved selection, not the creator's current composition.

**Routing never proposes the super assistant or an unregistered preset.** The built-in stays the user's main assistant; a deleted bot stops being offered immediately because the listener offers only live registrations.

**The avatar marker is a creation source record, not session origin.** A list distinguishes tool-spawned subagents by `sourceToolCallId`, so programmatic children (workflows) and historical entries keep the plain activity dot. Historical catalog versions 0–3 carry no marker and render no avatar.

## Alternatives considered

**Keep the `inheritsParentContext` veto and special-case fork.** Rejected: the capability flag already exists and the type contract documents `inheritsParentContext` as descriptive; a second veto duplicated the authority and contradicted the contract.

**Route inside the subagent service.** Rejected: the service is shared by workflows and other programmatic consumers that must not be routed to bots; the model-facing delegation tool is the correct seam.

**Carry `sourceToolCallId` in the session header or descriptor.** Rejected: a header field touches the released-format codec and SDK outputs, and a descriptor version bump would orphan existing children on resume. The parent catalog already records creation facts and versions additively.

**Declare the avatar seat on every catalog surface.** Rejected: a slot has exactly one declaring entry; the breadcrumb switcher and the panel section cannot both declare it. The seat lives on the panel section (the subagent list), and the shared tree renders it only where declared.