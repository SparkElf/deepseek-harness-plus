# SQL 工作台工具参考

读取本参考后，以下 `sql_*` 模型工具会在下一步解锁并出现在工具列表中。

## 连接与目录

- `sql_list_connections`：列出 SQL 工作台里已配置的数据源（只返回非敏感元数据，密码不返回）。
- `sql_list_catalog(connection_id)`：读取指定数据源的数据库、schema、表、视图、列、类型、默认值与定义。
- `sql_save_connection(...)`：新建或更新连接，不接收密码；密码通过 `credential_ref` 引用 DSH 凭据。需要用户审批。
- `sql_test_connection(connection_id)`：测试已保存连接，返回 `ok`、耗时与错误信息；密码不会返回。
- `sql_delete_connection(connection_id)`：删除连接及其凭据引用。需要用户审批。

## 草稿与查询

- `sql_get_current_query`：读取当前会话的 SQL 草稿。
- `sql_create_query(connection_id, name, sql)`：新建未保存草稿并设为当前草稿。
- `sql_update_current_query(sql, name?)`：替换当前草稿；后续修改默认都改同一份草稿。
- `sql_run_query(connection_id?, sql?)`：在指定数据源执行 SQL 并返回全部结果行；省略参数时使用当前草稿。

## 纪律

- 先查连接和目录，不要猜测表名或列名。
- 写 SQL 前先读当前草稿，避免覆盖用户已有内容；用户明确要求新查询时才 `sql_create_query`。
- 密码、密钥不要出现在工具参数或回复里，只引用 `credential_ref`。