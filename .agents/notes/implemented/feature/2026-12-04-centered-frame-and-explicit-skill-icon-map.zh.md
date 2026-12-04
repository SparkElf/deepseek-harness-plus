# Agent Note：880 帧居中对称，技能→图标显式 needle 映射表

Status: implemented

[English](2026-12-04-centered-frame-and-explicit-skill-icon-map.md) | 中文

## 问题

第一版宽度修复把 880px 列左对齐（`margin: 0 32px`），但用户把 LobeHub 参考读作居中、两侧边距对称；左对齐在宽窗右侧留下大空带。第一版语义图标主要按浏览分类解析 kind，于是 `GenUI 组件规范` 与 `personalized-pages` 佩绿色表格、`知识库` 佩盾、`official-plugins` 佩搜索放大镜、`word` 佩 MD、`word-form` 佩 git 分支 —— 分类是浏览维度，不是图标语义。

## 决策

所有实测帧以对称边距居中。`BotPanel.module.css` `.frame` 取 `margin: 0 auto; width: min(880px, calc(100% - 64px)); max-width: 880px` —— 显式宽度保留，因为 flex 纵列 seat 里 auto 交叉边距会把 auto 宽帧收缩包裹 —— 技能页保持 `padding: 0 32px 48px` 且 `.pageContent { margin: 0 auto }`；窄屏去掉侧边距。上一版的收缩包裹修复、flat 行、40px 头像、纯文字 pill 保留。

`SkillFileIcon.tsx` 以显式有序 needle 表取代分类优先解析：先匹配技能名称，再匹配描述，再分类，再回落到 Markdown 文档：pdf；word-form/表单/fillable→form；excel/xlsx/csv/spreadsheet/表格/financial→excel；word/docx/公文→word（蓝 W）；office→office（四宫格）；ppt/slide/deck/pitch/morph/幻灯→ppt（橙 P）；chart/dashboard/看板→chart；git/github/branch→git；cloud/cloudflare→cloud；genui/组件/layout/personalized/pages/布局→layout；knowledge/知识库/kb/book→book；plugin/插件→plugin；memory/记忆/academic/paper/论文→markdown；search/检索/搜索/rag/retrieval→search；security/安全/权限/credential/guard/secret→shield；design/设计/美化/pen/theme→design；browser/浏览器/cdp/playwright→html；code/coding/编程/代码/refactor/debug/terminal/shell→code；devops/deploy/docker/wsl/运维/部署→cloud。顺序解决重叠（可填写 Word 表单是 form；`officecli-xlsx` 是表格）。功能 kind（chart、cloud、search、shield、design、git、office、form、book、plugin、layout、memory、component）是渐变 logo 本体 —— `userSpaceOnUse` 多段 `linearGradient` 填充、逐实例 id，CodeFileIcon 配方 —— 立于暗中性 hairline tile 上，无饱和色块、无白描边 glyph；知识库书本为用户提供的参考 SVG 原样。每个 kind 佩语义 hue：表格与盾绿、演示橙、文档与搜索蓝、pdf 红、git 橙红、记忆粉紫、书本蓝青绿、图表多色、插头黄、页面青、表单紫、云天蓝、code/GenUI 靛蓝。`word` 经 primitives `FileTypeIcon` 加入文档 kind。

## 曾考虑的替代

**保留左对齐列。** 被用户对参考的对称读法否决；居中、两侧等边距才是实测观感。

**保留分类优先的图标解析。** 否决：同一分类横跨无关语义（design 同时容纳 pitch deck 与组件规范）；显式名称/描述表才是用户逐技能枚举的契约。

## 后果

以 1439×711、DPR 2 真浏览器截图验证（supervisor 重启后）：各视图帧量得 880px 居中、两侧边距相等；逐技能标记符合用户表（academic-paper MD、记忆粉紫渐变库、excel/financial-model 绿表格、deck 族橙 P、word W、word-form 紫表单、GenUI 靛蓝组件、personalized-pages 青页、知识库参考渐变书、official-plugins 黄插头、data-dashboard 多色柱）。本 note 取代[880 帧左对齐与语义技能图标](2026-12-04-ui-width-and-semantic-skill-icons.zh.md)的对齐与解析实现；flat 行契约、图标族与连接器拆分仍归先前 note。