# Agent Note: 移动 44px 触控命中区下限由单一共享 token 承载

Status: implemented

[English](2026-12-11-mobile-touch-target-floor.md) | 中文

## 问题

触控客户端沿用了细指针控件尺寸：36px/28px 按钮、32px 会话与工作区行、34px 菜单行、20px 设置信息按钮。移动 P1 设计（§5.4）要求交互目标 44px 命中区下限，在 390px 验收视口测量，且不回归桌面布局。

## 决策

单一共享 token 拥有下限：`ui-theme/src/styles/base.css` 的 `--dsw-touch-target-min: 44px`，与圆角刻度并列。组件在 `@media (pointer: coarse)` 下消费它——响应式规则已在用的主指针查询——细指针保持全部紧凑尺寸，桌面快照不受影响。

已应用面（设计优先清单）：

- `ui-primitives` Button：`.md`/`.sm` 增 `min-height` 至下限；紧凑字号不变。覆盖审批卡拒绝/允许/始终按钮与全部原语按钮。
- `ui-primitives` Menu：`.list`/`.submenu`/`.denseList` 的 `--dsh-menu-row-height` 升至下限；该变量已驱动项 min-height 与可见行 max-height，整个菜单协调缩放。
- `ui-workspace` 行：项目/会话行由 32px 升至下限；既有 `hover:none` 块保持无 hover 时行动作可见。
- `ui-action-cards` SettingsRow：信息按钮保留 20px 图形，按钮盒达下限。
- `ui-input-trigger` MenuView：命令菜单项由 34px 升至下限。

输入区本身已满足下限（多行卡片、coarse 下 16px 字号防 iOS 聚焦缩放），无需改动。

测量是 verify-kit 验收任务（`tests/mobile-touch-targets-3091-verify.mjs`）：390×844 触控模拟，枚举首页与设置页每个可见交互目标的包围盒，断言下限并本地归档截图。新表面采用 token，不散落 44px 魔法数。

## 曾考虑的替代方案

**逐面散落 44px 字面量。** 各组件字面量重复下限且各自漂移；单一共享 token（`--dsw-touch-target-min`）拥有下限，新表面采用 token。

**对所有指针抬升控件尺寸。** 无门控的下限会回归桌面紧凑布局。每条规则以 `@media (pointer: coarse)` 门控，细指针保持全部紧凑尺寸，桌面回放快照不受影响。

**用桌面回放快照验收。** 桌面录屏不经过 coarse 指针规则，呈现不了下限；改由 verify-kit 测量任务在 390×844 触控模拟下枚举每个可见交互目标。

## 后果

优先面在验收视口达到下限：ego 测量任务 2/2 通过——composer 输入区≥44px，侧栏 47 行会话/工作区行全部≥44px，零违规。菜单协调缩放，因为行高变量同时驱动项 min-height 与可见行 max-height。

密集附件控件不在 P1 范围：测量只报告、不断言下限。桌面保持全部紧凑尺寸，回放快照不变。新表面采用共享 token 而非 44px 字面量；测量截图按仓规本地归档。

## 验证

五个受影响包的 focused client 套件；测量任务在隔离 :3091 载体（source 模式）执行。桌面回放快照不受影响，因为每条规则都以 `pointer: coarse` 门控。
