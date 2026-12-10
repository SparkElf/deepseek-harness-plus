# 外部 AI 客户端接入万相 MCP

[English](mcp-external-integration.md) | 中文

万相（DataOps）以 Streamable HTTP 暴露三个统一 MCP server：只读知识库 server、问数 server、agent-scoped 工作区工具 server。任何外部 AI 客户端——Claude Desktop、Cursor、Codex 或自有平台——都连接同一套部署 URL；不存在需要发现的每工作区 URL。本指南覆盖三种凭据选项、对外接入设置面板、客户端配置、工具面、scope 规则、错误码与 token 生命周期。架构决策见[统一暴露设计稿](../../design/mcp-unified-exposure.zh.md)。

## 你需要准备

- 一个可经统一认证中心（证书或扫码登录）触达的万相账号。
- 你所在部署的 base URL（向管理员索取；示例用 `https://wanxiang.example.com`）。
- 一个支持 Streamable HTTP 的 MCP 客户端，或 mcp-remote 之类的 stdio 桥。
- 使用工作区工具 server 还需要：一个运行中的工作区（先打开一次 AI 工作台），以及团队版、内网团队版或警官版。

## 选择凭据（三选一）

### 选项 1：认证中心 token 直收（推荐）

把统一认证中心 token 直接作 Bearer。MCP 入口每请求经 SSO `/oauth2/userinfo` 端点代验（claims `jh`=警号 / `gmsfz`=身份证号 → 按身份证号 → 警号 → 用户名匹配账号；多命中拒绝），随后签一枚内部短 JWT，用完即弃。你无需手动换令牌，内部 JWT 也绝不会到达你手里。过期时向认证中心取新 token 继续调用；刷新后的 token 立即生效。MCP 路径只映射既有启用账号——不会自动建号。

### 选项 2：MCP API Key（长期）

在工作区**设置 → 对外接入**面板（见下文）签发一把绑定你账号的 key 作 Bearer。key 以 `wxmcp_` 开头；明文仅在签发时展示一次。key 可设过期时间、可随时撤销；撤销与过期立即拒绝新请求。适合无法经认证中心重新认证的长期服务端对服务端集成。

### 选项 3：换得的 DataOps JWT（仅调试）

到 `POST /api/auth/certlogin` 交换认证中心 token——与警官证书登录同一条链——用返回的 DataOps JWT 作 Bearer。此手动交换路径仅调试用；优先用选项 1。

1. 经统一认证中心（SSO 网关）以证书（PKI）或扫码登录获取认证中心 access token。token 携带身份 claims：`jh`（警号）、`gmsfz`（身份证号）、`username`。
2. 交换：

```sh
curl -sS -X POST "$BASE/api/auth/certlogin" \
  -H 'Content-Type: application/json' \
  -d '{"accessToken":"<auth-center token>","loginType":"pki"}'
```

3. 后端向 SSO `/oauth2/userinfo` 端点验证 token，按身份证号 → 警号 → 用户名匹配你的账号（多命中拒绝），必要时从警官目录补全/建号身份，然后签发 DataOps JWT。响应体为 `{"accessToken":"<DataOps JWT>","user":{...}}`；用 `accessToken` 作 Bearer。`loginType` 取 `pki` 或 `qrcode`；证书登录有速率限制。JWT 默认有效 7 天。

## 对外接入面板

工作区**设置 → 对外接入**页是对接方的自助入口：列出三个统一 URL 并带复制按钮、说明三种凭据选项、生成客户端配置 snippet（Cursor、Claude Desktop、通用）并一键复制、管理你的 MCP API Key（按名称与有效期签发——30/90/365 天或长期有效——列表展示脱敏行与过期/最近使用时间、撤销）。面板绝不把真实凭据嵌入复制的 snippet；`<credential>` 占位符由你自己替换。

## 配置你的客户端

通用形状=一个 URL + 一个 Authorization 头。Cursor 在 `mcp.json` 原生支持远程 server（Settings → Tools & MCP）；Bearer 用你选的凭据：

