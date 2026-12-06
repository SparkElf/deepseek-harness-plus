# Agent Note: Name derived permission states without advertising them as choices

Status: implemented

English | [中文](2026-12-06-permission-display-only-presets.zh.md)

## Problem

The base bundle composes Full access with `approval: allow`, while the subagent seam pins delegated children to the parent sandbox with `approval: never`. That bundle matches no switchable preset, so a delegated child session derived `custom` and its composer showed an English "Custom" label. A deployment-local profile patch named the state by configuring a `delegated-full-access` preset with an English label; because the process catalog advertised every configured preset as a switch target, the entry leaked into every session's permission menu as an English, icon-less row.

## Decision

- `PresetSpec.selectable?: boolean` (default `true`). `false` names a derived state for display only: `names`, the `/permission` command table, `set()`/`setPreset`, and `catalog().defaultOptions` exclude it, while `derive()` still matches it so the current value carries the name. `catalog().options` includes it with `selectable: false` so a client can label the current value.
- A display-only `defaultPreset` fails loud at plugin load and on settings reads.
- The client pick surfaces (composer menu and slash picker) filter `selectable === false`; the trigger and current-value lookup keep the complete catalog.
- The base bundle configures `delegated-full-access` (`danger-full-access` + `never`, `selectable: false`) with the Chinese product label 委托完全权限 and a Chinese description. Configured preset presentation stays Host-owned copy; the shipped locale dictionaries own only the fixed protocol identities (`auto`, built-ins).

## Alternatives considered

**Remove the deployment preset.** Restores the English `custom` trigger in delegated child sessions and drops the delegation-boundary explanation the naming was added for.

**Keep the entry switchable and translate its label.** Lets a human pin their own session to the delegation deny-by-design boundary and presents a subagent-only state as a user choice; the defect is an entry that should not be a choice at all.

**Client locale keys for the delegated id.** Hardcodes a deployment-configured preset key into shipped client copy; the locale-owned copy rule covers client code, while configured preset presentation is Host-owned by design.

**A reserved derived identity like `custom`.** Would need delegation-source awareness in the shared knob fold and would shadow Full access in deployments whose full preset already uses `never`; a config flag keeps the mechanism deployment-opt-in.

## Consequences

The catalog wire gains an optional `selectable` field; absent means selectable, so older clients keep treating every entry as a choice. Deployments that configured the English entry must update their profile patch in the same release window; the plus-129 profile patch carries the Chinese display-only entry. The Settings row never offers display-only states because `defaultOptions` excludes them Host-side.

## Testing

`packages/interaction/permission-presets/tests/permission-presets.spec.ts` ("display-only presets") pins catalog/default/names exclusion, current-value naming of the pinned bundle, `set()` and Remote refusal without writes, and load-time refusal of a display-only default. `permission-select.client.spec.tsx` pins menu filtering with a display-only current label and tooltip; `browser-plugin.client.spec.ts` pins slash-picker filtering.

## Related

- [Permission presets subsystem](../../../docs/subsystems/permission-presets.md) — the catalog and current-selection contract this flag extends.
- [Historical sandbox switching design](../../archived/feature/2026-07-06-sandbox.md) — the original knob composition rationale.