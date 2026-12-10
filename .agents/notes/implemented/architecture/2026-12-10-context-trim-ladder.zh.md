# Agent Note: 上下文移出梯——正常压缩之后的升级式丢弃

Status: implemented

[English](2026-12-10-context-trim-ladder.md) | 中文

## 问题

历史装得下当前模型的会话，在路由缩小时会死锁：绝对 `retainTokens` 地板不低于更小窗口的阈值时 `resolveCompactSpec` 直接抛出；保留尾段加摘要仍超窗口时重试预算耗尽。切换以 `MODEL_SWITCH_COMPACTION_FAILED` 失败，溢出恢复耗尽重试，会话卡死。社区讨论 #10512（压缩死锁）、#13524（切换压缩向不可用的旧模型要摘要）、#4956（自托管溢出未恢复）报告同族症状。第二个缺口：摘要器总是请求旧路由，即使它已无法服务。

## 决定

**升级序，而非前置梯。** 每个触发点先运行正常摘要，成功路径与梯前逐字一致。只有摘要尝试无法达标时后端才升级为免模型操作：L1 深度 shadow 旧工具结果（`ToolResultPruner.shadowOldResults`），L3 在估算超出压力预算时逐轮丢弃最旧的平衡对话段，升级循环把后续丢弃与剩余摘要尝试交替执行。前置梯曾实现并被否决：为 1 token 的预算超出丢弃整轮违反「丢弃最小必要量」原则，且改变了与死锁无关的边际压力行为。两个预算有限（`compactionRetries`、`maxDropTurns`），硬地板止丢，循环必终止；预算耗尽仍超阈值时带原始原因与指引明确报错，绝不静默清空。

**L2 仅在冲突时降地板。** `resolveTrimSpec` 在配置保留低于阈值时原样解析；只有地板不低于阈值时才以 `min(configured, window − reserve − headroom − summaryBudget, threshold − summaryBudget)` 封顶。存储的策略永不改变。

**硬地板。** 丢弃永不触及初始系统消息、fork 继承 seed 前缀（`session.isOwnSeq`）、未闭合 tool-call/result 配对（平衡切点）与最后 `minRetainTurns` 轮。seed 地板取继承 fork 切点而非 restore 边界：复活会话的存量历史正是梯必须能修剪的对象，而 fork 子会话的委托上下文保持完整。shadow 内容触及受保护历史的替换标记会封住窗口；覆盖判定沿替换链解析到 append-origin 源，因为被剪枝节点携带新 seq 却代表旧内容。保留轮内没有原始消息时（空开放轮），可丢窗口延伸到 surface 尾部的平衡后切点。

**一个标记，双重职责。** 每轮丢弃追加 `compaction/prune` shadow-price 事件，紧随其后是 source kind 为 `context-trim` 的 `user/message` 替换（声明于 `dsh-compaction/types`）。标记既是持久替换也是会话内通知（`trimNotice` 开启时 `form: 'notice'`）；其 `droppedTurns` 是本轮增量，`sessionStats.trimmedTurns` 对全日志求和；文本与 summary 携带累计轮数、seq 范围、token 与适配路由。复用 shadow-price 协议意味着不新增 session 事件类型、不 bump `SESSION_FORMAT_VERSION`；原始日志保留全部被丢事件。

**摘要器回退链。** 旧路由失败时，`summarize()` 仅当完整回放输入加输出上限装进目标路由声明的窗口时，才尝试为下一步捕获的选择（`agent.model.current()`），再试顶层显式摘要器。顶层显式首选已是最后手段，直接重抛；按模型显式覆盖仍回退到顶层目标。取消优先于一切回退。

**默认模型变更 hook。** `settings/document-updated` 触发与 `agentDefaultModel.currentSelection()` 的路由比较；下一步选择跟随变更后默认的闲置 agent 在 `runMaintenance` 下运行梯加一次独立标记对压缩，不等下一次请求失败。运行中的 agent 由模型切换 pre-step 检查覆盖，它仍是明确报错的权威；后台失败只记日志。

**配置。** `autoTrimOnOverflow`（true）、`maxDropTurns`（40）、`minRetainTurns`（2）、`trimNotice`（true）为 volatile Config 字段：cordis.yml 与设置界面可热编辑，`resolveTrimPolicy` 把直接构造的 plain 值与 Loader 解析的引用归一为稳定读取器。`autoTrimOnOverflow: false` 逐字保留梯前行为，包括错误文案。

[after-call 压缩压力与溢出恢复](2026-07-10-after-call-compaction-pressure-and-overflow-recovery.zh.md)与[路由模型上下文与压缩策略](2026-07-20-routed-model-context-and-compaction-policy.zh.md)的触发与策略机制继续有效；梯在其后追加升级、在其旁追加临时降地板。

## 曾考虑的替代方案

- **前置梯（任何摘要之前先跑 L1/L3）。** 曾实现并否决：边际压力下为 1 token 的预算超出丢弃整轮，改变与死锁无关的正常行为，违反「丢弃最小必要量」原则。升级序使梯前成功路径逐字不变。
- **把最新 `session/end-seed` 之前的全部历史作为 seed 地板保护。** 否决：restore 边界同样先于复活会话的存量历史，而那正是梯必须能修剪的对象；该地板会使内网修复失效。继承 fork 切点才承载值得保护的委托上下文。
- **为丢弃轮新增专用 session 事件类型。** 否决：shadow-price 协议已经由 `compaction/prune` 为免模型替换计价，标记的 source kind 携带移出事实；新增必需事件只会让旧读取器拒绝日志，没有消费方收益。
- **清空历史以装进窗口。** 方案本身否决：预算耗尽仍超阈值时带指引明确报错；静默清空摧毁用户数据。
- **摘要器回退链不做 fit 门控。** 否决：让更小的目标摘要超窗区域会在辅助调用内复现溢出；fit 门控遵循 #13524 的提案。

## 后果

- 长会话在切换到更小窗口与摘要路由不可用时仍能继续；每次丢弃在日志中可审计、以通知可见。
- 移出区域、丢弃轮与覆盖判定是 surface 上的纯函数（`src/trim.ts`），无需模型即可测试；升级循环的终止性依赖两个有限预算加硬地板。
- `sessionStats` state version 2 新增 `trimmedTurns`；客户端窗口折叠无法重建它，该字段仅由投影提供。
- 梯用固定启发式估算；精确 token 化与按模型族调余量仍暂缓（方案 P2）。

## 验证

`packages/compaction/compaction-basic/tests/context-trim.spec.ts` 覆盖死锁解救、升级收敛、带与不带丢弃的溢出、`maxDropTurns` 明确报错、硬地板（系统头、继承 seed、不可分尾段）、tool-pair 平衡、关开关逐字契约、`trimNotice` 关闭、L1 深度 shadow、回退链三态与默认模型 hook。pruner、session-stats、proactive-ledger spec 覆盖各自表面；loader-composition spec 经真实 Loader 启动四个配置键。
