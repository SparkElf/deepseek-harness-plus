# API 客户端工具参考

读取本参考后，以下 `api_*` 模型工具会在下一步解锁并出现在工具列表中。

## 只读

- `api_list_requests`：列出工作区、集合、环境与已保存请求；返回值不含授权密钥。
- `api_get_request(request_id)`：读取一个已保存请求；授权密钥不会返回。
- `api_prepare_request(request_id)`：准备但不执行请求，返回不可执行标记，由用户在 API Client 页面确认发送。

## 写入（需要用户审批，并写审计日志）

- `api_save_request(...)`：新建或更新请求（工作区/集合/名称/方法/URL/查询/请求头/正文/环境/授权）。授权使用 `credential_ref`，不要传明文 token。
- `api_save_environment(...)`：新建或更新环境；普通变量传 `value`，密钥变量传 `secret: true` 与 `credential_ref`。
- `api_delete_request(request_id)`：删除已保存请求及其授权密钥记录。

## 纪律

- 先查看工作区与集合，再决定 `workspace_id` 或 `collection_id`。
- 删除或修改前先读取目标请求，避免覆盖用户配置。
- 密钥永远只通过 `credential_ref` 引用。