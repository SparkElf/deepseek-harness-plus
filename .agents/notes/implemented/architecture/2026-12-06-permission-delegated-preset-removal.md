# Agent Note: Retire the delegated permission preset and its display-only gate

Status: implemented

English | [中文](2026-12-06-permission-delegated-preset-removal.zh.md)

## Problem

A deployment profile patch named the delegated child's pinned bundle (`danger-full-access` sandbox with `never` approval) as a configured `delegated-full-access` preset, because the base bundle composes Full access with `approval: allow` and the pinned bundle therefore matched no switchable preset. The process catalog advertises every configured preset as a switch target, so the entry leaked into every session's permission menu with Host-supplied English copy. A first fix added a `selectable: false` display-only gate and a Chinese label for the entry; the product decision then retired the custom preset entirely: delegated subagents act under the official preset system, and a deployment-specific preset for them has no owner beyond that one entry.

## Decision

- The base bundle no longer configures `delegated-full-access`; the configured table holds only the official selectable presets.
- The `selectable` field is removed from `PresetSpec`, the plugin Config, and the catalog `PresetOption`; `names`, `catalog()`, `optionOf()`, the write path, and the client pick surfaces return to advertising and filtering nothing beyond the official table plus the fixed Auto contribution. The gate had exactly one consumer, the retired entry, so keeping it would leave an abstraction without an owner.
- Stored sessions whose log records the retired identity keep their durable facts: `current()` resolves an unknown recorded selection through the ordinary knob mathematics — the first configured bundle that matches, else the derived `custom`. With the base table (Full access = `allow`) a delegated child's pinned bundle derives `custom`; with an official-style table (Full access = `never`) it matches `danger-full-access`. Neither path rewrites the stored knobs nor throws at resume.
- Deployment profile and mirror copies of the retired entry are eliminated by profile rematerialization in the regular release batch, not by hot edits: `ensureProfile` and `dsh-plus start` apply `retireDelegatedPermissionPreset` to the profile's `cordis.patch.yml`, and the mirror build re-runs `install --dry-run` after `carry-profile-state` replaces the loader layer, so a carried copy is cleaned before the launcher reads it.

## Alternatives considered

**Keep the display-only gate and the Chinese-named entry.** Names the delegation boundary for child sessions, but presents a deployment-specific subagent state as product surface and keeps a config field whose only consumer is that entry; the product decision places subagents under the official preset system.

**Keep the gate without the entry.** The gate would have no current consumer or contract; the package rules tie every abstraction to a current owner and need.

**Keep the entry switchable with translated copy.** Lets a human pin a session to the delegation deny-by-design boundary and still leaks a subagent-only state into ordinary menus.

## Consequences

Child sessions carrying the retired identity show the official derived state (`custom` under the base table) instead of a bespoke label; the shipped client copy for `custom` is unchanged. The catalog wire loses the optional `selectable` field added by the superseded display-only change; absent-field clients are unaffected because the field never shipped in a release. The superseded display-only Agent Note is consolidated into this record and its triplet removed.

## Testing

`packages/interaction/permission-presets/tests/permission-presets.spec.ts` ("retired preset identities in stored sessions") pins: a seeded retired identity plus pinned knobs resumes without error and derives `custom` under a Full-access-`allow` table with the stored selection and knobs untouched; the same seed matches `danger-full-access` under the official Full-access-`never` table. The reverted display-only suites return to the official catalog and pick-surface behavior. `packages/bundle/plus/tests/retired-permission-preset.spec.ts` pins the layer migration: the retired key with its display-only fields and attached comments is removed while every other row stays verbatim, the drop is idempotent, malformed or absent layers are left alone, and `ensureProfile` cleans a carried drift layer on both materialization paths.

## Related

- [Permission presets subsystem](../../../../docs/subsystems/permission-presets.md) — the knob mathematics that resolves retired identities.
- [Historical sandbox switching design](../../archived/feature/2026-07-06-sandbox.md) — the original knob composition rationale.