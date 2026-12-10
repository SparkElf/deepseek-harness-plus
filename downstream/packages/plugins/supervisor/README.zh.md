# @sparkelf/dsh-plugin-supervisor

[English](README.md) | 中文

该软件包把两个进程角色放在同一个 npm 发布中：Host Cordis 插件公开当前运行中的顶层 Session 集合并接收恢复提示词，独立 Node Supervisor 则根据显式 manifest 启动、停止、构建和重启一个 Plus Web runtime。重启中断的 Session 由谁续跑，是记录在 manifest `sessionRecovery` 字段里的 profile 组合决策：`endpoint` 在关闭前捕获运行中的 Session，并在替代 runtime 开始监听后为每个 Session 排入一条恢复消息；`auto-resume` 不发送任何恢复消息，续跑交给 Web profile 的 `@deepseek-ai/dsh-session-auto-resume` bundle。

### 使用

使用 endpoint 恢复的 profile 挂载本软件包的 Host 入口；`dsh-plus-supervisor` 可执行文件在两种模式下都可用。Supervisor 读取以下 manifest：

```json
{
  "dshHome": "/root/.dsh",
  "port": 3080,
  "supervisorPort": 3082,
  "socketPath": "/root/.dsh/supervisor/runtime.sock",
  "sessionRecovery": "endpoint",
  "runtime": {
    "command": "node",
    "args": ["/path/to/apps/cli/lib/bin.js", "--profile", "plus", "--port", "3080", "--no-open"],
    "cwd": "/path/to/materialized-dsh"
  },
  "build": {
    "command": "pnpm",
    "args": ["run", "build:official"],
    "cwd": "/path/to/materialized-dsh"
  }
}
```

`sessionRecovery` 接受 `endpoint` 或 `auto-resume`。字段缺省解析为 `endpoint`，即该字段出现之前所有 manifest 描述的组合：dataops-web profile 挂载 Host 恢复包装且不挂 session-auto-resume bundle。未知取值在加载时显式报错。选择 `auto-resume` 的 profile 挂载 session-auto-resume bundle，而不是 Host 入口。

使用 `dsh-plus-supervisor --manifest <path>` 启动 Supervisor。同一可执行文件还接受放在 `--manifest` 前的 `status`、`start`、`stop`、`restart`、`reload` 和 `rebuild-and-restart`。进度页监听配置的 `supervisorPort`，展示 process、build 与 ready 阶段，endpoint 模式下还展示 capture 与 recovery 阶段。

endpoint 模式下一次重启依次执行：可选构建、捕获当前运行中的顶层 Session ID、停止旧进程、启动配置的命令、等待 Web 端口与恢复端点，然后排入恢复提示词。auto-resume 模式下同一操作到等待 Web 端口为止；新 runtime 内的 session-auto-resume bundle 自行扫描并续跑被中断的 Session。两种模式下，普通启动、停止、进程崩溃和网络重连都不发送恢复消息。Web 子进程自行退出时，Supervisor 按退避自动 respawn（最多 5 次）。

部署注意：systemd 单元管理的是 daemon 而非 web，须设 `KillMode=process`（见 `systemd/deepseek-harness-plus.killmode.conf`），由 daemon 统一停 web，避免 control-group 在 stop 时越序杀进程。安装：`cp systemd/deepseek-harness-plus.killmode.conf /etc/systemd/system/deepseek-harness-plus.service.d/killmode.conf && systemctl daemon-reload`。

### 模型体验

endpoint 模式下，每个被捕获的 Session 会收到一条普通用户消息，说明 Supervisor 重启了 DSH，要求模型检查持久化历史、当前 workspace 状态和工具结果，避免重复已完成的操作，若本会话存在目标则先把已暂停的目标重新置为执行，再完成剩余工作，并在没有剩余任务时回复“已完成”。Session Controller 通过正常的 `SessionController.prompt` 路径记录该消息。该固定指令会加入下一次请求并保留在后续历史中，直到 compaction 将其遮蔽；进程重启不会保留进程内缓存状态。auto-resume 模式下续跑消息由 session-auto-resume bundle 负责，不属于本软件包。

### 已知限制

- endpoint 模式下恢复提示词失败时 Supervisor 会报告失败，但不会自动重试。
- 每个 Supervisor 进程管理一个 runtime manifest 和一个 Web 端口。
- endpoint 模式下 Supervisor 只在恢复端点应答后才置 ready，因此选择 `endpoint` 却不挂载 Host 入口的 profile 永远不会就绪。

实现提取自 `SparkElf/deepseek-harness-plus` master 的 `d57a57795f25753a3ccf7d69fc25a34fa2e77d9e`。

## 接受的 profile 守卫

把 `runtime/profile-guard.mjs` 安装在可变 profile 之外的稳定路径，然后把它加为服务的 `ExecStartPre`。闭包校验的提升显式记录接受的 profile：

`dsh-plus-profile-guard accept --profile /path/to/profile --profile-link ~/.dsh/profiles/plus --manifest ~/.dsh/supervisor/runtime.json --state ~/.dsh/supervisor/accepted-profile.json`

每次 Supervisor 启动必须运行：

`node ~/.dsh/supervisor/profile-guard.mjs guard --state ~/.dsh/supervisor/accepted-profile.json`

守卫校验接受 profile 的完整 runtime 指纹。若更新器在没有新显式接受的情况下改了 profile 符号链接，它会在从可变 profile 导入任何代码之前，原子地恢复接受的符号链接及其无状态 runtime manifest。