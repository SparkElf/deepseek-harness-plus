# Agent Note: Agent factory default preset composition fallback

Status: implemented

[English](2026-12-08-agent-factory-default-preset-fallback.md) | 中文

## Problem

同一进程里，一个已持久化的 Session 可能被多个所有者恢复。Web 自动恢复路径经 API Session 控制器恢复，会解析部署默认预设并在 Agent setup 中挂载。插件触发器也可以经裸 `ctx.agentLoop.resume()` 工厂恢复同一 Session 而不带 setup，因此不绑定任何预设。谁先赢得竞态，谁决定存活工具集：API 路径组合出预设的核心工具，裸路径只组合宿主平面的插件工具。落败的组合是持久的——agent-loop 请求构造器把新工具列表与最近记录的请求 header 做差，为每个缺失工具追加 `tool-removal` developer 消息，此后同一裸所有者的恢复保持缩减后的集合。一个记忆守护会话正是如此：API 路径恢复期间 header 工具数为 232，插件触发恢复赢得竞态后变为 198 并带一条 34 工具的 removal 事件，之后每次恢复都是 198。

## Decision

`AgentLoop.initializeAgent` 在调用方 setup 结算之后、setup commit 与发布之前，在同一创建中止信号下调用 `AgentPresetRegistry.composeFallback(agentCtx, session)`。`composeFallback` 对已加入某一版本的 Agent 不做改动；否则挂载会话记录的预设（`presetForSession`），未记录时挂载部署默认预设（`defaultId`），并在绑定结果与会话投影不同时追加 `agent-preset/selected`。既无记录选择也无默认预设、或没有预设服务时，Agent 保持宿主组合。解析出的预设不可用时，以 registry 的 `agent-preset/not-found` 或 `agent-preset/invalid` 拒绝创建，与 API 路径一致。回退覆盖 `createAgent`、`resume`、`createFromData` 与配置驱动启动，因为它们共用 `initializeAgent`。解析规则归 registry 所有；循环只把调用放进未发布的创建窗口。`dsh-agent-loop` 将 `dsh-agent-preset-registry` 声明为可选 peer 依赖。

## Alternatives considered

- **只修守护插件接线。** 让一个插件继承或挂载预设只修复该调用方；其他所有裸工厂调用方的工具集仍取决于竞态。插件侧继承修复另行推进，与本决策互补。
- **在 `agent/created` 监听器中挂载默认预设。** 发布已经发生：挂载失败无法经创建事务回滚 Agent，首次请求组装会与监听器竞态。
- **豁免 subagent 来源的 Session。** 那是循环里的业务分支，且没有保存预设的恢复子级存在同样的宿主-only 缺陷；它们现在在 descriptor 工具限制下加入部署默认预设。

## Consequences

存活工具集不再取决于哪个所有者先恢复 Session，对预设组合基线的裸恢复不再记录 removal。没有保存预设的恢复历史子代理加入部署默认预设并记录该选择；其测试断言新的记录。配置了默认预设却未注册其定义的部署，现在拒绝未绑定创建而非静默运行宿主组合，与 API 路径一致；tool-subagent 设置测试在不组合定义时以无默认启动。无预设部署（没有 registry 服务，或无默认且无记录选择）保持不变。

## Testing

`packages/core/agent-loop/tests/preset-fallback.spec.ts` 启动真实工厂、registry 与 JSONL 持久化：无预设创建加入默认并记录选择；预设组合基线后的裸恢复保持 header 工具集恒等且无 removal 事件；真实的组合变更仍记录 addition 与 removal；记录预设优先于默认；setup 已绑定的预设不被覆盖；无预设与无默认部署保持未绑定。`packages/preset/agent-preset-registry/tests/registry.spec.ts` 钉住 `composeFallback` 契约：已绑定跳过、优先记录选择且不重复事件、无目标返回 undefined、不可用预设拒绝。

## Related

- [Agent preset registry](../../../../packages/preset/agent-preset-registry/README.zh.md)
- [Agent loop creation and teardown](../../../../packages/core/agent-loop/README.zh.md#understand-the-implementation)