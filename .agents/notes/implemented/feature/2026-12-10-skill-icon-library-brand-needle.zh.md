# Agent Note：技能图标库与品牌针优先

Status: implemented

[English](2026-12-10-skill-icon-library-brand-needle.md) | 中文

## 问题

逐技能图标链（[逐技能图标与渐变优先](2026-12-10-per-skill-icon-gradient-priority.zh.md)）让每个技能戴自己的 `icon.svg`，但这些标记是各包临时绘制的，没有单一来源、出处或许可记录，且多数项目/用户技能根本没有图标。另外，共享 `semanticFileKind` 解析器在任何品牌针之前先读连接器技能的路由描述：钉钉、飞书、企微的描述提到文档、表格或幻灯，于是这些技能被判为 excel/ppt/word 文件标，而不是戴其品牌 logo。用户于 2026-12-10 裁定建设自有图标库——官方文件图标、品牌相关技能全部复用的品牌 logo、以及自绘填充彩色圆润渐变——覆盖全部技能清单不暂缓。

## 决定

图标库落在 `packages/plus/ui-skill-center/icon-library/`（技能中心包自有，经 `icon-library/**` `files` 条目随包发行），不放已归档 plugins 仓或外挂第三方仓。`manifest.json` 记录每资产的 `source`、`url`、`license`、`brand`、`skills` 映射、`sha256`、`bytes`，外加商标 nominative-use 政策。品牌 logo 来自第一方连接器 SVG（dingtalk/feishu/wecom/tencent-meeting/tencent-docs/notion/linear）、simple-icons CC0（github/wechat）、经 GitHub contents API 薅取的 LobeHub lobe-icons MIT 品牌色变体（deepseek/obsidian）、共享渐变 artwork（docker/python）、以及从官方单色 PNG 矢量化的 ego lite 标记。单色标记（GitHub、WeChat、ego lite）重着色为主题中性或官方品牌色以双主题可见，每次改编均记录。自绘渐变图标由 `subjects.mjs` 主题模板与 hue 族生成；master 已有图标原样复用。

`src/client/skill-brand.ts` 自有品牌针表，在共享解析器描述针之前从技能名解析品牌，于名称针修好连接器误判。`SkillFileIcon` 解析序：served artwork → 品牌针 logo → git 工作流 override → 共享语义标记。品牌 logo 从 `src/client/assets/brands/` 渲染（tsdown 包资产路由，`./assets/*` export，`lib/assets` 入 `files`）；共享 base 表与 bot 范围选择器不动。`build-icons.mjs --sync` 把 per-skill `icon.svg` 放到每个指令文件旁：包技能（连接器、officecli data-dashboard、data-insight 分析、frontend-dev 三技能）经其 `files` 白名单发行；monorepo `.agents/skills` 副本经 `sync-harness-skills.sh` 到工作区；dataops 仓与用户级技能本地落地，由其各自仓拥有那些提交。git 工作流技能保留已批 git 渐变而非 GitHub logo。

## 后果

每个列出的技能都解析到品牌或渐变标记；连接器误判无需 republish 官方连接器包即修好，因为品牌针在挂载时即绘 logo。manifest 哈希门禁资产漂移，focused 测试核验出处、技能映射、files 白名单与客户端资产同步。连接器官方包 republish（patchSet + mirror）延后到下一 base/republish 批；连接器技能级图标 meantime 已提交源码。data-insight 柱状图变体经用户 2026-12-10 批准落地：bars 主题（4 根圆角柱、高度与色相递进、无趋势线/圆点）取代旧 reuse 方向，技能 icon 由库放置，随 data-insight 0.1.6 与 ui-skill-center alpha.151 发行。

## 曾考虑的替代

改共享 base 针表被否：bot 范围选择器与其他 base 消费者读它，故品牌针归技能中心独有。给 DSH git 工作流 PR/release 技能戴 GitHub logo 被否：那会推翻 2026-12-10 git 渐变裁定；GitHub 品牌资产经针表保留给 github 命名技能。本批 republish 官方连接器包被否，属超出图标批的 mirror/patchSet 重改；品牌针已不依赖它修好误判。