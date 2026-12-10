# 外部 AI 客户端接入万相 MCP

[English](mcp-external-integration.md) | 中文

万相（DataOps）以 Streamable HTTP 暴露两个统一 MCP server：只读知识库 server 与问数 server。任何外部 AI 客户端——Claude Desktop、Cursor、Codex 或自有平台——都连接同一套部署 URL；不存在需要发现的每工作区 URL。本指南覆盖三种凭据选项、客户端配置、工具面、scope 规则、错误码与 token 生命周期。agent-scoped 会话工具暴露层与认证中心 token 直收是另案送审设计（[设计稿](../../design/mcp-unified-exposure.zh.md)）；下文各节标明今日已实现与待实施设计。

## 你需要准备

- 一个可经统一认证中心（证书或扫码登录）触达的万相账号。
- 你所在部署的 base URL（向管理员索取；示例用 `https://wanxiang.example.com`）。
- 一个支持 Streamable HTTP 的 MCP 客户端，或 mcp-remote 之类的 stdio 桥。

## 选择凭据（三选一）

### 选项 1：认证中心 token 直收（推荐；设计，M1 待实施）

第一版设计让 MCP 入口直收统一认证中心 token 作 Bearer：AuthGuard external-token 路径每请求经现成 verifyExternalAccessToken 链代验（SSO `/oauth2/userinfo`，claims `jh`=警号 / `gmsfz`=身份证号 → 账号匹配），服务端内部签短 JWT 用完即弃。你无需手动换令牌；过期时向认证中心取新 token 继续调用。该受理路径今日尚未在 MCP 路由实现——AuthGuard 目前只受理 DataOps JWT（选项 3）；每请求代验先例存在于资源 SDK 路由（`x-dataops-external-token`）。

### 选项 2：API Key（长期选项）

平台应用级 `x-api-key` 面今日存在于资源 SDK 路由：SDK gateway 验应用 key，用户身份走二次鉴权链（严格模式只接受外部统一认证 token）。设计把同一面扩展到 MCP 入口，作为服务端对服务端集成的长期选项；MCP 受理待实施。

### 选项 3：换得的 DataOps JWT（今日已实现；仅调试用）

到 `POST /api/auth/certlogin` 交换认证中心 token——与警官证书登录同一条链——用返回的 DataOps JWT 作 Bearer。按用户裁定，此手动交换路径仅调试用；选项 1 落地后优先用选项 1。

1. 经统一认证中心（SSO 网关）以证书（PKI）或扫码登录获取认证中心 access token。token 携带身份 claims：`jh`（警号）、`gmsfz`（身份证号）、`username`。
2. 交换：

```sh
curl -sS -X POST "$BASE/api/auth/certlogin" \
  -H 'Content-Type: application/json' \
  -d '{"accessToken":"<auth-center token>","loginType":"pki"}'
```

3. 后端向 SSO `/oauth2/userinfo` 端点验证 token，按身份证号 → 警号 → 用户名匹配你的账号（多命中拒绝），必要时从警官目录补全/建号身份，然后签发 DataOps JWT。响应体为 `{"accessToken":"<DataOps JWT>","user":{...}}`；用 `accessToken` 作 Bearer。`loginType` 取 `pki` 或 `qrcode`；证书登录有速率限制。JWT 默认有效 7 天。

## 配置你的客户端

通用形状=一个 URL + 一个 Authorization 头。Cursor 在 `mcp.json` 原生支持远程 server（Settings → Tools & MCP）；Bearer 用你选的凭据（选项 1 认证中心 token 待实现，今日用选项 3 JWT）：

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

两个 server 都无状态：每条 POST 独立，不保留 session id。响应为 SSE 帧（`text/event-stream`）；请带 `Accept: application/json, text/event-stream`。先 initialize（示例用已实现的选项 3 JWT）：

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

`GET` 与 `DELETE` 返回 HTTP 405 + JSON-RPC 错误 `-32000`（协议仅 POST）。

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

## 错误与拒绝码

| 层 | 信号 | 含义 |
|---|---|---|
| HTTP 401 | `未提供登录凭证` / `登录凭证已注销` | 缺 Bearer，或 token 已撤销/无效 |
| HTTP 401 | 账号未启用文案 | 账号被停用；联系管理员 |
| HTTP 403 | 权限文案 | 账号缺少该路由的权限点 |
| HTTP 405 | JSON-RPC `-32000` | 对仅 POST 的 MCP 端点发 GET/DELETE |
| 工具结果 `isError` | `KB_SCOPE_FORBIDDEN` | 显式 scope 定向被拒（跨部门、他人 personal、非管理员 global） |
| 工具结果 `isError` | `KB_CITATION_INVALID` / `KB_CHUNK_REF_REQUIRED` / `KB_PATH_INVALID` | 引用 token 形状错 / 缺 chunk 引用 / 路径不合法 |
| 工具结果 `isError` | `status: NOT_FOUND` | 文档或 chunk 不在索引中 |
| 工具结果 `isError` | `status: FAILED` + code | 问数执行失败；后端错误码原样透传 |

每次工具调用都落后端审计日志（事件 `ai.mcp.tool_call`，通道 tag `knowledge-mcp` / 问数），含拒绝。

认证中心路径（选项 1，落地后）的 401 表示每请求代验拒绝了 token：过期/无效（`TOKEN_REJECTED`）或认证中心网关不可达（`GATEWAY_UNAVAILABLE`）——都 fail-closed。刷新机制：向统一认证中心取新 token（证书/扫码重认证或认证中心自身刷新）后重试；DataOps 后端不自行刷新认证中心 token，也不要求你在此路径重跑 certlogin。

## token 过期、刷新与撤销

- 选项 1（设计）：认证中心 token 短时效（后端以 1 小时硬 TTL 存储供复核）；过期向认证中心重新获取。每请求代验，刷新后的 token 立即生效。
- 选项 3（调试）：DataOps JWT 默认 7 天过期；过期重走 certlogin 交换。带 Bearer 调 `POST /api/auth/logout` 撤销 token；已撤销 token 的新请求立即被拒（HTTP 401）。
- 两条 MCP 路由均 sessionless：浏览器会话闲置或到期不中断正在执行的 agent 工作，但签名、过期、撤销、权限仍逐请求校验。
- 管理员停用账号后，新请求立即被拒。

## 核证说明

路由、守卫、scope 规则、错误码与响应形状已对照后端源码并在本地开发后端只读实测（initialize、tools/list、kb_search、401/405 负例；admin 账号，选项 3 路径）。certlogin 交换需要内网 SSO 网关，仅源码核证；对接方在自己的部署上实测。选项 1 直收与选项 2 MCP 受理是设计断言（每请求代验先例已源码核证 sdk-secondary-auth.service.ts）；认证中心验 token 测试经 DATAOPS_SSO_USERINFO_BASE_URL 注入 mock SSO userinfo 端点。非管理员 scope 拒绝为源码核证（kb-scope-policy）；实测确认归部署对接方。