```json
{
  "mcpServers": {
    "wanxiang-knowledge": {
      "url": "https://wanxiang.example.com/api/ai/knowledge-mcp",
      "headers": { "Authorization": "Bearer <credential>" }
    },
    "wanxiang-data-query": {
      "url": "https://wanxiang.example.com/api/ai/data-query/mcp",
      "headers": { "Authorization": "Bearer <credential>" }
    },
    "wanxiang-agent": {
      "url": "https://wanxiang.example.com/api/ai/agent-tools-mcp",
      "headers": { "Authorization": "Bearer <credential>" }
    }
  }
}
```

Claude Desktop 原生连接 stdio server；接这些 HTTP 端点请在 `claude_desktop_config.json` 用 mcp-remote 桥：

```json
{
  "mcpServers": {
    "wanxiang-knowledge": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://wanxiang.example.com/api/ai/knowledge-mcp", "--header", "Authorization: Bearer <credential>"]
    }
  }
}
```

客户端配置形状依据各客户端公开文档（[Cursor MCP](https://cursor.com/docs/context/mcp)、[mcp-remote](https://github.com/geelen/mcp-remote)）；请按你安装的版本核对。把 host 替换为你所在部署的 base URL，凭据不要进共享仓库。

## 直接调用 server（curl）

知识库与问数 server 无状态：每条 POST 独立，不保留 session id。响应为 SSE 帧（`text/event-stream`）；请带 `Accept: application/json, text/event-stream`。先 initialize：

```sh
curl -sS -X POST "$BASE/api/ai/knowledge-mcp" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"my-client","version":"0.0.1"}}}'
```

然后调用工具：

```sh
curl -sS -X POST "$BASE/api/ai/knowledge-mcp" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"kb_search","arguments":{"query":"知识库","topK":5}}}'
```

这两个端点上 `GET` 与 `DELETE` 返回 HTTP 405 + JSON-RPC 错误 `-32000`（协议仅 POST）。

工作区工具 server 有状态：一条连接拥有一个 Agent。三步——initialize（记下响应头 `Mcp-Session-Id`）、列工具、调工具——完成后 DELETE 终止：

```sh
# 1. initialize; the response carries the Mcp-Session-Id header
curl -sS -D - -X POST "$BASE/api/ai/agent-tools-mcp" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"my-client","version":"0.0.1"}}}'

# 2. list the disclosed tools (send the session id on every later request)
curl -sS -X POST "$BASE/api/ai/agent-tools-mcp" \
  -H "Authorization: Bearer $TOKEN" -H "Mcp-Session-Id: $SESSION" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# 3. call a tool; 4. terminate the session when done
curl -sS -X POST "$BASE/api/ai/agent-tools-mcp" \
  -H "Authorization: Bearer $TOKEN" -H "Mcp-Session-Id: $SESSION" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"skill","arguments":{"name":"knowledge-base"}}}'
curl -sS -X DELETE "$BASE/api/ai/agent-tools-mcp" \
  -H "Authorization: Bearer $TOKEN" -H "Mcp-Session-Id: $SESSION"
```

带 session id 的 `GET` 打开独立 SSE 通知流（`list_changed` 经此到达）；非 initialize 请求缺 session id 一律 HTTP 400 拒绝。

## 知识库 MCP 工具

URL：`$BASE/api/ai/knowledge-mcp`。权限点：`kb:file:read`（对所有 DSH 角色开放；逐文档可见性仍由资源授权判定）。四件只读工具：

| 工具 | 输入 | 返回 |
|---|---|---|
| `kb_search` | `query`（必填）、`topK`（1–50，默认 10）、`scope`（可选） | chunk 命中，含稳定引用 token `kb://doc/<docId>/chunk/<key>`、路径、标题、snippet |
| `kb_outline` | `docId` | 单文档导航索引：摘要状态、目录、章节摘要（仅导航，绝不可作引用证据） |
| `kb_chunk_get` | `citation` token，或 `docId`+`chunkId` | 原始源 chunk：quote、标题、段落文本、PDF 页/框或表格锚点 |
| `kb_file_list` | `path`（可选，相对路径） | 你的权限过滤知识视图的一层目录；被拒行整行移除 |

### scope 规则

省略 `scope` 检索你的并集：已授权 global ∪ 本人 personal ∪ 所属部门。显式窄化接受 `personal`、`department`、`global`、`department/<code>`、`personal/<ownerId>`：

- `personal` 恒指你自己的个人知识库。
- `global` 需要管理员（level ≤ 2）；非管理员被拒。
- `department/<code>` 需要属于该部门子树；跨部门定向被拒。
- `personal/<ownerId>` 定向他人对非管理员被拒。
- 管理员通过定向闸门，但逐路径资源权限仍过滤每条结果；权限解析异常 fail-closed（拒绝）。

拒绝返回带 `KB_SCOPE_FORBIDDEN` 码的 `isError` 工具结果。

## 问数 MCP 工具

URL：`$BASE/api/ai/data-query/mcp`。权限点：AI agent 执行 + 数据资源读取。工具集按角色披露——以你账号的 `tools/list` 为准。分组（超管视角已实测）：

| 分组 | 工具 |
|---|---|
| 资源发现 | `search_resources`、`list_resources`、`describe_resource` |
| 查询指引 | `search_query_guidance`、`search_standard_queries`、`get_standard_query` |
| 执行 | `execute_sql`、`call_data_api`、`read_query_result`、`export_query_result` |
| 治理反馈 | `govern_metadata`、`submit_staging_feedback`、`list_staging_changes`；`decide_staging_change`（仅超管） |
| 目录管理 | `catalog_list_tree`、`catalog_create_node`、`catalog_rename_node`、`catalog_move_resource` |
| 工作流 | `workflow_query`、`workflow_definition`、`workflow_deployment`、`workflow_run_control` |
| SQL API 创作（具接口代理/资源管理权限的管理员） | `sql_api_list`、`sql_api_create`、`sql_api_update`、`sql_api_validate`、`sql_api_publish` |
| 浏览器桥（桥服务存在时） | `browser_bridge_status`、`browser_bridge_connect` |

写操作在工具描述中标明；治理拍板即使工具可见，执行时仍复核角色。

## 工作区会话工具

URL：`$BASE/api/ai/agent-tools-mcp`。权限点：AI agent 执行 + AI 工作区准入。server 把每条请求中继到你本人的工作区；目标由服务端按已认证身份解析，绝不取自客户端上送的任何内容。

- **一连接一 Agent。** `initialize` 在你的工作区以默认 preset 新建一个 Agent。连接的工具列表是该 Agent 的披露投影：先入口组，技能门控组解锁前隐藏。工具名即工作区原名；你的客户端会冠以 server 名前缀（如 `mcp__wanxiang-agent__kb_search`）。
- **技能解锁与 list_changed。** 调 `skill` 工具加载技能；服务内部会话的同一条事件链解锁该技能的工具组，server 经 SSE 流发送 `notifications/tools/list_changed`。忽略通知的客户端保持 initialize 时快照直到重连——客户端不自动刷新时，加载技能后请重新列工具。引用门控组在读取技能绑定的参考文件（带 `ref` 的 `skill`）时解锁。
- **调用走工作区执行路径。** 执行层门控、权限与审批不变：硬调被遮或不存在的工具在执行前回 `unknown tool` 错误结果。需要审批的调用等待 owner：具备 `elicitation` 能力的客户端直接收到审批表单；否则 owner 在工作区 Web UI 或经移动推送通知审批。审批超时拒绝（fail-closed）。
- **生命周期。** DELETE 终止会话；闲置会话默认 30 分钟后 dispose；在途调用先 settle 再释放 Agent。每次调用都落连接会话日志（turn、tool call、tool result），活动可从工作区会话历史重建。

## 错误与拒绝码

| 层 | 信号 | 含义 |
|---|---|---|
| HTTP 401 | `未提供登录凭证` / `登录凭证已注销` | 缺 Bearer，或 token 已撤销/无效 |
| HTTP 401 | 认证中心拒绝文案 | 每请求代验拒绝了 token：过期/无效（`TOKEN_REJECTED`）、网关不可达（`GATEWAY_UNAVAILABLE`）、身份未匹配到账号或多命中、账号停用——全部 fail-closed |
| HTTP 401 | `MCP API Key 无效/已撤销/已过期` | key 不存在、已撤销或已过期 |
| HTTP 403 | 权限文案 | 账号缺少该路由的权限点 |
| HTTP 400 | JSON-RPC `-32000` / `-32700` | 非 initialize 请求缺 session id，或请求体不可解析（agent-tools） |
| HTTP 404 | JSON-RPC `-32000` | session id 未知或已终止（agent-tools） |
| HTTP 405 | JSON-RPC `-32000` | 对仅 POST 的知识库/问数端点发 GET/DELETE |
| HTTP 409 | 工作区未运行文案 | 先打开一次 AI 工作台启动你的工作区再重试（agent-tools） |
| HTTP 502/503 | JSON-RPC `-32000` | 工作区网关不可达，或达到连接上限（agent-tools） |
| 工具结果 `isError` | `unknown tool` | 硬调被遮或不存在的工具；执行前拒绝（agent-tools） |
| 工具结果 `isError` | `KB_SCOPE_FORBIDDEN` | 显式 scope 定向被拒（跨部门、他人 personal、非管理员 global） |
| 工具结果 `isError` | `KB_CITATION_INVALID` / `KB_CHUNK_REF_REQUIRED` / `KB_PATH_INVALID` | 引用 token 形状错 / 缺 chunk 引用 / 路径不合法 |
| 工具结果 `isError` | `status: NOT_FOUND` | 文档或 chunk 不在索引中 |
| 工具结果 `isError` | `status: FAILED` + code | 问数执行失败；后端错误码原样透传 |

知识库与问数的每次工具调用落后端审计日志（事件 `ai.mcp.tool_call`，通道 tag `knowledge-mcp` / 问数），含拒绝；工作区工具调用落连接会话日志。

认证中心路径的 401 表示每请求代验拒绝了 token。刷新机制：向统一认证中心取新 token（证书/扫码重认证或认证中心自身刷新）后重试；DataOps 后端不自行刷新认证中心 token，也不要求你在此路径重跑 certlogin。OAuth 2.1 自动刷新是后续评估项，不属于本面。

## token 过期、刷新与撤销

- 选项 1：认证中心 token 短时效；过期向认证中心重新获取。每请求代验，刷新后的 token 立即生效。
- 选项 2：MCP API Key 存活至过期或撤销。在对外接入面板撤销（或以平台凭据 `DELETE /api/ai/mcp-keys/<id>`）；已撤销/已过期 key 的新请求立即被拒。在途工作区调用不因撤销中断，与下方 sessionless 合同一致。
- 选项 3（调试）：DataOps JWT 默认 7 天过期；过期重走 certlogin 交换。带 Bearer 调 `POST /api/auth/logout` 撤销 token；已撤销 token 的新请求立即被拒（HTTP 401）。
- 三条 MCP 路由均 sessionless：浏览器会话闲置或到期不中断正在执行的 agent 工作，但签名、过期、撤销、权限仍逐请求校验。
- 管理员停用账号后，新请求立即被拒。

## 安全边界

- 一切拒绝 fail-closed：不回退匿名、不自签凭据、不从客户端上送的头推断身份。工作区目标由服务端按已认证 principal 解析，一个账号的凭据永远到不了另一个账号的工作区。
- 披露是 token 经济层，不是安全边界：执行层对每次调用强制权限与审批，包括点名被遮工具的调用。
- 外部模型的参数跨 wire 边界，执行前经工具自身 schema 校验。
- 警官部署的 mTLS 传输加固是后续评估项；证书登录已走同一认证中心链。

## 核证说明

路由、守卫、scope 规则、错误码与响应形状已对照后端源码并在本地开发后端只读实测（initialize、tools/list、kb_search、401/405 负例）。认证中心代验经 `DATAOPS_SSO_USERINFO_BASE_URL` 注入 mock SSO userinfo 端点做全链测试（claims 映射、多命中拒绝、失效 token、网关不可达、停用账号）；工作区 server 以真 MCP client 经 Streamable HTTP 测试（披露投影、技能解锁与 list_changed、被遮工具拒绝、审批 elicitation、DELETE/idle 释放）。非管理员 scope 拒绝为源码核证（kb-scope-policy）；对生产认证中心的实测确认归部署对接方。