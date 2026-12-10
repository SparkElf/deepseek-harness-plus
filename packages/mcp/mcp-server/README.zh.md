---
description: "面向把 workspace 工具经平台统一 MCP 入口暴露给外部 AI 客户端的部署的 agent-scoped MCP server。"
kind: "package-reference"
---

# @deepseek-ai/dsh-mcp-server

[English](README.md) | 中文

## Summary

`dsh-mcp-server` 以 Streamable HTTP 在 `/agent-tools-mcp` 把一个工作区的工具暴露给外部 MCP 客户端。每条连接拥有一个新建 Agent：`tools/list` 是该 Agent scope 的 B' 披露投影（`ctx.tools.getAll` 经内部模型面同一 `projectToolSchema`），技能解锁触发 `tools/change` 并以去抖后的 `notifications/tools/list_changed` 到达客户端，`tools/call` 走 `ctx.tools.execute`，执行层门控、审批与会话日志保持唯一执法路径。DELETE、idle 期限或插件卸载 dispose 该 Agent；披露掩码经其 scope effect 释放。路由要求已认证 Peer，位于 DataOps 统一入口（`ai/agent-tools-mcp`）之后——入口鉴权调用者并中继帧；本插件绝不自行发布每工作区 endpoint。个人版不挂载。

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

团队版、内网团队版与警官版 bundle 以默认策略挂载本插件。外部客户端连接平台统一 URL，绝不直连工作区端口：

```json
{
  "mcpServers": {
    "wanxiang-agent": {
      "url": "https://<dataops-host>/api/ai/agent-tools-mcp",
      "headers": { "Authorization": "Bearer <credential>" }
    }
  }
}
```

凭据选项、客户端 snippet 与错误码由外部对接指南拥有：[docs/user/guide/mcp-external-integration.zh.md](../../../docs/user/guide/mcp-external-integration.zh.md)。

### Configuration

| 字段 | 默认 | 含义 |
|---|---|---|
| `cwd` | 进程工作目录 | 每条连接 Session 记录的绝对工作目录；相对路径在加载时失败。 |
| `idleTimeoutMs` | `1800000` | 会话最后一条请求后的 idle 期限；dispose 取消在途调用并等待其 settle。 |
| `listChangedDebounceMs` | `100` | 把技能解锁突发合并为一条 `list_changed` 通知。 |
| `maxConnections` | `8` | 并发连接上限；超限的 initialize 回 HTTP 503。 |
| `allowlist` | 未设置 | 与披露投影交集的继承工具 allow 掩码（只收窄）；命名了无继承注册提供的工具时连接 setup 失败。 |

<a id="understand-the-implementation"></a>
## Understand the implementation

- **连接生命周期。** `initialize` 以 profile 默认 preset 新建一个 Agent；`agent/created` 在首次列工具前装好披露掩码。transport 的 session id 寻址该 Agent。每次调用以一个 turn 落日志（`turn/start` → `tool/call` → `tool/result` → `turn/end`），并作为 Agent 的 maintenance activity 运行，dispose 会取消并等待其 settle。
- **投影单源。** 列表读取 Agent scope 解析出的注册；插件绝不复制披露状态或自行过滤工具。硬调被遮或不存在的名字在执行前回 `unknown tool` 错误结果——schema 省略不是强制，执行拒绝才是。
- **审批。** 客户端声明了 `elicitation` 且每个问题都提供选项标签时，审批问题经 form elicitation 转发给外部客户端；否则委托 owner 既有 interaction 链（Web 审批及其驱动的移动推送）。超时在该链中保持 fail-closed。
- **信任边界。** 路由要求工作区已认证 Peer；DataOps 中继鉴权外部调用者（认证中心 token 每请求代验或用户绑定 MCP API Key）并以工作区 managed 路由凭据转发。连接 Agent 以工作区 owner 身份行事，中继的服务端路由保证 owner 即映射所得调用者。

<a id="model-experience"></a>
## Model Experience

外部模型看到连接 Agent 的已披露工具 schema——先入口组，解锁后技能门控组——与同一披露状态下内部会话所见一致。`list_changed` 提示其重新列工具；忽略通知的客户端保持 initialize 时快照直到重连。工具结果保持模型面文本渲染；图像以 inline Base64 块到达；其他块类型如实标注省略。

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- `full` 暴露（绕过披露投影）未实现：协调器对每个新建 Agent 装默认掩码，本插件不改协调器。allowlist 收窄是受支持的定制；full 暴露留统一暴露设计 M3 评估。
- stdio 本地开发态传输与 attach 既有会话未实现（设计中分别为 M1 可选 / M3 评估）。
- 无 `elicitation` 能力的客户端经 owner 的 Web/移动链审批；外部调用等待该审批。
- MCP SDK 用 `@modelcontextprotocol/sdk`（Streamable HTTP server transport 线）；拆分的 `@modelcontextprotocol/server` 2.x 在钉住版本下不提供 node HTTP server transport。