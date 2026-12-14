# Agent Note: 找回其余会话搜索可靠性优化与 Plus 配置并固化进补丁集

Status: implemented

[English](2026-12-14-restore-session-search-plus-patches.md) | 中文

## Problem

先前的 RC1 重移植版本虽已恢复异步事件校验、`requireStoredLog` Worker 冷读卸载、异步文档提取、CJK 分词以及 `v9 -> v10` 标题加性迁移，但对照 git 历史核查 `origin/master` 后发现仍有多项历史优化与 Plus 配置未恢复或尚未打通：

- `packages/bundle/plus/README.zh.md`（及 `README.md`）与 `docs/config-catalog.zh.md`（及 `config-catalog.md`）尚未同步记录 `cordis.patch.yml` 中的 `reconcileBudgetMs: 25000` 默认值及恢复后的 `maxIndexSessionBytes` 配置。
- `SqliteSessionQueryEngine` 仍缺少 `_reconcileBestEffort`（运行中 `AbortController` 预算中断与降级 `warning` 返回）、可选 `maxIndexSessionBytes`、SQLite 侧 `instr`/`substr` 有界 `snippet_text` 截窗（避免把超长 `highlight()` 字符串整段物化进 V8 堆）、释放 `entry.loaded` 的单事务按会话原子提交（消除 `_reconcile` 尾部重复写入）、覆盖 `SessionPersistenceCorruptionError` 的 `isUnreadableSessionLog` 跳过告警、忽略实时写回抖动的 `samePersistenceSnapshots(..., liveNow)` 以及 `readTitleSnapshots` 中区分无标题行的 `'null'` 标记。
- `tool-session-query` 缺少 `MAX_STALE_CURSOR_RETRIES`（`2`）、`limit: Math.min(maxResults, 100)` 与 `warning` 透传渲染。
- `JsonlSessionPersistence.readStoredLog` 仍同步解码超过 8 MiB 的冷日志，而未与 `requireStoredLog` 共用 Worker 卸载路径；`migration-verifier.ts` 存在重复的 Worker 启动样板代码。

## Decision

在现有 `dshPlus.patchSet` 结构之上补齐上述全部缺失优化并扩展防回归清单，确保未来执行 `dsh base` 升级时不发生任何漂移：

1. **校验逻辑去重与统一的 >8 MiB Worker 卸载（`session-persistence`、`session-persistence-jsonl`）**：
   - 在 `storage-contract.ts` 抽取共享校验证明，在 `migration-verifier.ts` 抽取 `runWorkerTask`，并将 `WORKER_DECODE_THRESHOLD_BYTES`（`8 MiB`）Worker 卸载下沉至 `readStoredLog()`，`requireStoredLog()` 对现行代际统一委托给前者。
   - 跳过 256 整数倍结尾的冗余 `setImmediate` 让出，并在 `built-migration-worker.e2e.ts` 补齐 `kind: 'decode'` 产物回归。

2. **SQLite 有界对账、内存保护与告警面（`session-query`、`session-query-sqlite`）**：
   - 在 `SessionSearchPage<T>` 新增可选 `warning?: string`。
   - 恢复 `_reconcileBestEffort` 与受 `MAX_RECONCILE_BUDGET_MS` 约束的定时器中断、单事务原子提交 `_commitPersistedSession`（256 条文档分批让出与回滚）、`isUnreadableSessionLog` 跳过告警、`maxIndexSessionBytes`、感知 live 会话的 `samePersistenceSnapshots(..., liveNow)`、相关度优先再按时间倒序排序（`match_count DESC, time DESC, document_length ASC`）、SQLite 侧 `instr`/`substr` 摘录截窗 `snippet_text`，以及 `readTitleSnapshots` 的 `'null'` 无标题标记。
   - 在基础引擎层保留 `reconcileBudgetMs` 默认为 `undefined`（避免影响非 Plus 调用方严格报错契约），配合 [Plus Cordis 补丁配置](../../../../packages/bundle/plus/cordis.patch.yml) 中的 `reconcileBudgetMs: 25000`，并在 [Plus 说明文档](../../../../packages/bundle/plus/README.zh.md) 与 `docs/config-catalog.zh.md` 中同步记录该配置及 `maxIndexSessionBytes`。

