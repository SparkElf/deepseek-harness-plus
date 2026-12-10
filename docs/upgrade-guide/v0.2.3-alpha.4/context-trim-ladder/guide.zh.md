---
kind: upgrade-guide
description: "压缩新增默认开启的上下文移出梯：摘要装不进更小模型窗口时逐轮丢弃最旧对话，并提供四个新配置键。"
---

# 模型切换与溢出时的上下文移出梯

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-compaction-basic` 过去在「保留尾段 + 摘要」装不进目标窗口时会让模型切换失败（`MODEL_SWITCH_COMPACTION_FAILED`）或耗尽溢出重试——例如绝对 `retainTokens` 地板不低于更小窗口的阈值，或摘要路由已不可用。

`compaction.autoTrimOnOverflow`（默认 `true`）开启后，正常摘要仍先行。摘要无法达标时后端升级为免模型操作：先对旧工具结果整段深度 shadow（pruner 的 `shadowOldResults`），再逐轮丢弃最旧的平衡对话段；每轮都是持久 surface 替换，由 `compaction/prune` 计价并留下 `context-trim` 通知标记。丢弃永不触及初始系统消息、fork 继承 seed、未闭合 tool-call 配对与最后 `minRetainTurns` 轮；耗尽 `maxDropTurns` 或硬地板时带指引明确报错，绝不清空历史。原始 session 日志保留全部被丢弃事件。

摘要器现在按回退链路由：旧路由失败后改试下一步已捕获的目标选择（仅当回放区域装进该路由声明的窗口），再试显式配置的 `summarizationProvider`/`summarizationModel`。默认模型设置变更会对跟随默认的闲置会话预先移出，不等下一次请求失败。`sessionStats` 投影视图新增 `trimmedTurns`。

新增可热编辑配置键（cordis.yml 与设置界面双通道）：`autoTrimOnOverflow`（`true`）、`maxDropTurns`（`40`，`0` 禁止丢弃）、`minRetainTurns`（`2`）、`trimNotice`（`true`）。

## 迁移

1. 默认行为无需任何操作。要逐字保留梯前行为，在 profile 的 `@deepseek-ai/dsh-compaction-basic` 条目或设置界面写入：

   ```yaml
   - name: '@deepseek-ai/dsh-compaction-basic'
     config:
       autoTrimOnOverflow: false
   ```

2. 按部署调 `maxDropTurns`/`minRetainTurns`；两者均为热设置。
3. 验证：把长会话切到更小窗口模型——会话内出现 `context-trim` 通知（"dropped N turns … to fit provider/model"），日志含相邻的 `compaction/prune` + 替换记录，请求正常继续。关闭开关后同一会话报原先的 `retainTokens … must be less than threshold` 错误。
4. 读取 `sessionStats` wire 视图的消费方会看到新增的 `trimmedTurns` 字段；既有字段均未变化。
