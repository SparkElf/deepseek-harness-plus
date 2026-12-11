# Agent Note: 内置超级助手简介对退役种子值下种，而非仅空值

Status: implemented

[English](2026-12-11-bot-super-retired-summary.md) | 中文

## 问题

团队工作区（3000 内嵌 DSH）的内置超级助手卡片显示退役简介「通用主助手」，而个人表面（3080）显示当前简介，两表面包版本完全一致（bot-agent 0.2.9-alpha.152）。团队存量记录的人设已是当前记忆优先人设，但 `summary='通用主助手'`：该记录 2026-12-04 以原始 `retrievalSummary` 下种，部署直接跳到 alpha.144+，未启动过中间版本。存储 transform 把退役 `retrievalSummary` 折叠进空 `summary`，而 #485 把旧种子升级的简介条件从「等于退役简介」改成「等于空」，于是两条更新路径都跳过了这个非空退役值：`upgradeLegacyBuiltin` 因人设已新而跳过，空简介下种因折叠值非空而跳过。简介永久卡死。

## 决策

`builtin.ts` 的 `isUnsetBuiltinSummary(summary)` 把内置简介归类为未设置：为空，或逐字等于两个退役种子值之一（「通用主助手」，其后的「最懂用户的私人助理」）。`ensureBuiltin` 与 `upgradeLegacyBuiltin` 对未设置简介下种 `BUILTIN_SUMMARY`；其余任何文本都是用户选择，逐字保留。该检查仅经 `ensureBuiltin` 作用于内置 `bot-super` 记录；resident bot 与自定义 bot 不受影响。替换不设到期日：逐字等于退役种子值与未下种无法区分，若挂在人设升级的到期日上，2026-12-31 之后升级的跳版本部署仍会卡死。

## 曾考虑的替代方案

- **对受影响部署做一次性存储手改。** 否决：脱离源码链的运行态数据变更只修一个容器，其余跳版本部署（盒子、从旧卷恢复的新实例）依旧卡死；缺口在 boot 迁移，修复应落在那里。
- **把短于当前简介的 summary 一律归一化，或模糊匹配退役文本。** 否决：会覆盖用户配置的简介；与两个退役常量精确相等是唯一不会触碰用户选择的边界。
- **把替换挂在 `LEGACY_UPGRADE_SUNSET_MS` 上。** 否决：到期日服务于未改动原始种子的人设重写；退役简介归一化必须对到期日之后升级的部署继续生效。

## 后果

跳版本部署的内置卡片在修复版首次 boot 即显示当前简介；已配置简介逐字保留。用户若刻意把退役值逐字填作自定义简介，下次 boot 会失去它——获批语义把该精确文本视同未设置。既有 boot 测试曾断言卡死行为（`summary` 保持「通用主助手」），现断言下种；路由排除测试改用覆盖当前简介的任务文本。

## 测试

Focused `self-profile.spec.ts`：旧种子 boot 测试改期望 `BUILTIN_SUMMARY`；新增真实组合 describe 以各类简介预置当前人设记录并启动 harness——原始退役值下种、中间退役值下种、自定义简介逐字保留、当前简介与记录保持原样、空值填种；单元用例覆盖 `isUnsetBuiltinSummary` 与 `upgradeLegacyBuiltin` 的退役值路径。`routing.spec.ts` 排除用例改用覆盖当前简介的任务文本。

## 相关

- [Bot 简介字段](../feature/2026-12-05-bot-summary-blurb.zh.md)——#485 引入折叠迁移与本修复纠正的「仅空值」条件。