# @sparkelf/dsh-ssh-manager

[English](README.md) | 中文

面向 DeepSeek Harness 0.1.5 的官方右侧栏 SSH 清单与受护栏操作工作台。

## 当前能力

- 集群化主机清单，含搜索、名称、描述、标签、环境、跳板机引用与 known-host 指纹。
- 由共享加密 Workbench vault 支撑的密码、私钥、 passphrase 与 SSH-agent 元数据流。
- 主机详情视图与脱敏的 Send to conversation 动作。
- 主机与集群 CRUD Host API。
- 非 secret 的 ssh_list_hosts 与 ssh_get_host 模型工具。
- ssh_prepare_command 创建显式评审的命令请求，但绝不执行。
- 严格 SSH 连接测试，带显式 OpenSSH SHA256 known-host 指纹；未知或变更的主机密钥被拒绝并报告观测到的指纹。
- 经 ssh2 1.17 的密码、私钥/passphrase 与 SSH-agent 连接配置。

SSH 凭据经 DSH `ctx.credentials` 服务存为跨会话 `ssh-manager/host-<digest>` grant 记录。既有 WorkbenchVault SSH 记录在首次加载时自动迁移，中央记录确认后移除。插件绝不向浏览器状态或模型工具返回解密凭据。用户可从主机详情面板直接运行一条有界命令；模型发起的 `ssh_execute_command` 始终经 DSH 审批服务，仅在 `allowed-once` 决定后执行。双击主机打开长驻 xterm 终端，支持回放、输入、resize、重连、detach 与显式关闭。受 Apifox 启发的工作区采用与 SQL-Workbench 对齐的紧凑排版、视口安全 portal 选择器、可折叠主机浏览器、带标签与状态的主终端面，以及随所在面板宽度自适应的 Files/Tunnels 专用视图。主机事实用密集横向键值行而非高字段卡片。Files 标签列出远程目录并支持经 SFTP 的浏览器下载/上传。Tunnels 标签管理本地与远程端口转发，含生命周期状态与重连。跳板机链用 direct-tcpip 转发，每跳独立凭据与 known-host 校验。
