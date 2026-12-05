# Agent Note: Bot carries a user-facing summary blurb

Status: implemented

[English](2026-12-05-bot-summary-blurb.md) | 中文

## Problem

bot 的列表行与市场卡片把 `duties`  prose 的首行当副标题，于是超级助手读作「1. 先召回再回答…」——操作性指令而非对 bot 是什么的描述。没有一个区别于人设 `identity` 与路由 `retrievalSummary` 的简短用户面向简介。

## Decision

**bot 携带 `summary` 字段：一句话用户面向简介。** 老行默认空，详情表单可编辑（头像与人设区之间的「简介」textarea），更新省略时保留（与 `selfProfile` 同）。内置超级助手种子为「最懂用户的私人助理：记忆优先、个性化回复、持续学习」；`ensureBuiltin` 为空的内置简介下种而不触碰已配置人设，因为空的新字段是未设而非用户选择。

**简介主导显示与检索。** 我的 bot 卡片副标题读 `summary || retrievalSummary || fallback`（不再 duties 优先），客户端搜索键纳入它，`subagent/preset-proposal` 路由以 `summary || retrievalSummary` 作匹配文本，故简介优先而遗留检索摘要仍作回落。

## Alternatives considered

**把 `retrievalSummary` 复用为显示简介。** 否决：它是路由匹配文本，现有 bot 在其中放路由导向 prose；独立显示字段让两个关注点分离，并让未设简介的 bot 回落到检索摘要。

**用 `identity` 作副标题。** 否决：identity 是第二人称人设 prompt（「你是…」），不是第三人称描述；简介为浏览列表的人而写。

## Consequences

**列表读作描述而非指令。** 超级助手卡片显示其简介；自定义 bot 显示其简介或回落检索摘要。代价是多一个存储字段与一个表单输入，均默认化使老行可读。

## Testing

`routes.spec.ts` 钉住内置简介种子与更新省略 `summary` 时保留存储值；bot-agent 客户端规格在夹具中携带该字段。