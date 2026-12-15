# Agent Note: Baseline seat and session-panel specs follow the shipped persistence and global-panel semantics

Status: implemented

English | [中文](2026-12-14-baseline-specs-follow-shipped-semantics.zh.md)

## Problem

Nine tests stayed red on master across releases: four in `packages/client/ui-sidebar-right/tests/seat.client.spec.tsx`, one in `packages/client/ui-session-panel/tests/visibility.client.spec.ts`, one in `packages/client/ui-session-panel/tests/section-order.client.spec.ts`, and three in `packages/client/ui-sidebar-right/tests/apply.client.spec.ts`. They asserted behaviors the product had already intentionally changed: localStorage writes landing synchronously on every store mutation, the right Sidebar hiding its Session content and dropping its on-screen name whenever a global main panel was active, and a plugin-owned `sidebar.close` context-menu registration that the docking kit's tab menu has since replaced. The red set masked real regressions in these files and forced every batch to carry a baseline-failure-set diff to prove zero regression.

## Decision

The nine assertions follow the shipped semantics; no product code changes.

The two persistence specs advance the store engine's documented trailing debounce before reading storage: `vi.useFakeTimers()` and `vi.advanceTimersByTime(300)` after the move or toggle, then the localStorage and rehydration assertions, with `vi.useRealTimers()` in `afterEach` as the restoration fallback. The debounce contract itself — one trailing write per burst, `pagehide` and tab-hide flush, `flush()`/`cancel()` — is owned by [the GenUI keystroke-lag fix](../bug-fix/2026-12-07-genui-question-input-keystroke-lag.md) and covered by `packages/client/store/tests/store.client.spec.ts`; the consumer specs observe the persisted value, not the window's internals.

The four seat specs follow the right column's shipped global-panel behavior: `RightbarRoot` no longer gates Session content on `activePanelId === null`, and the plugin names the selected Session as on screen whenever one is selected, so the column stays usable and addressable beside a global main panel ([the narrow-frame yield note](../bug-fix/2026-12-09-mobile-panel-routing-yield.md) records the desktop geometry as unchanged). The realigned tests assert: the Session content stays shown and the recorded layout is retained beside a global panel; `mounted` keeps naming the Session while a Conversation opener stands down with the Conversation and opens into the same Session's store on return; the opening mark survives a global-panel round trip until its transition ends, while leaving the screen with the Session cancels the slide and returning shows the items in place; the reveal glow plays on beside a global panel, and a hidden Session ends its glow, never replays it, drops a request hidden in the same commit, and leaves a later mount unplayed.

The session-switch scenarios mount the seat with `keepMounted: true`. A resource tab is not a content tab (`isContentTab` matches `openContent` addresses), so without retention the Session's view is pruned on switch and its panel unmounts instead of hiding; retention keeps the view mounted so the assertions observe the hidden-but-retained path — the opening mark cleared through the render-time active check and the glow ended through its effect cleanup.

The three `apply.client.spec.ts` wiring reds follow the same on-screen semantics and the kit-owned close gesture. The on-screen test asserts the selected Session stays named beside a global main panel and is unnamed only when no Session is selected. The seat-wiring test asserts the named Session's surface still takes `toggleExpanded()` beside a global panel, and that the `no session surface is mounted` guard fires only with no Session selected. The tab-menu test asserts the plugin's current context-menu surface: a tab target resolves to embedder registrations only — the plugin registers the `sidebar.close` icon and the `tab` content seat but no close actions of its own, because the docking kit's tab menu owns the close gesture ([the docking-infrastructure note](../../archived/feature/2026-09-04-right-sidebar-docking-infrastructure.md) records the context menu as carrying close plus embedder items). The closeable-set and stale-anchor logic the old `sidebar.close/others|right` actions exercised stays covered by its current owners: `service.client.spec.ts` asserts `menuTabs`/`closeIn` (including a moved anchor resolving empty), and the seat and dockkit specs assert the kit menu's close and dismiss.

## Alternatives considered

**Restore synchronous writes for the docking preference and section order.** Rejected: the debounce is the engine's deliberate contract for every persisted store, and its `pagehide`/tab-hide flush already covers reload and close; exempting two stores would reintroduce per-mutation serialize-and-write and split the persistence semantics.

**Restore the global-panel hide in `RightbarRoot`.** Rejected: the right column staying usable beside a global main panel is the shipped decision — gating on `activePanelId === null` only made the column render empty there, and the narrow-frame yield already owns the small-viewport case. Restoring the hide would empty the column beside the knowledge base on desktop.

**Delete the nine tests.** Rejected: each owns coverage nothing else carries — the persistence round trip through a second plugin instance, the opener acting into the named Session's store, the opening mark's full lifecycle, the glow's once-only and on-screen guarantees, the on-screen naming and toggle guard, and the embedder-only tab-menu surface. Realignment keeps that coverage against the current behavior.

**Restore the plugin-owned `sidebar.close` context-menu registration.** Rejected: the close gesture moved to the docking kit's tab menu by design, and the service layer keeps the closeable-set logic; reviving a second close-action registration would duplicate the kit's menu and re-split the close surface the docking-infrastructure decision unified.

## Consequences

The nine baseline reds are gone and the specs assert what the product ships; the session-switch naming-order hazard keeps its own unchanged guard (`names the arriving Session before a Conversation opener acts in the commit that switches Sessions`). The change is test-only: no package source, artifact, or version changes. The specs now document, by assertion, that the right column's global-panel behavior is a presentation derivation rather than a recorded collapse, and that the tab context menu carries embedder items while the kit owns close.

## Testing

`vitest run` on the three originally-red files with `--maxWorkers=1` passes 82/82; `apply.client.spec.ts` passes 11/11; the full `ui-sidebar-right` and `ui-session-panel` package suites pass 485/485 with no failures. The failure-set diff against the master baseline is empty on the only-in-mine side (all nine baseline reds cleared, none added). Real-device ego-browser acceptance on the isolated `:3091` carrier through the shared verify-kit proved the central behavior change with archived screenshots: with the plugins global main panel filling the center column, the right Sidebar stays shown and open beside it (`sidebar-beside-plugins-panel-desktop.png`, `sessionHidden:false panelOpen:true`). The docking-preference, section-order, and reveal-glow real-device walks did not complete: across repeated runs the isolated carrier proved unstable — the verify-kit page fixture's `taskSpace()` call intermittently failed (while standalone space creation still worked), and the carrier's workspace/session selection timed out before the panel toggle rendered. Those three behaviors stay covered by the realigned unit tests, which exercise the real store engine (debounce advance and rehydration) and the real production components and service. Evidence archives under `/root/.dsh/evidence/baseline-reds-fix/` and `/root/.dsh/evidence/baseline-reds-accept/`.

## Related

- [A global main panel takes over the narrow shell viewport](../bug-fix/2026-12-09-mobile-panel-routing-yield.md)
- [GenUI question input keystroke lag](../bug-fix/2026-12-07-genui-question-input-keystroke-lag.md)
- [Right sidebar docking infrastructure](../../archived/feature/2026-09-04-right-sidebar-docking-infrastructure.md)
- [Session panel makes room](../../archived/feature/2026-11-16-session-panel-makes-room.md)