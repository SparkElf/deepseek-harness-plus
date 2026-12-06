# Agent Note: The personal edition keeps the market without its sidebar row

Status: implemented

English | [中文](2026-12-07-personal-market-sidebar-row-only.zh.md)

## Problem

[The personal edition excludes the plugin market](../simplification/2026-12-06-personal-edition-no-plugin-market.md) removed `dshmarket` from the personal edition to take its sidebar row out of the personal sidebar. The removal also took the market's other personal-edition work with it: the Plugins-page market tab, one-click install/update/uninstall, and the client-only auto-mount shim. The user's decision is narrower — the personal sidebar carries no market row, and the market's other features stay. Since 1.85.1 the market registers its `sidebar.panellist` row unless a saved answer turns it off (the default flipped from off to on), and neither the ui-sidebar row registry nor the market's loader Config exposes a visibility knob.

## Decision

`dshmarket` returns to the personal edition's `bundles` and `packages` at the reviewed pin `1.85.1`; the team projection is unchanged and intranet-team still does not install it. The personal edition declares `marketSidebarEntry: false`, and `ensureProfile` seeds that answer into the market's own durable state (`<profile>/.dsh-market/state.json`, `sidebarEntry: false`) — the store the market's settings card writes through `/dsh-market/sidebar-entry` and the browser gate (`createSidebarEntry`) reads to register or retract the row. The seed is a default, not a choice: it writes only while no boolean answer is saved, never overwrites either saved value, merges into an existing state, and leaves an unreadable file to the market's own recovery; the write is atomic. The `plus-office-preview` insert from the exclusion note remains: the market's client-only shim skips packages the bundle layer already mounts (#1137), so the explicit row and the restored market do not double-mount.

## Alternatives considered

**Keep the exclusion.** Rejected by the user's decision: it removed install and auto-mount features the personal edition keeps.

**A row-filter in the official ui-sidebar through the Plus patch set.** Rejected: the row registry renders every `sidebar.panellist` entry and has no visibility knob, so this needs a new official-package patch and republish; the shared Plus bundle layer cannot carry an edition-conditional config (personal and team mount the same layer), and the settings card would report the row on while the sidebar hides it.

**A dshmarket Config field.** Rejected: the 1.85.1 Config carries no sidebar field and the saved state answer outranks loader config; adding one means a third-party patch against the pin.

**Client-side DOM/CSS suppression.** Rejected: no supported seam; the market would still count the row as an open door.

## Consequences

The personal profile carries the market's full host and client again: the Plugins-page tab, install/update/uninstall, and the client-only auto-mount return, while the sidebar row stays absent until the user turns it on in the market's settings card — a saved answer, either value, outranks the seed. Profile materialization writes one more file (the market's `state.json`), so the installer is coupled to the market's durable `sidebarEntry` boolean; a future market storage change must keep that key or move the seed with it. The team and intranet-team projections are untouched.

## Verification

`market-edition.spec.ts` reads the shipped manifest: personal and team both carry `dshmarket` at `1.85.1`, personal alone declares `marketSidebarEntry: false`, and team leaves the answer to the market default. Seed unit tests cover fresh, merged, chosen (on and off), unreadable, and non-object state plus the no-fact and no-package guards; dry-run `ensureProfile` materializations of the shipped editions prove the wiring. A worktree mirror boots the personal profile on :3091: the sidebar carries no market row while the Plugins page keeps its market tab and install flow.

## Related

- [The personal edition excludes the plugin market](../simplification/2026-12-06-personal-edition-no-plugin-market.md) — partially superseded: the exclusion is reversed by the user's decision; the `plus-office-preview` insert and its rationale remain.