3. **工具分页上限、陈旧游标重试与告警呈现（`tool-session-query`）**：
   - 恢复 `collectPagesWithStaleRetry`（`MAX_STALE_CURSOR_RETRIES = 2`）、`Math.min(maxResults, 100)` 页上限与会话/事件结果中的 `warning` 呈现。

4. **补丁载荷更新与清单守卫加固（`packages/bundle/plus`）**：
   - 依据 `dshPlus.patchSet` 顺序重新生成 `session-query-worker-cold-read-offload.patch`、`session-query-async-document-build.patch`、`session-query-sqlite-cjk-async-title.patch` 与 `tool-session-query-plus.patch`，保证从 `dsh-v0.3.0-rc.1` 逐条应用后五包源代码逐字节一致。
   - 扩展 `session-query-optimization-inventory.spec.ts`，把 `_reconcileBestEffort`、`maxIndexSessionBytes`、`snippet_text`、`isUnreadableSessionLog`、`warning?: string`、`collectPagesWithStaleRetry` 以及 `cordis.patch.yml` 中的 `reconcileBudgetMs: 25000` 一并纳入守卫。

## Alternatives considered

- **在原有三份补丁旁再新增多份细粒度 `.patch` 文件**：未采用。多补丁先后改动同一份 `src/index.ts` 与 README 会放大行号冲突风险；直接刷新现有四份包补丁可在不增加 `dshPlus.patchSet` 冲突面的前提下保持结构整洁。
- **直接在 `SqliteSessionQueryEngine.Config` 默认启用 `reconcileBudgetMs: 25000`**：未采用。保留引擎默认 `undefined` 与严格报错语义，将 `25000` 留在 `cordis.patch.yml` 属于配置与引擎职责边界最清晰的做法。

## Consequences

- Plus 实例在数百 MB 历史会话下获得完整的稳定性保护、有界 SQLite 摘录堆占用、事件循环响应、陈旧游标重试与 `25000ms` 对账预算，且均受补丁集与清单测试双重守卫。
- 日后官方上游吸纳任意能力时，仍可依据各自条目下的 `retireWhen` 说明按包精准退役。

## Testing

- 五个改动包的单元测试全部通过，且所有修改的源文件（`storage-contract.ts`、`generation.ts`、`migration-verifier.ts`、`schema.ts`、`query.ts`、`index.ts`、`operations.ts`、`presentation.ts` 与 `session-query/src/documents.ts`）均达到 100% 覆盖率。
- 宿主库编译与 `built-migration-worker.e2e.ts` 验证打包后的 CommonJS `worker.cjs` 可同时服务校验与 `kind: 'decode'` 请求。
- 将 `dshPlus.patchSet.entries` 中的全部 `203` 条 `dsh-source` 补丁在 `dsh-v0.3.0-rc.1` 干净游离工作树上逐一顺序执行 `git apply` 后，与工作区对比五个改动包零差异，并通过 `session-query-optimization-inventory.spec.ts` 与 `verify:plus-governance`。

## Related

- [会话搜索有界观测记录](2026-11-30-session-search-bounded-observation.zh.md) — 流式指纹、CJK 召回、分批让出索引与跳过告警的原始设计说明。
- [会话查询 I/O 风暴重移植记录](2026-12-14-session-query-io-storm-re-port.zh.md) — 先前完成的 Worker 冷读、异步文档提取、CJK 召回与 `v9 -> v10` 迁移重移植记录。
- [会话查询优雅对账设计](../architecture/2026-12-05-session-query-graceful-reconcile.zh.md) — 可选 `reconcileBudgetMs` 优雅降级与游标延续契约。
- [RC1 基线清理重分叉升级记录](../process/2026-12-13-base-upgrade-030rc1-clean-refork.zh.md) — `dshPlus.patchSet` 基线重构流程。
