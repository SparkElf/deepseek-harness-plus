# Agent Note: Bot carries a user-facing summary blurb

Status: implemented

[English](2026-12-05-bot-summary-blurb.md) | 中文

## Problem

bot 的列表行与市场卡片把 `duties`  prose 的首行当副标题，于是超级助手读作「1. 先召回再回答…」——操作性指令而非对 bot 是什么的描述。没有一个区别于人设 `identity` 与路由 `retrievalSummary` 的简短用户面向简介。

## Decision

**bot 携带 `summary` 字段：一句话用户面向简介。** 老行默认空，详情表单可编辑（头像与人设区之间的「简介」textarea），更新省略时保留（与 `selfProfile` 同）。内置超级助手种子为「最懂用户的私人助理：记忆优先、个性化回复、持续学习」；`ensureBuiltin` 为未设置的内置简介下种而不触碰已配置人设，因为空的新字段是未设而非用户选择——仍逐字读作退役种子值的简介同样视同未设，由[退役简介修复](../bug-fix/2026-12-11-bot-super-retired-summary.zh.md)补上：跳版本部署曾把折叠进来的原始简介永久保留。

**简介是显示与检索的单源。** 我的 bot 卡片副标题读 `summary || fallback`（不再 duties 优先），客户端搜索键纳入它，`subagent/preset-proposal` 路由匹配 `summary`。退役的 `retrievalSummary` 从 wire/draft/表单/路由删除；存储 schema 仅在旧行容错它，读时折叠进空 `summary` 再剥离，故实体只带一个简介字段。模板定义保留自己的 `retrievalSummary` 供市场搜索；模板副本把其 `summary` 映射进 bot。

## Alternatives considered

**保留 `retrievalSummary` 作路由回落。** 简介存在后即否决：两个简介字段正是清理要去除的重复。读时折叠把旧行迁入单源 `summary`，而非保留第二源。

**用 `identity` 作副标题。** 否决：identity 是第二人称人设 prompt（「你是…」），不是第三人称描述；简介为浏览列表的人而写。

## Consequences

**列表读作描述而非指令。** 超级助手卡片显示其简介；自定义 bot 显示其简介或回落检索摘要。代价是多一个存储字段与一个表单输入，均默认化使老行可读。

## Testing

`routes.spec.ts` 钉住内置简介种子与更新省略 `summary` 时保留存储值；bot-agent 客户端规格在夹具中携带该字段。

## 相关

- [内置退役简介下种](../bug-fix/2026-12-11-bot-super-retired-summary.zh.md)——纠正「仅空值」下种条件，覆盖跳过中间版本的部署。
