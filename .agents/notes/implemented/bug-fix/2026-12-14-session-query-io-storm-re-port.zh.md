# Agent Note：重移植被 re-fork 静默删除的 session-query 性能优化

Status: implemented

[English](2026-12-14-session-query-io-storm-re-port.md) | 中文

## 问题

0.2.3 re-fork 收尾（#478）把仓库源对齐到官方 base，静默删除了随 0.2.9-alpha.124 发布的五项 session-query 性能优化。它们只存在于裸源、从未登记进 Plus patch set，于是下一次从官方源 materialize 时就在没有它们的情况下重建。2026-12-14，plus 部署（3.6 GB 的 `session-query.sqlite` 派生索引）复现了这些优化本要防止的 IO 风暴：全语料冷读在主线程同步执行，读约 245 GB、写约 25.8 GB，把 load 推到 108、搜索响应推到 5.2 s，其它所有请求被饿死。

## 决策

**以 rewrite（非 copy）把五项丢失优化重移植进 0.3.0-rc.1 结构，并把每一项登记为 Plus patch-set 条目，使未来的 re-fork 或 base 升级无法再次静默丢弃它们。** 冻结快照 `session-fix-src-126`（为 0.2.9-alpha.126 而写）是参考而非拷贝源：rc.1 接口已迁移，直接覆盖会编译不过或语义错位。

重移植的五项：

1. **worker 冷读解码卸载** —— `session-persistence-jsonl/migration-verifier.ts` 的 `decodeCurrentInWorker` / `runDecodeWorker` / `reviveDecodeFailure`（复用校验调度器），`worker.ts` 的 `decode` / `isDecodeRequest` 分支，以及 `generation.ts` 的 `decodeJsonlBuffer` / `readAndDecodeJsonlCurrent` / `coldDecodeStage` / `assertZstdHeaderFrame`。`requireStoredLog` 把超过 8 MB 阈值的日志卸载到 worker，使大帧的同步 JSONL 解析永不阻塞宿主。搜索冷读路径是 `open` → `requireStoredLog`（解码）再 `handle.read` → `readStoredLog`（命中 memo），故卸载覆盖真实搜索路径。
2. **异步存储事件校验** —— `session-persistence/storage-contract.ts` 的 `validateStoredEventsAsync`，导出并用于 jsonl 冷读与迁移调用点；`freezeStoredEvents` 每 256 事件让出。
3. **异步搜索文档构建** —— `session-query/documents.ts` 的 `buildSessionEventSearchDocumentsAsync`；SQLite 的 `observeSession` / `observeLive` 改异步，逐事件流式计算指纹并每 512 事件让出，借用深冻结事件而非克隆整段日志，异步构建文档；`_persistObservedSession` / `_replacePersistedSession` 以 256 为批索引并在批间让出事件循环。
4. **CJK 感知 FTS 分词器** —— `session-query-sqlite/query.ts` 的 `tokenizeSearchText` / `buildFtsQuery` / `isCjkChar` / `codepointLength` / `decodeMarkedText` / `CJK_SEPARATOR`。CJK 串以 unigram 后 bigram 索引，查询孪生体发出匹配的 bigram，使中日文子串在任意长度可召回（功能级召回回归，非纯 perf）。显示解码器从 unigram 前缀读回精确字符。
5. **加性派生 schema 迁移** —— `session-query-sqlite/schema.ts` 的 `migrateDerivedSchema`（版本 8 → 10，9 → 10 步加入折叠标题列而不重解析语料），折叠标题索引（观察期 `foldSessionTitle`，`readTitleSnapshots` 从索引行服务），以及两张会话表的 title 列。

**rewrite 中处理的接口差异：** rc.1 把 `foldSurface` 与 `validateSessionLog` 迁到 `@deepseek-ai/dsh-session-store`；标题基建（`foldSessionTitle`、`SessionTitleSnapshot`、`readTitleSnapshots`）已在 `@deepseek-ai/dsh-session-title`，经 `session-query` 再导出；rc.1 的 jsonl 冷读已重构为 `requireStoredLog` / `readStoredLog` 并重做了 generation 选择，rewrite 保留而非回填旧结构。

**保留、不重加：** 优雅 `reconcileBudgetMs` 预算与陈旧游标续搜（由现存 residual patch 携带）、退化查询拒绝、无 query 的 recent-sessions 模式在 rc.1 已存活。审计判定 `_reconcileBestEffort` 与存活的 `_observeStable` ＋ `reconcileBudgetMs` 机制语义等价，故未重引旧名；`SESSION_QUERY_STALE_CURSOR` 属上游，未重加。reconcile 的 persisted-change 遍仅适配异步索引签名，未删除。

**登记才是治本。** 三个 patch-set 条目以对官方 `sourceBase` 的零 fuzz delta 携带 rewrite，各自独占其文件，使重放全部条目逐字节复现源：`session-query-worker-cold-read-offload`（persistence ＋ jsonl）、`session-query-async-document-build`（session-query 源 ＋ 测试）、`session-query-sqlite-cjk-async-title`（sqlite 源 ＋ 测试 ＋ README）。后两者吸收重叠的 graceful residual/plus 条目（退役），使无文件被双重打补丁；优雅预算与 stale-cursor 行为原样随其内携带。每个补丁对纯官方源 `git apply --check` 必过。一个新 inventory spec 把每个优化标记钉在提交源与其登记 patch 载荷两处，并以负对照证明丢标记会使守卫红。

## 备选方案

**直接拷贝冻结快照源。** 拒绝：快照面向 0.2.9-alpha.126 接口；rc.1 迁移了 `foldSurface`/`validateSessionLog`、已自带标题基建、并重构了 jsonl 冷读。直接覆盖会编译不过或语义错位——正是本次重移植记录在案的坑。

**重引 `_reconcileBestEffort` 并删除 reconcile 的 persisted-change 遍。** 拒绝：审计确认存活的优雅预算语义等价，且 lead 范围是五项真丢。重加旧名或改 reconcile 语义会触碰已正常工作的行为。

**把优化留在裸源。** 拒绝：那正是事故的根因形式。裸源熬不过 re-fork；只有登记 patch 才进 serving build。

## 影响

搜索在大语料 reconcile 时不再独占主线程。在固定 20,000 事件 live 语料上，master 基线在整个搜索期间阻塞事件循环（中位 226 ms 不间断、零交错事件循环转）；重移植交错 78 转，最长不间断块约 96 ms（残余的同步 node:sqlite 查询阶段），并因借用冻结事件而非克隆日志把搜索延迟降低约 1.5×。worker 卸载把大持久化日志解码完全移出宿主线程。schema 升版在晋升时对 pre-v9 派生索引一次性 reset（预期重索引）；v9 → v10 加性迁移。CJK 子串召回恢复。patch-set 登记加 inventory 守卫使未来的静默丢弃使 spec 红而非发布回归。

## 测试

focused 套件通过：sqlite（72）、query（13）、jsonl/generation/migration-verifier/storage-contract/session-query/search-helpers（353+）、新 inventory 守卫（10）。负对照：禁用观察/文档让出使事件循环响应性 spec 红；丢弃 `migrateDerivedSchema` patch 标记使 inventory 守卫红。性能对照与测量卡：`/root/.dsh/evidence/session-query-report/perf-summary.md`。`reconcileBudgetMs` 的 profile 启用接线归发布协调所有，不属本改动。优雅预算机制见 [graceful-reconcile Agent Note](../architecture/2026-12-05-session-query-graceful-reconcile.zh.md)。