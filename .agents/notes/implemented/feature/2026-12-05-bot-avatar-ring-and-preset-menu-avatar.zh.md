# Agent Note: Bot avatar rows spin a ring, and the preset menu marks bot entries

Status: implemented

[English](2026-12-05-bot-avatar-ring-and-preset-menu-avatar.md) | 中文

> 下文的头像外环实现已由[头像行在角落 badge 内旋转 ongoing 活动](2026-12-06-avatar-ongoing-corner-spinner.zh.md)取代；preset 菜单头像决策仍然现行。

## Problem

两个 bot 面观感不佳。头像 seat 有内容的会话行，仍在右下角 9px badge 里显示 ongoing 像素追逐矩阵；14px 矩阵溢出 badge，在头像上读作一团暗斑而非清晰的活动态。新会话 preset 菜单里 bot preset（含超级助手）与部署普通 preset 毫无区分——没有任何标记指明哪些条目是 bot。

## Decision

**头像行的 ongoing 活动是绕头像旋转的外环。** 侧栏会话行（`Rows.tsx`）与子代理目录行（`SubagentCatalog.tsx`）的状态 wrapper 带 `data-status`（主状态）。CSS 经渲染器稳定的 `data-slot`/`data-slot-item` seam 选中已填充的头像 seat，对 `data-status='ongoing'` 把 badge 盒撑过 20px 头像成为 2px 边框环（ongoing 蓝取静态色阶步，与 `StateDot` 同一先例），隐藏内部矩阵，保留读屏标签。其他状态保持右下角 badge；无头像行保持居中点。`prefers-reduced-motion` 停转。wrapper 属性用 `data-status` 而非 `data-state`，绝不与 `StateDot` 自身、被测试与样式选中的 `data-state` 词汇冲突。

**preset 菜单声明头像 child slot；bot-agent 占据它。** `ui-agent-preset` 声明 `agentPreset.seat.item.avatar`（list、root、inline；owner `{ presetId }`）作为 hero chip 的 child，在每个条目名称/描述列左侧渲染。`bot-agent` 注册 `PresetSeatAvatar`：条目 preset id 命名它拥有的 bot 时画 16px bot 头像，否则不渲染。普通 preset 不产生头像盒，行保持纯文本外观。roster 不携带头像元数据；slot 把头像知识留在拥有 bot 的插件里。

## Alternatives considered

**由头像占据者（bot-agent）渲染外环。** 否决：活动态属于行拥有者而非头像占据者；占据者知道 bot，行知道状态。CSS seam 组合两者而互不 import。

**在 preset roster 里携带头像 key。** 否决：roster 是 preset 注册表的显示契约（id/name/description）；加入 bot 专属媒体会让每个 preset 面耦合 bot 存储。child slot 让拥有插件只在需要处贡献标记。

**wrapper 复用 `data-state`。** 否决：`StateDot` 已在自身元素发布 `data-state`，现有规格按 `[data-state=…]` 计数；第二个发布者会静默翻倍计数。`data-status` 命名行的主状态而不进入该词汇。

## Consequences

**bot 行的活动一眼可读。** 外环环绕头像而非在其上结团，侧栏与目录皆然。代价是每个面多一条 CSS `:has()` 选择器，复用 badge 已在用的同一可寻址 seam。

**菜单里 bot preset 视觉可区分。** 标记只出现在 bot-agent 拥有的条目；没有该插件的部署菜单渲染不变。slot 由 `ui-agent-preset` 声明，占据者经 `slots.inject` 注册并随其 fiber 卸载。

## Testing

rows 与 catalog 规格断言 wrapper 携带主 `data-status`；preset 组件规格断言每个条目都按其 preset id 提供头像 seat；`preset-seat-avatar.client.spec.tsx` 钉住占据者的自有/外部/空列表行为。
