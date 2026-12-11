# Agent Note: A global main panel takes over the narrow shell viewport

Status: implemented

English | [中文](2026-12-09-mobile-panel-routing-yield.zh.md)

## Problem

On a narrow frame (below the 768px drawer breakpoint) the right Sidebar derives fullscreen from viewport width alone (`autoFullscreen = viewportWidth < 768`). Its default guide tab ("开始") then draws a viewport-wide panel at the fullscreen dock layer (40), covering the centre column. A global main panel opened from the sidebar (skills, knowledge, plugins) renders into the centre but stays invisible underneath the guide, and the guide's dock layer also intercepts pointers over a panel's own fixed bottom tab bar (z-index 30). At 390×844 the skills panel DOM was present while the mobile main view still showed the guide home; the skill-center pagination acceptance had to click programmatically because the bottom tab bar was pointer-blocked.

## Decision

`RightbarSeat` reads the global `usePanelInfo` and derives an effective open state: on a narrow frame with a global main panel active, the auto-fullscreen guide yields (`expanded = recorded expansion && !(autoFullscreen && globalPanelActive)`). The yield is a pure presentation derivation — it records no collapse, so closing the panel restores the guide, and manual fullscreen mode (the user's explicit choice) is untouched. `AppFrame` renders a narrow-frame return control (`PanelBack`, `data-panel-back`, localized `common:back`) while a drawer frame shows a global panel; it calls `actions.selectPanel(null)` to return to the conversation. `PanelBack` subscribes to the panel selection itself so the column frame does not re-render its other slots on a panel switch; the stylesheet shifts the drawer opener beside it and widens the leading clearance through `:has([data-panel-back])`. Desktop geometry is unchanged: above the breakpoint `autoFullscreen` is false, so the right column keeps its track beside a global panel.

## Alternatives considered

- **Collapse the guide in the store when a panel opens.** A recorded `setExpanded(false)` would not restore the guide on return without a second mutation, and would lose the user's expansion preference. The pure derivation restores automatically.
- **Subscribe `AppFrame` to the panel selection.** That re-renders every frame slot on a panel switch and breaks the "switches only the keyed main outlet" invariant; a self-subscribing `PanelBack` child keeps the frame stable.
- **Raise the panel tab bar above the fullscreen dock layer.** Treats the symptom; the guide still visually covers the panel. Removing the cover fixes visibility and pointer reach together.

## Consequences

On mobile a global panel owns the main view and a back control returns home; the guide restores on return. The skill-center fixed bottom tab bar is no longer pointer-blocked by the guide dock layer. Desktop three-column behaviour is preserved (regression asserted). The return control appears only on a narrow drawer frame with an active global panel.

## Testing

`packages/client/ui-sidebar-right/tests/seat.client.spec.tsx` ("RightbarSeat narrow global-panel yield"): at 390px the guide reports closed and the frame `closeRightbar` while a global panel is active, the recorded layout is untouched, and returning restores the open guide; at 1440px the right column stays shown beside a global panel (`openRightbar(true, false)`). `packages/client/ui-layout/tests/app-frame.client.spec.tsx`: the return control mounts only on a narrow drawer with an active panel, carries the `back` label, clears the panel on click, and disappears after; the keyed-main-outlet invariant still holds. Real-device ego-browser acceptance on the isolated :3091 web carrier at 390×844: the plugins global panel is pixel-visible at the centre with the return control, the control returns home, and the desktop three-column geometry is intact (screenshots archived locally under `/root/.dsh/evidence/accept-plugins/`).

## Related

- `packages/client/ui-sidebar-right/src/client/shell/SidebarRight.tsx`
- `packages/client/ui-layout/src/client/AppFrame.tsx`