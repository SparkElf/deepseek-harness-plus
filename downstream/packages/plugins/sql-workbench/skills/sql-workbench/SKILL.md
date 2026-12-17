---
name: sql-workbench
summary: SQL 工作台：连接、目录、草稿与查询执行
description: "使用 SQL 工作台模型工具：查看已配置连接与数据库目录、维护当前会话的 SQL 草稿、执行 SQL 查询并按需保存/测试/删除连接。Use when the user asks to write, inspect, or run SQL against a configured SQL workbench data source."
sections:
  - ref: references/tools.md
    tools: [sql]
---

# SQL 工作台

本技能提供 `@sparkelf/dsh-sql-workbench` 的模型工具用法。`sql_*` 工具默认隐藏，只在本技能绑定的参考被读取后解锁。

**先解锁工具**：调用 `skill({ name: "sql-workbench", ref: "references/tools.md" })` 读取 [references/tools.md](references/tools.md)。读取成功后，`sql_*` 工具会在下一步出现在工具列表中。

## 何时用

- 用户要连接数据库写 SQL、查看库表目录、执行查询，或查看/修改当前会话的 SQL 草稿；
- 先确认有哪些数据源连接（`sql_list_connections`），再查看目录（`sql_list_catalog`）；
- 不要用 shell 或 sqlite3 绕过工作台直接查内部状态。

## 工作流

1. 先读 `references/tools.md` 解锁工具。
2. 查连接与目录：`sql_list_connections` → `sql_list_catalog`。
3. 草稿：先用 `sql_get_current_query`；没有草稿或用户明确要新查询时用 `sql_create_query`；修改已有草稿用 `sql_update_current_query`。
4. 执行：`sql_run_query`；省略 `sql` 与 `connection_id` 时执行当前草稿及其数据源。
5. 连接管理（`sql_save_connection`、`sql_test_connection`、`sql_delete_connection`）的写入与删除需要用户审批；密码只通过 `credential_ref` 引用 DSH 凭据，不要索要或传递明文密码。