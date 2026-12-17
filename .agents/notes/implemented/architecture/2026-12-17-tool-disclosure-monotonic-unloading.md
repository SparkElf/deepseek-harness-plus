# Agent Note: Monotonic tool disclosure and deferred mid-session unloading

Status: implemented

English | [中文](2026-12-17-tool-disclosure-monotonic-unloading.zh.md)

## Problem

The tool-definition governance work hides plugin tool groups behind skill disclosure and switches the CUA Driver MCP server to on-demand loading, so the resident tool surface no longer pays for schemas most sessions never call. A natural follow-up is to unload tool definitions again once a turn no longer needs them. Unloading mid-session changes the declared tool list in the model request prefix: every request after the removal loses provider prefix-cache reuse from the first changed tool schema onward, and the session would have to decide when an unlock stopped applying without a durable signal.

The disclosure coordinator owns visibility against the session log. Its durable unlock facts (`skill/invocation`, `skill/reference-read`, and legacy `skill-invocation` message sources) are only ever added to a session's unlocked set and are replayed when an agent is created or resumed; the session log therefore has no record of a tool becoming unused.

## Decision

Tool disclosure is monotonic for a session's lifetime. The coordinator starts a new agent with a deny mask over every declared-hidden tool, observes appended skill facts live, replays the session's durable facts at creation, and never removes an unlock key while the session lives. A group unlocked by loading a skill or reading a reference stays visible for the rest of the session and after resume. An equal deny set keeps the installed restriction, so repeated recomputation does not change the tool list or the request prefix.

Mid-session unloading is deferred. No eviction rule, idle expiry, context-pressure trigger, or per-turn tool filtering ships. The open question a future unloading design must answer is which durable, replayable signal marks a group no longer needed, whether unloading may happen only at an explicit reset boundary or a new session, and whether the schema-token saving is worth invalidating the provider prefix cache on long sessions. This extends the shipped mechanism in [session tool disclosure](../feature/2026-12-10-tool-disclosure.md).

## Alternatives considered

**Unload after a turn or idle timeout.** This would lower the tool budget after a capability is used, but shrinking the declared tool list mid-session invalidates the provider prefix cache from the first changed schema onward and conflicts with the durable replay rule: a resumed session would re-show tools its records had unlocked. The saved tokens are paid back by cache misses on the following request.

**Per-turn selection from the current user message.** Selecting only tools named or implied by the latest message hides tools the model is meant to discover through the skill catalog, adds a routing decision on every turn, and still changes the tool prefix whenever the selection changes.

**An explicit close-skill tool or per-tool unload event.** This adds a protocol object and lifecycle for a capability whose usage boundary is not observable in the session log today; it would also let a model drop tools it still needs on the next step.

## Consequences

A session that loads a skill or reads a reference pays the unlocked schemas for the remainder of that session, including after resume, while a fresh session returns to the hidden default. Resident tool cost falls through registration-time hidden groups and MCP on-demand loading, and the monotonic coordinator keeps the model request prefix stable between unlocks.

Long sessions can accumulate several unlocked groups until the session ends or compaction changes the request anyway. Any future unloading design needs its own durable event vocabulary and a measured cache-invalidation budget rather than a local removal in the disclosure coordinator.