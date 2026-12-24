# Agent Note：会话搜索先排序、仅对选中页行计算高亮

Status: implemented

[English](2026-12-20-session-search-rank-highlight-decouple.md) | 中文

## 问题

`SqliteSessionQueryEngine` 在应用元数据过滤、逐会话排序、排序输出、`LIMIT` 与 `OFFSET` 之前，就对每条 FTS5 命中调用 `highlight()` 并提取 `match_count` 与 `snippet_text`。在复制的 4.7 GB 派生索引（1,596,827 条持久化文档）上，`error` 这类常见查询命中 169,686 条文档，单次搜索耗时 40–64 秒；`the` 命中 329,997 条文档、耗时 63.6 秒；`session` 命中 162,521 条文档、耗时 49.4 秒。大部分工作花在标记与截取永远不会进入返回页的文档上。

## 决策

把搜索拆成廉价的排序查询与只针对选中页行的高亮查询：

- **用元数据加 BM25 排序。** 候选查询只选择元数据与 `bm25(persisted_docs)` / `bm25(live_docs)` 作为 `rank_score`，不调用 `highlight()`。逐会话 `ROW_NUMBER()` 与最终排序使用 `rank_score ASC`（FTS5 分数越低越相关），随后保持 `time DESC`、`document_length ASC`、`session_id ASC`（跨会话）与 `seq DESC` 的平局规则；`LIMIT ? OFFSET ?` 仍多取 `limit + 1` 行作前瞻。
- **只对选中的页行 rowid 计算高亮。** 每张来源表执行第二条语句，以 `MATCH` 与 `rowid IN (SELECT value FROM json_each(?))` 只对选中 rowid 调用 `highlight()`，再按原公式计算 `match_count` 与有界 `snippet_text` 窗口。因此 `SearchRow.match_count` 仍是该页行的高亮 span 数，且不暴露在公开搜索命中上。
- **保持原有行为面。** 会话过滤、事件过滤、跨会话分组、游标分页、实时与持久化并集、持久化可见性以及 `NOT EXISTS temp.live_sessions` 去重都不变。两个阶段使用同一个 `buildFtsQuery` 表达式。
- **登记改动。** sqlite 包只有一个已登记的独占补丁 `session-query-sqlite-cjk-async-title.patch`，它承载整包 official→master 差异。补丁已基于纯官方 `sourceBase` `dsh-v0.3.0-rc.2` 重新生成，`retireWhen` 加入 BM25 排序与延迟高亮，会话查询优化清单在源码与补丁两端钉住 `bm25(persisted_docs)` 与 `_highlightRankedRows`。

**用户可见的排序变化。** 相关性从原始高亮 span 计数改为 FTS5 BM25。BM25 对词频饱和并按文档长度归一化，因此短而单次命中的文档可能排在命中多次但被长文本稀释的文档之前。由于 `live_docs` 与 `persisted_docs` 是两张独立 FTS5 表，两侧的 `bm25()` 值分别使用各自表的统计信息。在复制的索引上，`error` 的旧、新前 20 个会话命中重合 7/20；既有的“先相关性、后时间”测试仍通过，并新增测试钉住 BM25 排序。

## 备选方案

**保留原始 `match_count` 排序，只去掉投影里的完整标记文本。** 拒绝：计算 `match_count` 本身就要对所有命中调用 `highlight()`，主要成本仍在，常见搜索仍会阻塞宿主线程数十秒。

**用 `replace()` 在存储的 `text` 列里统计查询词出现次数。** 拒绝：在复制的索引上，子串计数查 `error` 耗时 6.25 秒、与旧排序前 20 重合 15/20，但它会把 `errors`、`terror` 等更长 token 内部的 `error` 也算进去，漏掉 `unicode61` 的大小写/变音符号折叠与短语语义，还会因分词列同时保存 unigram 与 bigram 两段而高估单字 CJK 查询。BM25 直接使用已维护的 FTS 索引，且在这里快 7 倍。

**在现有 sqlite 补丁旁另登记一份新补丁。** 拒绝：`packages/session-query/session-query-sqlite/` 下每个文件已有唯一归属补丁；第二份补丁改同一份 `src/index.ts`、README 与测试 hunk，会重新引入 2026-12-14 单所有权补丁重生所消除的 hunk 顺序脆弱性。

## 影响

搜索不再标记选中页之外的文档。在复制的索引快照上，`error` 从 40.4 秒降到 0.87 秒（排序 0.86 秒 + 页高亮 6.5 毫秒），`the` 从 63.6 秒降到 1.81 秒，`session` 从 49.4 秒降到 1.04 秒，稀有词 `xqzwv` 仍为亚毫秒成本；头部会话内的事件搜索同样下降（例如 `the` 从 2.43 秒降到 0.69 秒）。排序按上述 BM25 语义变化，并存在实时/持久化两张 FTS 表统计口径不同的差异；返回行的摘录、`match_count`、过滤与分页保持不变。

## 测试

`packages/session-query/session-query-sqlite/tests` 通过（99 个测试，含新增的 BM25 排序测试与 spy 回归测试：证明高亮语句只收到 `limit + 1` 个选中的 rowid，而排序语句不含 `highlight()`）。bundle 清单与补丁 spec 通过（25 个测试）；重生的补丁对纯官方 `dsh-v0.3.0-rc.2` 的 `git apply --check` 通过，并逐字节复现工作树中的包；包级 `tsrs` typecheck 通过。基准在 `/root/.dsh/storages/session-query.sqlite` 的 4.7 GB 只读副本快照上执行。