# Agent Note: Resident avatar bind compares the deployment default preset, not the plugin context

Status: implemented

English | [中文](2026-12-10-resident-avatar-default-preset.zh.md)

## Problem

The resident super-avatar bind shipped in [the avatar feature](../feature/2026-12-10-proactive-resident-super-avatar.md) silently never fired in the production personal composition. `dressSession` gated the bind on `current === composedPreset(ctx)` where `ctx` is the proactive plugin's own context. `composedPreset` reads `generationFor(ctx)?.mount.presetId`; a plugin context is not mounted under a preset generation, so it returns `undefined` even when the resident session runs the deployment default (`'standard'`). The recorded preset `'standard'` never equals `undefined`, so the bind was skipped and the row kept no avatar. The isolated acceptance passed only because its fake left the recorded preset null, taking the `current === null` branch.

## Decision

The bind compares the recorded preset against the deployment default read from the preset registry's `defaultId` (`selectedDefault ?? default`), the same source `composeFallback` uses to bind a session that names no preset. `dressSession` binds `RESIDENT_PRESET` when the recorded preset is null or equals `defaultId`; a recorded preset that differs (a user choice) is respected and the skip is logged as a warning rather than silent. The `AgentPresetsFace` gains a `defaultId` member. A started session whose preset is still the default cannot be re-selected (`select` refuses a started turn with `agent-preset/locked`); that failure is logged, and the sanctioned migration is the archive-and-recreate cleanup lever, which creates a blank resident the bind can select.

## Alternatives considered

- **Compare `composedPreset(agent.ctx)` (the session agent's context).** Works because the agent ctx is mounted under the preset generation, but it reads the preset the agent currently runs rather than the deployment default the user did not choose; `defaultId` is the direct expression of "the user has not selected a preset" and matches `composeFallback`'s own default source.
- **Keep `composedPreset(pluginCtx)` and special-case undefined.** Rejected: it conflates "the plugin composes no preset" with "the session runs no default", which is exactly the production mismatch.

## Consequences

The bind fires in the production personal composition (recorded `'standard'` equals `defaultId`), so a freshly created resident wears the super avatar; the user-chosen-preset skip is observable in the log. The fix is confined to the proactive plugin's binding condition and face; bot-agent and the avatar rendering chain are unchanged.

## Testing

Focused plugin.spec adds the production-composition regression (plugin ctx composes no preset, `defaultId='standard'`, recorded `'standard'` → binds), the null-preset bind, the no-default-configured null bind, and the user-chosen skip now asserting the warning. The fake `agentPresets.composedPreset` returns undefined to mirror the production plugin context. 46 plugin tests green.

## Related

- [Proactive resident super avatar](../feature/2026-12-10-proactive-resident-super-avatar.md) — the feature whose bind condition this corrects.
