# SSH 管理器工具参考

读取本参考后，以下 `ssh_*` 模型工具会在下一步解锁并出现在工具列表中。

## 只读与元数据

- `ssh_list_hosts`：列出已配置的 SSH 主机与集群（只返回非敏感元数据）。
- `ssh_get_host(host_id)`：读取一个主机详情；凭据永不返回。
- `ssh_save_cluster(...)`：新建或更新集群元数据（名称、描述、标签、成员主机）。
- `ssh_save_host(...)`：新建或更新主机元数据（主机名、端口、用户名、环境、认证方式、跳板机、已知主机指纹等）；凭据单独在 UI 配置。
- `ssh_delete_host(host_id)`：删除主机及其引用的独立凭据记录。

## 连接与执行

- `ssh_test_connection(host_id)`：测试 TCP/SSH 连通性，返回耗时与主机密钥指纹。
- `ssh_prepare_command(host_ids, command, timeout_ms?)`：只准备受保护的命令请求供用户审批，不执行。
- `ssh_execute_command(host_id, command, timeout_ms?)`：经用户明确批准后在远程主机执行一条命令；拒绝或超时都不执行。

## 纪律

- 远程命令必须逐次获得用户批准；不要绕过审批服务。
- 不要把密码、私钥或口令放进参数或回复；只引用 DSH 凭据记录。
- 未知或变更的主机密钥会被拒绝，如实报告观察到的指纹。