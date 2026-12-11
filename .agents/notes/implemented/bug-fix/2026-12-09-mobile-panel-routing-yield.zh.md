# Agent Note: 全局主面板接管窄视口 shell 主视图

Status: implemented

[English](2026-12-09-mobile-panel-routing-yield.md) | 中文

## Problem

窄帧（低于 768px 抽屉断点）下，右栏仅凭视口宽度推导全屏（`autoFullscreen = viewportWidth < 768`）。其默认 guide 页（「开始」）遂以全屏 dock 层（40）绘制一块覆盖整个视口的面板，盖住中列。从侧栏打开的全局主面板（技能、知识库、插件）渲染进中列，却被 guide 盖住而不可见；guide 的 dock 层还拦截面板自身固定底栏 tab（z-index 30）的指针。390×844 下技能面板 DOM 已在，移动主视图却仍是 guide home；技能中心分页验收因底栏 tab 被指针拦截而不得不程序化点击。

## Decision

`RightbarSeat` 读取全局 `usePanelInfo`，推导有效展开态：窄帧且全局主面板激活时，自动全屏 guide 让位（`expanded = 记录的展开态 && !(autoFullscreen && globalPanelActive)`）。让位是纯呈现派生——不记录收起，故关闭面板即恢复 guide；手动全屏模式（用户的明确选择）不受影响。`AppFrame` 在抽屉帧显示全局面板时渲染窄帧返回控件（`PanelBack`，`data-panel-back`，本地化 `common:back`），调用 `actions.selectPanel(null)` 回到会话。`PanelBack` 自行订阅面板选择，故面板切换不会让列帧重渲染其它 slot；样式表通过 `:has([data-panel-back])` 将抽屉 opener 右移并加宽 leading 让位。桌面几何不变：断点以上 `autoFullscreen` 为 false，右栏在全局面板旁保留其轨道。

## Alternatives considered

- **面板打开时在 store 里收起 guide。** 记录的 `setExpanded(false)` 若不在返回时二次改写就无法恢复 guide，且会丢失用户的展开偏好。纯派生自动恢复。
- **让 `AppFrame` 订阅面板选择。** 那会在面板切换时重渲染每个帧 slot，破坏「仅切换 keyed main outlet」不变量；自订阅的 `PanelBack` 子组件保持帧稳定。
- **把面板 tab bar 抬到全屏 dock 层之上。** 治标；guide 仍在视觉上盖住面板。移除覆盖同时修好可见性与指针可达。

## Consequences

移动端全局面板拥有主视图，返回控件回 home；guide 在返回时恢复。技能中心固定底栏 tab 不再被 guide dock 层指针拦截。桌面三列行为保留（回归断言）。返回控件仅在窄抽屉帧且有激活全局面板时出现。

## Testing

`packages/client/ui-sidebar-right/tests/seat.client.spec.tsx`（「RightbarSeat narrow global-panel yield」）：390px 下全局面板激活时 guide 报告关闭、帧 `closeRightbar`，记录的 layout 未被改写，返回恢复展开的 guide；1440px 下右栏在全局面板旁保持显示（`openRightbar(true, false)`）。`packages/client/ui-layout/tests/app-frame.client.spec.tsx`：返回控件仅在窄抽屉且有激活面板时挂载，带 `back` 标签，点击清除面板，随后消失；keyed-main-outlet 不变量仍成立。隔离 :3091 web 载体 ego-browser 实机验收 390×844：插件全局面板在中列像素可见且带返回控件，控件回 home，桌面三列几何完整（截图本地归档于 `/root/.dsh/evidence/accept-plugins/`）。

## Related

- `packages/client/ui-sidebar-right/src/client/shell/SidebarRight.tsx`
- `packages/client/ui-layout/src/client/AppFrame.tsx`