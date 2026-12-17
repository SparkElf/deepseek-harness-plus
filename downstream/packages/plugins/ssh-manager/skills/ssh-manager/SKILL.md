---
name: ssh-manager
summary: SSH 管理器：主机清单、连通性测试与审批命令
description: "使用 SSH 管理器模型工具：查看配置的 SSH 主机与集群、保存主机/集群元数据、测试连通性、准备或经用户审批执行远程命令。Use when the user asks to inspect configured SSH hosts or run an approved command on one."
sections:
  - ref: references/tools.md
    tools: [ssh]
---

# SSH 管理器

本技能提供 `@sparkelf/dsh-ssh-manager` 的模型工具用法。`ssh_*` 工具默认隐藏，只在本技能绑定的参考被读取后解锁。

**先解锁工具**：调用 `skill({ name: "ssh-manager", ref: "references/tools.md" })` 读取 [references/tools.md](references/tools.md)。读取成功后，`ssh_*` 工具会在下一步出现在工具列表中。

## 何时用

- 用户要查看已配置的 SSH 主机或集群（`ssh_list_hosts` / `ssh_get_host`）；
- 用户要新增或更新主机/集群元数据（`ssh_save_host` / `ssh_save_cluster`）；
- 用户要测试连接（`ssh_test_connection`）或请求在远程主机执行命令。

## 纪律

1. 先读 `references/tools.md` 解锁工具。
2. 凭据只通过 SSH/DSH 凭据界面配置，模型工具不接收密码、私钥或口令。
3. `ssh_execute_command` 每次都需要用户明确审批；只想先把请求交给用户确认时用 `ssh_prepare_command`，它不会执行命令。
4. 执行前先用 `ssh_get_host` 核对主机名、端口、用户名与跳板机配置。