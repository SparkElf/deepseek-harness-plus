# Agent Note: Bot 子代理 — fork preset 选择、检索摘要路由与 source-tool-call 头像

Status: implemented

[English](2026-12-04-bot-agent-p1-fork-routing-avatar.md) | 中文

## 问题

P0（[bot 是 storage-domain 实体](2026-12-03-bot-agent-management.zh.md)）通过运行 preset 把会话绑定到 bot，但被派单的子代理无法在继承父级对话的同时运行 bot preset：fork 后端拒绝 `agentPreset`，且服务对任何继承上下文的提供方一票否决 preset 选择。也没有办法按 bot 宣传的场景把派单路由给它，更没有持久标记告诉子代理列表哪些子级是工具 spawn 的。

## 决定

**fork 接受可选 `agentPreset`。** fork 提供方声明 `capabilities.agentPreset: true`，服务的 `assertCapabilities` 与工具的 `SubagentPresetSelection.assertProvider` 去掉 `inheritsParentContext` 一票否决：能力标志是唯一权威，与「`inheritsParentContext` 仅为描述性」的既有契约一致。创建流程不变——manager 本就分别接收 seed 与 `composition.agentPreset`。带 seed 的子级在继承前缀之后追加自己的 `agent-preset/selected`，因此 last-wins 的 preset 投影与冷恢复取所选 preset，而历史仍来自父级。spawn 行为不变。

**路由是派单工具的 waterfall，由 bot-agent 应答。** 当模型与部署都未命名 preset、且提供方支持 `agentPreset` 时，`dsh-tool-subagent` 发出 `subagent/preset-proposal`，携带任务的 description 与 prompt。`@sparkelf/dsh-bot-agent` 以覆盖率最高的自定义 bot 应答：`matchBotPreset` 以 bot 的 `retrievalSummary` token（小写 ASCII 词加 CJK 字符二元组）出现在任务中的比例打分，由 `routingMinCoverage` 配置（默认 `0.3`）把关。内置 bot 被排除，且仅提议 preset 注册成功的 bot，因此提议总是命名一个可挂载的 preset；无匹配则继承父级组成。业务规则留在 bot-agent，通过事件注册面接入。

**工具 spawn 的子级在父级 catalog 携带其 source tool call。** `SubagentStartRequest.sourceToolCallId` 承载派单的 `exec.callId`，经 manager 写入新的 catalog 版本 4（`sourceToolCallId` 可选），沿用 catalog 既有的 0→3 加版本模式；released-format 校验器在版本 3 之外接受版本 4，投影 state 版本提升使过期 checkpoint 重新折叠。会话 header 与 descriptor 版本不变，因此存量子级恢复不受影响。`ui-subagent` 声明 `subagent.catalog.row.avatar` seat，仅对携带 source tool call 的条目渲染；bot-agent 注册与其会话行 seat 相同的 `SessionRowAvatar` occupant（共享 bot store）。该 seat 仅由会话面板节声明：一个 slot 只有一个声明入口，共享 catalog 树只在声明它的表面渲染该 seat。

## 后果

**fork 出的 bot 子代理保留对话，但向前更换 persona 与工具。** 继承前缀来自父级；所选 preset 从子级第一个请求起拥有其系统提示与工具作用域。冷恢复读取子级自己保存的选择，而非创建者当前的组成。

**路由绝不提议超级助手或未注册的 preset。** 内置 bot 仍是用户的主助手；删除 bot 后立即不再被提议，因为监听器仅提议存活注册。

**头像标记是创建来源，而非会话 origin。** 列表以 `sourceToolCallId` 区分工具 spawn 的子代理，因此程序化子级（workflow）与历史条目保留普通活动点。历史 catalog 版本 0–3 无标记，不渲染头像。

## 曾考虑的替代

**保留 `inheritsParentContext` 一票否决并对 fork 特判。** 拒绝：能力标志已存在，且类型契约把 `inheritsParentContext` 记为描述性；第二套否决重复了权威并与契约矛盾。

**在 subagent 服务内路由。** 拒绝：服务被 workflow 等程序化消费者共享，它们不应被路由到 bot；面向模型的派单工具才是正确的 seam。

**把 `sourceToolCallId` 放进会话 header 或 descriptor。** 拒绝：header 字段触及 released-format 编解码与 SDK 输出，descriptor 版本提升会使存量子级在恢复时被孤立。父级 catalog 本就记录创建事实，且按版本增量演进。

**在每个 catalog 表面声明头像 seat。** 拒绝：一个 slot 恰有一个声明入口；面包屑切换器与面板节不能同时声明它。seat 落在面板节（子代理列表），共享树仅在声明处渲染。