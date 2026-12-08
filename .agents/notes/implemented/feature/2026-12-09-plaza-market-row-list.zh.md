# Agent Note: Plaza public-market row list

Status: implemented

[English](2026-12-09-plaza-market-row-list.md) | 中文

## Problem

技能广场 tab 的公开市场板块把条目渲染成多列网格里的带边框卡片（`marketCard`），而同页的「系统内置」「个人」板块渲染的是扁平行：语义文件图标、名称加行内小标、一行描述、行右操作位。用户否定了 card grid，要求市场板块复用内置板块的行形状、分类 chips 行与行内来源 badge，安装按钮占据模型调用开关的位置。无法应答的源（needs-auth、error、rate-limited）必须以同风格行保持明示。

## Decision

`MarketSection.tsx` 用与已安装技能行相同的组件和样式 token 渲染聚合列表：`css.row`/`rowMain`/`rowBody`/`rowTitleRow`/`rowTitle`/`rowSummary`/`rowEnd`、40px 的 `SkillFileIcon`、`Burger` 抽屉包装里的共享 `Pill` 原子。分类 chips 行（全部 + 各分类计数）对市场条目复用 `classifySkill`/`categoryCounts`，在客户端过滤列表。`CategoryPill` 从 `SkillCenterPage.tsx` 抽出为 `CategoryPill.tsx`，由内置、个人、市场三个列表共享。

- 来源 badge 保持行内小标贴在名称旁（`marketBadge` 带可发布/只读能力 span）；行面只有图标、名称、badge、一行描述。
- 安装按钮位于 `rowEnd`，即已安装行上调用开关的位置；行身与按钮打开同一个确认弹窗。先确认后请求的门、风险提示、同名覆盖提示不变。
- 每个受阻源在 `data-market-source-rows` 里渲染一条同形状明示状态行（`rowMainStatic` composes `rowMain` 但去掉手型光标）；宿主 message 放在行的 `title`。紧凑的来源 chip 条保留作状态总览。
- 删除 card-grid 类（`marketCard`、`marketCardTop`、`marketName`、`marketOrigin`、`marketDesc`、`marketMeta`、`marketEnd`）；安装量/tags/origin 元数据不再出现在行面，origin/url/risk 保留在确认弹窗。

## Alternatives considered

- **保留 card grid。** 败因：用户明确否定；同页两套视觉语言读起来像两个产品。
- **另造市场样式体系。** 败因：指令是复用内置板块的组件与 token；平行体系会偏离样式规格测试钉住的行度量。
- **行身背后挂市场详情内页。** 败因：市场条目安装前没有本地包可预览；确认弹窗已承载来源、出处、url 与风险，行身直接打开它。
- **只留状态行、删来源 chip 条。** 败因：chip 条承载 ok/stale 源的计数，状态行不承载；两个面回答不同问题（总览 vs 受阻原因明示）。

## Consequences

广场 tab 三个板块读起来是同一种列表语言。市场行失去卡片承载的安装量/tags/origin 面；确认弹窗仍是检查来源可信度的地方。分类过滤在聚合列表上客户端执行，零条目分类的 pill 隐藏方式与内置板块一致。

## Testing

`tests/SkillCenterPage.market-section.client.spec.tsx` 断言行形状（li、图标、badge、一行描述、行右安装、无安装量面）、分类 pill 过滤、带 message 悬浮提示的 needs-auth 明示状态行，以及不变的先确认后请求/取消流程。包级套件与样式布局规格在复用 token 上通过。

## Related

- [Skill plaza public-market aggregation](2026-12-08-skill-plaza-public-market-aggregation.zh.md) 拥有本板块渲染的源与安装门。
- [Skill center market UI](2026-12-04-skill-center-market-ui.zh.md) 拥有市场行现在共享的本地行视觉设计。