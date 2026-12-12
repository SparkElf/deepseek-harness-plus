# Agent Note：统一入口之后的 agent-scoped MCP 暴露

Status: implemented

[English](2026-12-11-mcp-agent-scoped-exposure.md) | 中文

## Problem

外部 AI 客户端需要工作区的会话工具，既不需要发现每工作区 endpoint，也不需要第二套披露或授权逻辑。统一暴露设计（[设计稿](../../../../docs/design/mcp-unified-exposure.zh.md)）定下形态：每种能力一个后端 URL、直收认证中心 token、每条 MCP 连接一个新建 Agent，其 B' 披露投影即工具列表。

## Decision

- `packages/plus/mcp-server` 在工作区 web server 上以有状态 Streamable HTTP 提供 `/agent-tools-mcp`：session id 寻址一个以默认 preset 新建的 Agent。DataOps 中继（`ai/agent-tools-mcp`）保持无状态——鉴权调用者（认证中心 token 代验或用户绑定 MCP API Key）、服务端解析调用者本人的工作区、以 managed 路由凭据转发帧。KB 与问数 server 保持无状态仅 POST 合同。
- 列表经内部模型面同一 `projectToolSchema` 读 `ctx.tools.getAll(agent)`；插件绝不复制披露状态。硬调被遮或不存在的名字在执行前拒绝。`tools/change` 以去抖后的 `notifications/tools/list_changed` 到达客户端；无通知流的客户端保持 initialize 时快照。
- 每次调用作为 Agent 的 maintenance activity 走 `ctx.tools.execute`，并以一个 turn 落日志（`turn/start`、`tool/call`、`tool/result`、`turn/end`），外部活动可从会话日志重建。DELETE、idle 期限与插件卸载 dispose Agent；披露掩码经其 scope effect 释放。
- 审批走既有 interaction 链：具备 elicitation 能力的客户端收到审批表单；否则由 owner 的 Web/移动链决定，超时保持 fail-closed。
- MCP API Key 是用户绑定凭据（`mcp_api_keys`：sha256 哈希、展示前缀、可选过期、撤销、最近使用）。应用级 `x-api-key` 资源 SDK 链不变，也不被 MCP 入口受理。`dataops-managed` 的对外接入设置面板经门户的本人边界端点拥有签发、列表与撤销。
- `allowlist` 以与披露投影交集收窄继承工具；空列表不施加掩码。`full` 暴露未实现：协调器对每个新建 Agent 装默认掩码，插件不改协调器。
- transport 与协议 server 来自 `@modelcontextprotocol/sdk`（Streamable HTTP server transport 线）；拆分的 `@modelcontextprotocol/server` 2.x 在钉住版本下不提供 node HTTP server transport。

## Alternatives considered

**无状态 agent-tools 入口（照搬 KB 骨架）。** 拒绝：一连接一 Agent 必须跨请求存续，才能承载技能解锁状态、审批等待与释放；每请求新建 Agent 承载不了。

**MCP 入口受理应用级 x-api-key。** 第一版拒绝：应用凭据无过期字段且由管理员管理，而面板合同是按用户签发/过期/撤销。用户绑定 key 复用 SDK 凭据的哈希+前缀形状，不动应用链。

**MCP server 内第二套披露过滤。** 被设计的单源规则拒绝；server 是 tools 服务之上的薄适配器。

## Consequences

外部客户端获得与内部会话相同的渐进披露：外部模型上下文只带入口组而非全量工具，解锁事件链、执行门控、审批与释放保持单一 owner。代价是每连接一个 Agent 与会话，由 idle 期限与连接上限约束；忽略 `list_changed` 的客户端保持旧快照直到重连；有状态会话要求中继透传协议头且调用者工作区在运行。用户绑定 key 增加一个凭据面，以仅存哈希、明文一次性展示、过期与即时撤销缓解。

## Verification

`packages/plus/mcp-server/tests/composition.spec.ts` 启动真实 Loader 组合并以真 MCP client 经 Streamable HTTP 驱动：投影单源、被遮工具拒绝、真 skill 链与 `list_changed`（含引用门控组）、审批 elicitation 批准/拒绝、DELETE 与 idle 释放、连接上限、allowlist 收窄、卸载释放、无凭据拒绝。后端测试覆盖守卫外部路径、mock SSO 映射链（`DATAOPS_SSO_USERINFO_BASE_URL`）、key 生命周期与中继头/流/隔离行为。