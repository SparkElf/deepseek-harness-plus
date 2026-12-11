# Agent Note: Mobile 44px touch-target floor rides one shared token

Status: implemented

English | [中文](2026-12-11-mobile-touch-target-floor.zh.md)

## Problem

Touch clients inherited the fine-pointer control sizes: 36px/28px buttons, 32px session and workspace rows, 34px menu rows, 20px settings info affordances. The mobile P1 design (§5.4) requires a 44px hit-target floor on interactive targets, measured at the 390px acceptance viewport, without regressing the desktop layout.

## Decision

One shared token owns the floor: `--dsw-touch-target-min: 44px` in `ui-theme/src/styles/base.css`, beside the radius scale. Components consume it under `@media (pointer: coarse)` — the primary-pointer query the responsive rules already use — so fine pointers keep every compact size and desktop snapshots are untouched.

Applied surfaces (the design's priority list):

- `ui-primitives` Button: `.md`/`.sm` gain `min-height` at the floor; the compact font stays. This covers the approval card's reject/allow/always actions and every primitive button.
- `ui-primitives` Menu: `--dsh-menu-row-height` rises to the floor for `.list`/`.submenu`/`.denseList`; the variable already drives item min-height and the visible-rows max-height, so the whole menu scales coherently.
- `ui-workspace` rows: project/session rows rise from 32px to the floor; the existing `hover:none` block keeps row actions visible without hover.
- `ui-action-cards` SettingsRow: the info affordance keeps its 20px glyph but its button box reaches the floor.
- `ui-input-trigger` MenuView: command-menu items rise from 34px to the floor.

The composer input area already satisfies the floor (multi-line card, 16px font floor under coarse for iOS focus zoom); no change was needed there.

Measurement is a verify-kit acceptance task (`tests/mobile-touch-targets-3091-verify.mjs`): 390×844 with touch emulation, enumerating every visible interactive target's bounding box on home and settings, asserting the floor and archiving screenshots locally. New surfaces adopt the token rather than scattering 44px literals.

## Alternatives considered

**Scattering 44px literals per surface.** Per-component literals duplicate the floor and drift independently; one shared token (`--dsw-touch-target-min`) owns it, and new surfaces adopt the token.

**Raising control sizes for every pointer.** An ungated floor regresses the compact desktop layout. Every rule is gated on `@media (pointer: coarse)`, so fine pointers keep every compact size and desktop replay snapshots are untouched.

**Accepting the change through desktop replay snapshots.** Desktop recordings do not exercise coarse-pointer rules and cannot show the floor; a verify-kit measurement task enumerates every visible interactive target at 390×844 with touch emulation instead.

## Consequences

The priority surfaces reach the floor at the acceptance viewport: the ego measurement task passes 2/2 — the composer input area is ≥44px and all 47 sidebar session/workspace rows are ≥44px with zero violations. Menus scale coherently because the row-height variable drives both the item min-height and the visible-rows max-height.

Dense attachment controls stay outside the P1 scope: the measurement reports them without asserting the floor. Desktop keeps every compact size and its replay snapshots are unchanged. New surfaces adopt the shared token instead of 44px literals, and the measurement screenshots archive locally per the repository evidence policy.

## Verification

Focused client suites for the five touched packages; the measurement task runs on the isolated :3091 carrier (source mode). Desktop replay snapshots are unaffected because every rule is gated on `pointer: coarse`.
