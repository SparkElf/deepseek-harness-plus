# Agent Note：880 帧左对齐，技能佩戴语义文件图标

Status: implemented

[English](2026-12-04-ui-width-and-semantic-skill-icons.md) | 中文

## 问题

alpha.128 的 parity 实测了市场视图，但管理视图与页面落位仍落后于参考。智能体「我的」网格仍绘带边框卡片（16px padding、1px hairline、14px 圆角、layer-1 底）配 48px 头像，且帧被收缩包裹：seat 是 flex 纵列，`margin: 0 auto` 关闭交叉轴 stretch，单 bot 列表塌到约 329px，在 1439px 视口、280px 侧栏下居中于 x≈695。技能中心与两个智能体视图把 880px 列在剩余空间里居中（x≈420），而非贴着侧栏正常边距开篇。技能行佩戴种子 creature 头像、分类 pill 带 hue tile 图标，而用户参考要求纯文字加计数的 pill 与 DSH 文件图标族（蓝色 MD 文档标记）的语义图标，不要 creature。

## 决策

所有实测帧以对称边距居中（左对齐的第一版已被取代 —— 见[880 帧居中对称与显式技能图标映射](2026-12-04-centered-frame-and-explicit-skill-icon-map.zh.md)）。`BotPanel.module.css` `.frame` 取 `margin: 0 auto; width: min(880px, calc(100% - 64px)); max-width: 880px` —— 显式宽度是因为 flex 纵列 seat 里 auto 交叉边距会收缩包裹 —— 技能页绘 `padding: 0 32px 48px` 且 `.pageContent { margin: 0 auto }`；窄屏去掉侧边距。我的网格变为市场的 flat 行：8px padding、无边框、12px 圆角、透明 hover 填充、12px gap、40px 头像、15px/600 名称配单行 13px 简介、16px 列距。

`SkillFileIcon.tsx` 逐技能解析一个语义 kind：名称 token（pdf、excel/xlsx/csv/表格、chart/dashboard/看板、ppt/slide/deck/pitch/morph、git、cloud）优先，其次分类（data→excel、coding→code、devops→cloud、search→search、security→shield、design→design、browser→html、git→git），再回落到 Markdown 文档。文档 kind 委托 primitives `FileTypeIcon` —— 文件树共用的圆角主体、白折角、白类型标 artwork。功能 kind 后来变为暗中性 tile 上的渐变 logo 本体，各佩语义 hue —— 见[880 帧居中对称与显式技能图标映射](2026-12-04-centered-frame-and-explicit-skill-icon-map.zh.md)。pill 与详情分类标签去掉 tile；GitHub 添加卡佩戴 git 文件 artwork。`HueTile.tsx`、`SkillAvatar.tsx`、`skillAvatar.ts` 从 ui-skill-center 退役；creature 目录留在 bot-agent，因为智能体保留种子标记。

## 曾考虑的替代

**保留居中 880 列。** 被参考落位否决：列在侧栏后以正常边距开篇；居中在宽窗下读作右偏的窄页。

**给 primitives `FileType` 联合扩 chart/cloud/search/shield/pen kind。** 否决：共享 base 包有自己的覆盖率门禁与消费方；功能 glyph tile 归 feature 包，文档 kind 已覆盖文件语义。

**为功能 glyph import primitives outline 图标组件。** 否决：图标导出名在 shell 之间漂移（`glyphs.tsx` 先例）；tile 上自写描边路径在每个挂载本插件的 shell 上都能渲染。

## 后果

以 1439×711、DPR 2 的真浏览器截图对运行中的 plus-128 验证（supervisor 重启后）：我的帧量得 880px 居中、flat 行、40px 头像；技能与连接器列量得 880px 居中；pill 纯文字加计数；技能行显示文件 artwork 或渐变 logo tile。本 note 取代[市场头像与连接器 parity](2026-12-04-market-avatar-and-connector-parity.zh.md)的技能头像与 pill tile 实现、[技能中心市场 UI](2026-12-04-skill-center-market-ui.zh.md)的 `HueTile` 实现；那些 note 保留 bot creature 配方、实测行契约与连接器行/详情拆分。