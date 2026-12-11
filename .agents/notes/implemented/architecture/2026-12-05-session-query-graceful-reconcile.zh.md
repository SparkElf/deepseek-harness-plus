# Agent Note: Session search reconciles gracefully under a configured budget

Status: implemented

[English](2026-12-05-session-query-graceful-reconcile.md) | 中文

## Problem

`SqliteSessionQueryEngine._observeStable` 只有在两次连续 `persistence.list()` 快照完全一致时才接受语料观察，重试一次后以 `SESSION_QUERY_PERSISTENCE_FAILED` 失败。代理持续写入的部署永远产不出两份一致快照：每个活跃会话的文件 revision 在两次列举之间都会变化，而历史格式产物的 revision 携带全库摘要，任何会话变化都会带动它。plus 部署（1289 个存储会话、多个并发代理、两个 v2 产物）因此每次内容搜索都报 "session history storage is unavailable"，而持久化层本身健康。部署的 home patch 早已声明 `reconcileBudgetMs: 25000` 期望有界、优雅的对账，但没有任何已发布版本实现该字段，loader 静默丢弃了它。

## Decision

**`reconcileBudgetMs` 是可选的正安全整数 Config 字段，让部署显式选择优雅对账。** 设置后，单次观察受墙钟预算约束：预算耗尽即不再*开始*新的冷读（已在途的读完并按会话提交），预算耗尽时跳过确认性的第二次列举，始终不稳定的观察在重试后被接受而非拒绝。被接受的观察逐会话一致——每次冷读由其 handle 钉住——revision 检查会在下次搜索重索引任何变化，因此结果可能滞后一个 revision 但永不阻塞。持久化绑定抖动仍然拒绝：那是真实的服务拓扑故障，不是语料 churn。字段未设时，严格的两轮稳定性契约不变，现有硬失败测试继续钉住它。

**同一预算放宽延续游标的 generation 检查。** `searchSessions` 与 `searchEvents` 在每页前都对账，而搜索方自身的 live 会话在分页之间追加，因此负载下语料 generation 必然移动。设置预算后，generation 已移动的游标按其 offset 在刚对账过的索引上续搜，而非以 `SESSION_QUERY_STALE_CURSOR` 拒绝；请求指纹与引擎实例仍绑定该游标，故不同请求或重启后的引擎仍以 `SESSION_QUERY_INVALID_CURSOR` 失败。在变化语料上按 offset 续搜可能使结果偏移一个 revision，正是观察契约已接受的同一滞后。未设时保持陈旧游标拒绝及其硬失败测试。

**接受会记日志，不是静默的。** 引擎对每次接受的不稳定观察告警一次并带上配置的预算，并在对账后续搜陈旧游标时告警，运维可在宿主日志看到降级。

## Alternatives considered

**把活会话拥有的会话排除出稳定性比较。** 否决：不够——历史格式的全库摘要把任何写入（含活会话追加）放大进每个老产物的 revision，比较在负载下仍失败；且它削弱冷语料一致性保证却没解决根因。

**迁移或删除两个 v2 产物以去掉全库摘要。** 否决：治的是一个部署的数据而非机制；没有老产物，任何持续写入的语料都能复现失败。

**无条件接受最后一次观察（不设配置门）。** 否决：严格契约是上游对「回答前要完全一致索引」部署的刻意保证；可选字段保留该契约，并让部署的选择在自己的 patch 层显式可见。

## Consequences

**并发写入负载下搜索保持可用。** plus 部署 home patch 的 `reconcileBudgetMs: 25000` 现在生效：首次搜索在预算内索引可达语料并回答；后续搜索跳过未变 revision 保持快速。代价是结果可能滞后于观察期间变化的会话一个 revision；下次搜索收敛。

**分页在调用方自身写入下依然可用。** 模型面 `session_search` 工具内部经 `collectPages` 翻页；在 generation 检查放宽前，调用方自身在第一次与第二次翻页之间的 live 追加使每次多页搜索两度报 `SESSION_QUERY_STALE_CURSOR` 并退化为扫描 home 树。设置预算后内部循环改为收敛到 `maxResults`。

**该字段是部署契约，不是可调默认。** 不发布默认值；想要优雅搜索的部署在自己的 patch 层声明预算，取值在加载时校验。

## Testing

`sqlite.spec.ts` 钉住两种契约：持续 mutation 在未设字段时失败、设置后成功；耗尽预算的列举推迟未索引会话并从既有索引回答；绑定抖动在设置字段后仍拒绝；schema 拒绝非正数与非整数预算。分页测试钉住游标扩展：设置预算后会话分页跨 live 追加收敛、事件分页跨目标追加收敛，不同请求的游标在预算下仍以 `SESSION_QUERY_INVALID_CURSOR` 失败，字段未设时既有严格测试仍拒绝陈旧游标。
