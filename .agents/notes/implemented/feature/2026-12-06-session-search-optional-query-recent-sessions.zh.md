# Agent Note: session_search lists recent sessions when the query is omitted

Status: implemented

[English](2026-12-06-session-search-optional-query-recent-sessions.md) | 中文

## Problem

`session_search` 原先要求全文查询。要回答「我们最近做了什么」，超级助手不得不凑一个关键词，而弱关键词（`的`）产生退化匹配。最近性是按创建时间的问题，不是全文问题；强行凑关键词使常见的近期工作回顾变得别扭，并把模型推向琐碎查询。

## Decision

**`session_search` 的 `query` 改为可选。省略时按创建时间列出最近的已授权会话，而非搜索。** 无查询模式调用 `ctx.sessionQuery.filterSessions`（从新到旧的记录，无全文排序），带一个默认近七天、可由 `created_at_from`/`created_at_to` 逐端覆盖的创建时间窗、调用方 `cwd` 过滤器，以及与搜索模式相同的已授权父级过滤器。它排除调用方会话，只保留工作区已授权记录，最多返回 `limit`（默认 20，绝不超过部署 `maxSearchResults`）。结果列出每个会话的 id、标题、创建时间、父级与可用性——没有最佳匹配摘录，因为没有查询。

**新增面向模型的 `limit` 参数只约束无查询模式。** 默认 20，必须为正安全整数（否则 `SESSION_QUERY_INVALID_LIMIT`），并受部署结果上限约束。提供查询时 `limit` 被忽略，全文路径保持其既有无游标 `maxSearchResults` 上限。这是工具暴露的唯一模型可控大小；游标、偏移与分页大小仍不存在。

**退化查询防呆仅在提供查询时生效。** 省略查询绝不触发它；提供琐碎查询仍快速失败（见[退化查询防呆笔记](../bug-fix/2026-12-06-session-search-degenerate-query-guard.zh.md)）。

## Alternatives considered

**保持查询必填、另加一个最近会话工具。** 否决：那会把一个模型意图（「回顾近期工作」）拆到两个工具并增加 schema 面；在既有工具上让查询可选保持契约统一，描述告诉模型何时省略。

**用空查询复用全文引擎。** 否决：空查询正是防呆拒绝的退化情形，且无词时全文排序无意义。`filterSessions` 是为此而生的提供方无关元数据路径。

**仅当两端都省略时才默认时间窗。** 否决，改为逐端默认（from → now − 7d，to → now），使只给一端的调用方仍得到合理时间窗而非开放式扫描。

## Consequences

**近期工作回顾无需关键词。** 模型省略查询即得近七天最新会话，可按时间范围与 `limit` 调整。描述与 prompt 段声明纯时间范围即可。代价是无查询模式上有一个模型可控大小参数（`limit`），受部署上限约束；查询模式的无游标契约不变。

## Testing

`tool-session-query.spec.ts` 钉住无查询模式：无查询时在默认七天窗内从新到旧列出最近会话，排除更旧、跨工作区会话与调用方，并渲染 `Recent sessions` 调用卡；`limit` 截断结果并报告上限；显式 `created_at_from`/`created_at_to` 范围被尊重；`limit: 0` 报 `SESSION_QUERY_INVALID_LIMIT`；省略查询不触发查询防呆；提供查询时 `limit` 被忽略。注册测试现期望存在 `limit` 属性、无 `cursor`/`cwd`。
