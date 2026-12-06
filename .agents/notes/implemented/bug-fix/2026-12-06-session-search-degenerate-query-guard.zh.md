# Agent Note: Session search rejects degenerate queries before retrieval

Status: implemented

[English](2026-12-06-session-search-degenerate-query-guard.md) | 中文

## Problem

超级助手曾用 `query: "的"` 调用 `session_search`——一个单字停用词。工具把它规范化为非空文本后传给 SQLite 全文引擎，停用词 token 几乎匹配整个语料，返回退化、无排序的散列而非有用召回。模型随即浪费搜索预算并退化为扫描 home 树。工具边界没有任何机制区分承载检索意义的关键词与琐碎虚词。

## Decision

**`normalizeQuery` 在任一搜索运行前，拒绝不承载任何检索意义词的查询。** 去首尾空白、合并空白后，按空白与标点（`\p{P}`/`\p{S}`）分词。一个词只要不是常见中英文停用词即有意义；停用词集包含单字虚词（`的`、`a`、`了`、`是`）。若没有任何有意义的词——只有停用词（`的`、`a`、`the of and`、`什么 怎么`）、标点（`。。。`）或空白——工具以 `SESSION_QUERY_INVALID_QUERY` 抛出可操作的中文指引：提供有意义的关键词，先用 `memory_search` 做场景召回，再用具体关键词或时间窗检索。拒绝发生在工具消费层、服务调用之前，因此退化查询绝不进入引擎。防呆仅在提供查询时生效；省略查询则改为列出最近会话（见[可选查询笔记](../feature/2026-12-06-session-search-optional-query-recent-sessions.zh.md)）。

**非停用词单字是有效关键词。** `钱`、`C`、`q` 承载检索意义，通过；只有单字*停用词*被拒。防呆去除的是琐碎虚词，而非短关键词。

**按空白与标点分词保持未分词中文短语完整。** `我们最近做了什么` 是一个八码点词，而非一堆单字，因此正常中文查询被接受。

**工具描述与 prompt 段提前引导模型。** `session_search` 的描述、两个 `query` 参数描述以及共享 prompt 段都告诉模型先用 `memory_search` 召回、用具体关键词或时间窗，并声明单字停用词、纯标点与空白查询会被拒绝。

## Alternatives considered

**拒绝所有单字 token（两码点下限）。** 否决：那会拒绝合法单字关键词（`钱`、`C`、`q`）。报障类别是停用词与琐碎查询，故只去除停用词，非停用词单字保持有效。

**把中文按字切分再丢弃单字。** 否决：那会把每个未分词中文短语撕成单字 token 并拒绝正常查询。空白/标点分词保留短语作为检索单元。

**在 SQLite 引擎而非工具中校验。** 否决：引擎是通用全文服务，其严格契约为其他消费方依赖；面向模型的退化查询防呆属于拥有模型契约的工具消费层，在那里拒绝可让查询完全不进入检索。

## Consequences

**退化查询快速失败并给出指引，而非消耗一次搜索。** 模型收到可操作的中文错误，prompt/描述引导它转向 `memory_search` 加具体关键词。非停用词单字关键词与多字短语始终通过，防呆只收窄琐碎虚词查询。

**既有占位测试不变。** 用 `query: 'q'` 作通用占位的测试保留原样，因为非停用词单字仍是有效查询。

## Testing

`tool-session-query.spec.ts` 钉住防呆：`的`、`a`、`。。。`、`the of and`、`什么 怎么` 以 `SESSION_QUERY_INVALID_QUERY` 被拒；拒绝文本携带中文指引与 `memory_search`；退化查询不触达任一引擎搜索；`needle`、`我们最近做了什么`、`session search`、`2026`、`q`、`钱`、`C` 通过规范化并触达引擎。注册测试仍在 prompt 段中找到 `prior sessions`。
