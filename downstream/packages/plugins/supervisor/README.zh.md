# @sparkelf/dsh-plugin-supervisor

[English](README.md) | 中文

该软件包把两个进程角色放在同一个 npm 发布中：Host Cordis 插件公开当前运行中的顶层 Session 集合并接收恢复提示词，独立 Node Supervisor 则根据显式 manifest 启动、停止、构建和重启一个 Plus Web runtime。受控重启会在关闭前捕获运行中的 Session，并在替代 runtime 开始监听后为每个 Session 排入一条恢复消息。

### 使用

Plus profile 挂载本软件包的 Host 入口，并提供 `dsh-plus-supervisor` 可执行文件。Supervisor 读取以下 manifest：

```json
{
  "dshHome": "/root/.dsh",
  "port": 3080,
  "supervisorPort": 3082,
  "socketPath": "/root/.dsh/supervisor/runtime.sock",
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

使用 `dsh-plus-supervisor --manifest <path>` 启动 Supervisor。同一可执行文件还接受放在 `--manifest` 前的 `status`、`start`、`stop`、`restart` 和 `rebuild-and-restart`。进度页监听配置的 `supervisorPort`，展示 process、build、capture 和 recovery 阶段。

一次重启依次执行：可选构建、捕获当前运行中的顶层 Session ID、停止旧进程、启动配置的命令、等待 Web 端口，然后排入恢复提示词。普通启动、停止、进程崩溃和网络重连不会发送恢复消息。

### 模型体验

每个被捕获的 Session 会收到一条普通用户消息，说明 Supervisor 重启了 DSH，要求模型检查持久化历史、当前 workspace 状态和工具结果，避免重复已完成的操作，若本会话存在目标则先把已暂停的目标重新置为执行，再完成剩余工作，并在没有剩余任务时回复“已完成”。Session Controller 通过正常的 `SessionController.prompt` 路径记录该消息。该固定指令会加入下一次请求并保留在后续历史中，直到 compaction 将其遮蔽；进程重启不会保留进程内缓存状态。

### 已知限制

- 恢复提示词失败时 Supervisor 会报告失败，但不会自动重试。
- 每个 Supervisor 进程管理一个 runtime manifest 和一个 Web 端口。

实现提取自 `SparkElf/deepseek-harness-plus` master 的 `d57a57795f25753a3ccf7d69fc25a34fa2e77d9e`。

## 接受的 profile 守卫

把 `runtime/profile-guard.mjs` 安装在可变 profile 之外的稳定路径，然后把它加为服务的 `ExecStartPre`。闭包校验的提升显式记录接受的 profile：

`dsh-plus-profile-guard accept --profile /path/to/profile --profile-link ~/.dsh/profiles/plus --manifest ~/.dsh/supervisor/runtime.json --state ~/.dsh/supervisor/accepted-profile.json`

每次 Supervisor 启动必须运行：

`node ~/.dsh/supervisor/profile-guard.mjs guard --state ~/.dsh/supervisor/accepted-profile.json`

守卫校验接受 profile 的完整 runtime 指纹。若更新器在没有新显式接受的情况下改了 profile 符号链接，它会在从可变 profile 导入任何代码之前，原子地恢复接受的符号链接及其无状态 runtime manifest。
