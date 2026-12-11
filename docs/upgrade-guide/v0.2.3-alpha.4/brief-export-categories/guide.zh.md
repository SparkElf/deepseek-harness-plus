---
kind: upgrade-guide
description: "精简会话日志 ZIP 导出现在保留子会话、附件、时间线、代理协调与定时任务摘要，而不仅是用户与 assistant 消息。"
---

# 精简会话导出保留协调、计划与定时任务类别

[English](guide.md) | 中文

## 变更

Web `下载会话日志` 选择弹窗的精简模式（`api/session.export?mode=brief`）此前把每份被包含的日志过滤为 `user/message` 事件与 `assistant/message` 事件的 text/image/file 内容块，省略其余一切。精简现在在每份被包含的日志（根会话与 subagent 子会话）中保留五类内容：原样的 `user/message`（人类输入、agent-message 转发、subagent 结束通知、定时任务投递）；收敛后的 `assistant/message`；`agent/inbox/spliced` 语义收件箱事件；`schedule/change` 事件；以及可忽略的 `plugin:timeline/*` 记录（其中 `plugin:timeline/request` 捕获的模型请求被剥离）。推理、provider replay state、内嵌流与工具调用 payload 仍被移除。精简还在有内容时写出 `timeline-summary.json`（终态任务树）与 `schedule-tasks.json`（涉及被导出会话的 Host 任务，经可选 schedule 服务读取）。完整模式与默认 URL 不变。下载精简 ZIP 的用户会看到新增的类别与摘要文件。

## 迁移

1. 无需任何操作。完整导出（默认）逐字节不变；只有显式 `mode=brief` 请求发生变化。
2. 若以程序方式消费精简产物，需预期新增的事件类型与两个可选摘要文件；未挂载 schedule 服务的部署省略 `schedule-tasks.json`。
3. 确认方式：对一个使用过 subagent、时间线插件或定时任务的会话下载精简 ZIP——根日志与 `subagents/<id>/` 日志携带保留类别，`timeline-summary.json` / `schedule-tasks.json` 在有内容时出现。推理与工具调用 payload 仍然缺失。