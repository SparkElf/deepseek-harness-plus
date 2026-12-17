# proactive-agent 工具参考

读取本参考后，`proactive_ledger` 与 `proactive_deliver` 会在下一步解锁并出现在工具列表中。

## proactive_ledger

读写 `proactive-agent/` 文件系统账本（不新增表）：

- 只读：`action=active`（按 task/thread_ref 查待拍板提案，去重先用它）、`action=summaries`、`action=cursor_read`、`action=feedback`（记录用户处置）。
- 写入：`action=summary|proposal|report|inbox|archive|cursor_write`。`proactive.enabled` 关闭时写入被拒绝；`summary|proposal|report` 必须带 `task`；`proposal` 带 `type`，`report` 带 `title`，正文写 `body`，`source_refs` 放在正文里。
- 产物路径与 frontmatter 由工具生成，不要绕过工具直接改目录结构。

## proactive_deliver

把本轮决策/简报投递到另一个会话（通常是超级助手用户会话）：

- 参数：`session_id`（目标会话 id）、`text`（统一语义载荷 markdown/JSON，格式按技能「投递」节）。
- 先调 `proactive_ledger(action=active)` 去重，确认没有同 thread / 同任务的活跃提案或近期重复。
- `NO_ACTION` 结果不要投递；`proactive.enabled` 关闭时拒绝。
