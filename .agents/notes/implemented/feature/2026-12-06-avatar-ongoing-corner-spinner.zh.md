# Agent Note: Avatar rows spin ongoing activity in a corner badge

Status: implemented

[English](2026-12-06-avatar-ongoing-corner-spinner.md) | 中文

## Problem

[bot 头像行旋转外环](2026-12-05-bot-avatar-ring-and-preset-menu-avatar.zh.md)落地的整圈外环把 ongoing 活动画成绕整个 20px 头像的 26px 圆环，四边各超出头像 3px。用户希望头像本身保持视觉安静，活动以头像右下角的一个小 spinner 呈现，也就是其他状态 badge 已经占据的那个位置。整圈还把 leading cell 挤向行标题与相邻行，且其几何与 done/warning/error badge 不同，导致行的标记随状态变化而跳变尺寸与位置。

## Decision

**已填充头像 seat 的行，其 ongoing 活动保留共享的右下角 badge，并在 badge 内旋转一个小环。**侧边栏会话行（`Rows.module.css`）与子智能体目录行（`SubagentCatalog.module.css`）的状态 wrapper 仍携带主状态的 `data-status`，CSS 仍经 renderer 稳定的 `data-slot`/`data-slot-item` seam 选中已填充的 seat。对 `data-status='ongoing'`，badge 保留共享的 9px 盒，位于 `right: -2px; bottom: -1px`，衬底为表面色（侧边栏 `--dsw-specific-sidebar-fill`、目录 `--dsw-alias-bg-base`）并带 1px 同色 shadow；一个 `::after` 伪元素在该盒中心画一个 7px 环（20px 头像的 35%）：`border: 1.5px solid` ongoing 蓝、`border-top-color: transparent`，留下一个旋转的缺口（`avatarRingSpin` / `catalogAvatarRingSpin`，沿用 `FileCard` spinner 先例）。ongoing 蓝没有 alias token，故取 `--dsw-static-deepseek-450`（`StateDot` 先例）。像素追逐矩阵保持隐藏，屏幕阅读器标签保留。`prefers-reduced-motion` 停转并把环填成实心 ongoing 点。其他状态保留各自的 badge 点；无头像的行保留居中点。

## Alternatives considered

**保留整圈外环。**否决：用户要的是角落 spinner，且整圈挤压 leading cell、状态间几何跳变。复用既有 badge 位置使每个活动状态都落在同一个 9px 盒里，只有图形变化。

**把像素追逐矩阵缩进 badge。**否决：7px 下矩阵 10 格上的 2px 单元渲染约 1.4px 并混叠成一团——正是当初外环要替换掉的不可读标记。

**由头像占据者（bot-agent）渲染 spinner。**否决，沿用上一 note：活动状态属于行 owner，而非头像占据者；CSS seam 组合行的状态与占据者的头像，二者互不导入。

## Consequences

头像标记保持清晰，ongoing 活动读作与其他状态 badge 同一衬底上的小旋转环，badge 家族在各状态间几何一致，不再挤压行。代价是 ongoing 图形更小（7px 环取代 26px 整圈），换取更安静的头像；在侧边栏实际尺寸与 DPR 2、两套主题下仍清晰可读。两个头像表面保持同一处理，目录行仍与会话行一致。

## Testing

`browser-styles.client.spec.ts`（会话行）与 `catalog-avatar-styles.client.spec.ts`（目录）读取 CSS 文本，钉住共享 9px badge 盒、带旋转透明缺口的 7px `::after` 环、不存在独立的 ongoing 拉伸规则、隐藏的矩阵，以及 reduced-motion 实心点。rows 与 conversation-ui 规格仍断言 wrapper 携带主 `data-status`。

## Related

本 note 取代[bot 头像行旋转外环，preset 菜单标记 bot 条目](2026-12-05-bot-avatar-ring-and-preset-menu-avatar.zh.md)的头像外环实现；该 note 的 preset 菜单头像决策仍然现行。