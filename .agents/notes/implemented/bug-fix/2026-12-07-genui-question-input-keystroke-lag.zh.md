# Agent Note: GenUI 与问答 composer 输入逐键保持本地优先

Status: implemented

[English](2026-12-07-genui-question-input-keystroke-lag.md) | 中文

## Problem

用户报障（12-07）：在 `ask_user_question` composer 的自定义回答框、以及 `dsh-ui` 围栏的 `input`/`textarea` 里打字卡顿。三条逐键路径构成了开销，已在隔离 `:3091` 载体上用渲染计数与存储埋点确认（空闲会话下向 ask-user 自定义框敲入 20 个键）：

- 问答卡每键重渲染一次（`QuestionFlow` 20 次渲染），持久化草稿存储每键写一次 `localStorage`（20 次 `setItem`，每次约 163 字节）——快照存储引擎在每次变更时都序列化并写入整个状态。
- 事件处理时间平均每键约 16.5ms（输入事件的 `processingEnd - processingStart`），正好压在 16ms 帧预算上，任何并发主线程工作都会把打字推过一帧。
- 在 GenUI block 中，每次字段编辑都重建整棵已解析 spec：即便没有任何 computed 引用变化，`resolveComputedSpec` 也把每个节点映射成新对象，于是按节点身份触发的效果逐键重跑——`EChartNode` 的 `[node, status]` 效果调用 `setOption(option, true)`（整体替换），`MermaidNode` 在无关字段每次敲键时重新渲染。

## Decision

打字本地优先；持久化写入与跨组件重算离开逐键热路径。回传语义不变：`input`/`textarea` 的 action 仍在 blur / Enter / Ctrl+Enter 触发，`submit` 仍同步收集最新草稿，computed 显示仍实时更新。

- **快照存储持久化防抖**（`packages/client/store`）。`attachPersistence` 把一串变更合并为一次 300ms 尾随写入，而不是每次变更都同步 `JSON.stringify` + `setItem`。`pagehide` 与标签页隐藏（`visibilitychange` → hidden）立即落盘待写内容，因此刷新、关闭、切标签都不会丢失最后几次编辑；只有窗口内的硬崩溃才可能丢弃。存储暴露 `persistence.flush()` / `persistence.cancel()`，`clearPersisted()` 在移除条目前取消待写，避免其复活。
- **GenUI computed 解析保持身份**（`downstream/packages/forks/dsh-genui`）。`resolveComputedValue` 在没有子项变化时返回原数组/对象，`resolveComputedSpec` 在没有任何解析差异时返回原 spec。`GenuiBlockInstance` 以 `(spec 身份, computed values + formatted, locale revision)` 为键缓存上一次解析结果：在没有 computed 引用读取的字段里敲键，复用同一棵已解析 spec，使提交注册表、隐藏键以及每个无关节点的身份保持稳定。在 computed 相关字段里敲键只替换受影响节点，于是其效果重跑、显示保持实时。
- **`InputNode` 仅在挂载时注册初始字段值**，与 `TextareaNode` 一致；编辑通过 `onChange` 注册。此前按值触发的效果每键都重新注册（虽去重，但仍是每键一个效果）。
- **`QuestionFlow` 被 memo 化**。其 props 是稳定的框架绑定与 matched carrier，因此 composer 席位的父级重渲染（并发回合的流式 chunk）不再重渲染整张卡片——包括选项、tooltip 与页脚。

## Measurement

隔离 `:3091` 载体，构建产物，keyless mock LLM（Anthropic Messages 协议），每场景 20 键、100ms 节奏，渲染计数埋点加 `Storage.prototype.setItem` 计数与 Event Timing（`processingEnd - processingStart`）。GenUI 围栏含 table、`echart`、`choices`、`input`、`textarea`、`submit`。

| 场景 | 指标 | 修前 | 修后 |
|---|---|--:|--:|
| ask-user 自定义框，空闲 | 打字期间 `localStorage.setItem` 次数 | 20 | 0 |
| ask-user 自定义框，空闲 | 最大事件时长（ms） | 112 | 56 |
| GenUI input，空闲 | block 实例渲染次数 | 40 | 21 |
| GenUI input，空闲 | 事件处理总时长（ms） | 1689 | 125 |
| GenUI input，空闲 | long-animation-frame 次数 | 8 | 0 |
| GenUI input，并发流式 | 事件处理总时长（ms） | 2574 | 120 |
| GenUI input，并发流式 | long-animation-frame 阻塞总时长（ms） | 535 | 21 |

GenUI input 逐键处理从 ~84ms（空闲）与 ~129ms（流式）降到 ~6ms——图表不再逐键重新初始化。ask-user 字段不再逐键写存储（尾随写入落在打字串之后）。回传语义不变：修后运行中 blur action 恰好触发一次（mock 请求日志中的 `[genui-action] note`）。

## Alternatives considered

**对 GenUI 共享字段状态（`setField`）本身防抖。** 否决：会延迟 computed 显示与提交就绪，并需要「收集前先 flush」机制，让紧接打字点击的提交仍携带最新值。身份保持加已解析 spec 缓存在不触碰这些语义的前提下消除了逐键开销。

**带状态切片比较器的逐节点 `memo` 包装。** 本次否决：比较器需要重复每种节点类型关于它读取哪些字段 id、group、`when` 条件与 computed 引用的知识。身份保持已经阻止按节点身份的效果重跑，已解析 spec 缓存已经阻止 block 级 memo 重算；静态节点剩余的对账开销很小。

**`QuestionComposer` 自定义文本本地优先 + 写回存储。** 否决：持久化防抖之后，逐键存储往返已在亚毫秒级，而卡片无论如何都要为受控字段及其自增高镜像重渲染。写回会增加 flush 点（blur、Enter、导航、提交、跳过、卸载），带来草稿丢失风险，却无实测收益。

**zustand `persist` 中间件。** 引擎早已否决：其写入路径把原始类型状态展开成索引键（`{0:'h',1:'e',…}`）；保留手写的整值 JSON 写入。

## Consequences

一串草稿编辑只写一次存储而非逐键写入；问答卡与父级流式重渲染隔离；在 GenUI 字段里打字不再重新初始化同一 block 内的图表或图形。代价是持久化时延：300ms 窗口内的硬崩溃可能丢失最后几个草稿字符（pagehide/标签隐藏 flush 覆盖正常退出路径）。已解析 spec 缓存每个 block 只保留上一次解析，有界。存储引擎的 `SnapshotStore` 新增可选 `persistence` 成员；不持久化的消费者不受影响。

## Testing

`tests/genui-input-lag.spec.tsx`（fork）断言逐键 action 静默、blur/Enter 单次回传、持久化防抖、无关节点的 computed 解析身份保持，以及提交同步收集最新草稿。`packages/client/store/tests/store.client.spec.ts` 断言尾随写入合并、flush/cancel、pagehide/标签隐藏 flush 与 clearPersisted 取消；`question-draft-store.client.spec.ts` 跟随防抖后的重建契约。`:3091` 上的渲染计数与存储写入埋点对比修前/修后三个场景：ask-user 字段（空闲）、GenUI input（空闲）、以及同一会话流式输出并发回复时的 GenUI input。
