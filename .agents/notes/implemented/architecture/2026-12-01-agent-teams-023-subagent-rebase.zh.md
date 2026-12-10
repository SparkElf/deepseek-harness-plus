# Agent Note：把实验性 Agent Teams 重新架到 0.2.3 subagent API

Status: implemented

[English](2026-12-01-agent-teams-023-subagent-rebase.md) | 中文

保留 fork 的决策已被[实验 Agent Teams 簇退役](2026-12-10-retire-experimental-agent-team-cluster.zh.md)取代；适配器重架按本文所述交付。

## 问题

实验性 Agent Teams 各包（`agent-team`、`tool-agent-team`、`agent-team-profile`、`agent-team-web-profile`、`client-ui-agent-team`）是针对 0.1.6 subagent 运行时写的。0.2.3 base 删除或重塑了它们用到的每一个接缝：`startContinuable` 与 `drainContinuableChildren` 变成 `startActivation` 与 managed activation；`@deepseek-ai/dsh-subagent/internal` 消失；`ModelSelectionRef` 与双参 `installModelSelection` 变成持久 `model/selection` 投影加 `ctx.subagents.selectModel`；`agent/session-start` 变成 `agent/created`；`ctx.root` 变成 `ctx[Context.root]`；投影注册变成异步 `ProjectionHandle` 且 `apply` 不可变；base 现在默认挂载 mirror `packages/team/agent-team` 服务与 UI。

mirror 继任者只保留任务板，把 teammate 当作普通 subagent。直接采纳它会丢掉 fork 的持久 roster、peer mailbox、逐成员模型路由与归档。任务是保留这些特性并把它们重新架到新 API，而不是采纳 mirror。

## 决定

fork 保留它的五个包、version-2 持久 payload（`team/member`、`team/task`、`team/message/queued`、`team/message/delivered`）以及投影 `stateVersion` 3，因为状态字段未变。只重写适配层。

### 基于 managed activation 的 provisioning

`spawnTeammate()` 仍先追加并 flush 一条 `provisioning` 成员，再以预留 `childId`、teammate `name`、携带解析路由的 `agentOptions` 以及 `delivery: 'caller'` 调用 `ctx.subagents.startActivation()`。caller delivery 抑制自动 settlement 通知与结果投递引导，因为 teammate 通过持久 mailbox 汇报。roster 保留返回的 activation 句柄直到其 residency settle，并用它做归档与拆除。初始 prompt 现在是由 continuation manager 框定的 `agent-message`；恢复检查该 source，而非裸 `user` 消息。teammate 名字遵循 subagent 名字规则（1–32 个小写字母、数字或连字符，以字母开头），相较旧 fork 规则（允许至多 64 字符、数字开头）收紧；保留 kebab 分段约束。

### 持久模型路由

移除可变 `ModelSelectionRef` 机制与 `src/model-selection.ts`。spawn 时路由由 manager 记录为 child 的初始 `model/selection`。`updateTeammate()` 提交 roster 快照，再以 Lead 的 ancestor 授权通过 `ctx.subagents.selectModel()` 把同一选择记录进成员自己的 Session；冷成员被 maintenance 恢复、记录选择后释放。child Session 从未创建的旧 roster 行（`NOT_RESUMABLE`）只保留其 roster 路由。共享 model-switch 通知由外围 composition 安装，而非 Team 服务。

### mailbox 投递与去重

投递给 Lead 仍以 `team-message` source 调用 `Agent.steer()`。投递给 teammate 时从 Lead 调用 `ctx.subagents.sendMessage()`，它冷恢复 inactive target 并把内容框定为 `agent-message`。由于公开消息操作不接受自定义 source，稳定的 `Team message <id> from <name>:` 文本块——本就是每条投递的一部分——成为跨重启去重键，在 target 已记录历史或 pending inbox 中匹配。持久 queued/delivered 格式不变。

### 归档与 dispose

`archiveTeammate()` 提交 `archived: true`，再释放 live activation：spawn 持有的句柄直接 dispose；manager 持有的冷恢复没有公开的逐 child disposal，因此被 interrupt 并由 idle settlement 释放。运行时 dispose 以同样方式释放 roster 确切的 live child，并保持 subagent tree 准入开放，以便 reload 后的 Team 服务能再次 spawn；它不调用 `drainDescendants`，后者的 cutoff 会持续到 root 离开注册表。

### composition 与 client

host profile 禁用 base mirror `agent-team`、`tool-agent-team` 行与全局 `tool-subagent-control`，再以新 id 插入 experimental 行；已废弃的 `tool-subagent-list-agents` 行与 `backgroundMode` 配置被移除。web profile 在插入 experimental UI 前禁用 mirror `ui-agent-team` 行。浏览器 UI 通过 `ctx.uiWorkspace.openSession(SubagentAddress)` 导航，并通过 `sessions.subagentAddress` 解析 Lead，替代已移除的 `openSubagent`/`refreshSubagents`/`list.current` API；locale 与 slot 声明移到 `/client` 模块 specifier，icon 使用当前 `*OutlineRegular` 名字，包对齐到 React 19。

## 考虑过的替代方案

**采纳 base mirror `packages/team/agent-team`。** 否决：mirror 只保留任务板，把 teammate 当作普通 subagent，会丢掉 fork 的持久 roster、peer mailbox、逐成员模型路由与归档。本次 re-base 改为在 0.2.3 API 上保留这些特性。

## 后果

- teammate 是 managed subagent：完成轮次且 inbox 为空的 teammate 会 settle 并变为 `inactive`；后续消息冷恢复它。这取代旧的驻留 idle 生命周期。
- 归档的冷恢复成员通过 interrupt 加 idle settlement 异步释放；已接受的输入仍可能完成。
- 对带有 pending inbox 输入的冷成员执行 `update_teammate` 会被拒绝，直到该输入被消费。
- fork 的持久格式、roster 权威、mailbox 重试保证与任务 DAG 得以保留；不采纳 mirror 的纯任务模型。

## 验证

四个 host 包以及 `client-ui-agent-team` 自身源码的 `tsc -b` 为绿（其完整 client 闭包仍带有 `api/gateway`、`api/session-controller`、`client/ui-primitives`、`schedule` 中由别处负责的预存错误）。五个包的 vitest 套件全部通过（125 个测试）。built-lib 纯 Node smoke 与 client bundle 构建通过。

## 相关

- [持久 teammate 模型路由与归档](../feature/2026-10-22-team-member-model-routes-and-archival.zh.md)——部分被取代：其持久可选字段、归档终态与名字保留仍然有效；其 `startContinuable`、安装监听器与 `agent/session-start` 机制由本次 re-base 替代。
- [Agent Teams](../feature/2026-08-05-agent-teams.zh.md)——身份、mailbox、任务与共享 checkout 决定。
