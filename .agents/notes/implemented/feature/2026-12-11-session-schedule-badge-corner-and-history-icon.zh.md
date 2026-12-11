# Agent Note: 会话定时徽标角与消息记录图标

Status: implemented

[English](2026-12-11-session-schedule-badge-corner-and-history-icon.md) | 中文

## Problem

会话页头工具条曾出现两个相邻的时钟字形：Task Bus 消息记录按钮绘制本地 16 单位时钟 SVG，ui-schedule 目录动作绘制产品 sprite 时钟。侧栏中，同一个定时时钟在有空闲头像的行上inline 排在头像与标题之间，而该行的实时状态早已拥有头像右下角的徽标角。

## Decision

Task Bus 历史按钮及其模态空态渲染 lucide `MessageSquareText`，16px、strokeWidth 24/16，与 shell 16-viewBox 页头字形相同的 1px-at-16 笔画（BotPanelIcon 先例）；本地时钟 SVG 删除。aria-label、title 与 locale 文案不变。

ui-workspace 用 row 自有的 `.rowLeading` wrapper 包裹 `sidebar.session.row.leading` seat。头像 seat 渲染内容时，wrapper 取实时状态徽标的完全相同角位（right -2px、bottom -1px）、sidebar-fill 底色与 1px box-shadow 环，并沿用徽标 1px 内 padding 规则：10px 盒装 8px 字形，对应 9px 盒装 7px 环。占用方内容经 renderer 的 data-slot/data-slot-item seam 尺寸化，绝不依赖占用方 class 名。无头像行保持居中 16px 格，与状态点的无头像行为一致。标记保留 stopPropagation 按压守卫、visually-hidden 计数标签与悬浮卡定时段落。

## Alternatives considered

**保留 inline 时钟仅改颜色。** 否决：同一工具条两个时钟仍读作一个重复控件，且头像与标题之间的 inline 字形与标题轴争位。

**由 ui-schedule 新增头像徽标 seat。** 否决：row 拥有 cell 几何，且仅在渲染期经 CSS :has 感知头像存在；第二个 seat 会重复该检测并把徽标角拆给两个 owner。

**向产品 sprite 增加消息字形。** 本次否决：lucide-react 已是仓内 plus 插件图标的笔画族来源（bot-agent、knowledge-base），私有 bundle 副本不新增 module-table 边。

## Testing

rows.client.spec.tsx 断言无头像行的 leading wrapper 位置与有头像行的徽标 wrapper；ui-schedule 的 browser-plugin spec 保留标记注册与销毁覆盖。隔离 :3091 载体实机验收（plus profile 加 task-bus 挂载 overlay、proactive 暂停）记录工具条双按钮、两个页头表面，以及一个 bot preset 会话——其定时任务由真实模型轮次创建；徽标角相对头像 rect 断言。3000 嵌入面提供只读 before 证据。

## Consequences

leading seat 的几何契约现在包含头像徽标角；占用方须渲染单一可缩放字形盒。Task Bus client bundle 私有打包 lucide-react（devDependency），其许可证进入分发浏览器载荷披露。Edition 到达：task-bus 挂于 team 与 intranet-team bundles；ui-workspace 与 ui-schedule 随 web-app bundle；头像占用方随 plus bundle。
