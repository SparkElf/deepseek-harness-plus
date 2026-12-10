# 外部 AI 客户端接入万相 MCP

[English](mcp-external-integration.md) | 中文

万相（DataOps）以 Streamable HTTP 暴露两个统一 MCP server：只读知识库 server 与问数 server。任何外部 AI 客户端——Claude Desktop、Cursor、Codex 或自有平台——都用同一条凭据链连接同一套部署 URL；不存在需要发现的每工作区 URL。本指南覆盖 token 获取、客户端配置、工具面、scope 规则、错误码与 token 生命周期，只描述已实现行为。agent-scoped 会话工具暴露层是另案送审设计（[设计稿](../../design/mcp-unified-exposure.zh.md)）。

## 你需要准备

- 一个可经统一认证中心（证书或扫码登录）触达的万相账号。
- 你所在部署的 base URL（向管理员索取；示例用 `https://wanxiang.example.com`）。
- 一个支持 Streamable HTTP 的 MCP 客户端，或 mcp-remote 之类的 stdio 桥。

## 获取 token：认证中心链

MCP 端点受理 DataOps JWT 作为 Bearer。获取方式是把统一认证中心 token 经证书登录端点交换——与警官证书登录同一条链：

1. 经统一认证中心（SSO 网关）以证书（PKI）或扫码登录获取认证中心 access token。token 携带身份 claims：`jh`（警号）、`gmsfz`（身份证号）、`username`。
2. 到 `POST /api/auth/certlogin` 交换：

```sh
curl -sS -X POST "$BASE/api/auth/certlogin" \
  -H 'Content-Type: application/json' \
  -d '{"accessToken":"<auth-center token>","loginType":"pki"}'
```

3. 后端向 SSO `/oauth2/userinfo` 端点验证 token，按身份证号 → 警号 → 用户名匹配你的账号（多命中拒绝），必要时从警官目录补全/建号身份，然后签发 DataOps JWT。响应体为 `{"accessToken":"<DataOps JWT>","user":{...}}`；下文用 `accessToken` 作 Bearer。`loginType` 取 `pki` 或 `qrcode`；证书登录有速率限制。

认证中心原始 token 不被 MCP 端点直接受理——交换是唯一路径。DataOps JWT 默认有效 7 天；认证中心 token 本身短时效（后端以 1 小时硬 TTL 存储供复核）。

## 配置你的客户端

通用形状=一个 URL + 一个 Authorization 头。Cursor 在 `mcp.json` 原生支持远程 server（Settings → Tools & MCP）：

```json
{
  "mcpServers": {
    "wanxiang-knowledge": {
      "url": "https://wanxiang.example.com/api/ai/knowledge-mcp",
      "headers": { "Authorization": "Bearer <DataOps JWT>" }
    },
    "wanxiang-data-query": {
      "url": "https://wanxiang.example.com/api/ai/data-query/mcp",
      "headers": { "Authorization": "Bearer <DataOps JWT>" }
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
      "args": ["-y", "mcp-remote", "https://wanxiang.example.com/api/ai/knowledge-mcp", "--header", "Authorization: Bearer <DataOps JWT>"]
    }
  }
}
```

客户端配置形状依据各客户端公开文档（[Cursor MCP](https://cursor.com/docs/context/mcp)、[mcp-remote](https://github.com/geelen/mcp-remote)）；请按你安装的版本核对。把 host 替换为你所在部署的 base URL，JWT 不要进共享仓库。

## 直接调用 server（curl）

两个 server 都无状态：每条 POST 独立，不保留 session id。响应为 SSE 帧（`text/event-stream`）；请带 `Accept: application/json, text/event-stream`。先 initialize：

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

## token 过期与撤销

- DataOps JWT 默认 7 天过期。过期后取新的认证中心 token，重走 certlogin 交换。
- 带 Bearer 调 `POST /api/auth/logout` 撤销 token；已撤销 token 的新请求立即被拒（HTTP 401）。
- 两条 MCP 路由均 sessionless：浏览器会话闲置或到期不中断正在执行的 agent 工作，但签名、过期、撤销、权限仍逐请求校验。
- 管理员停用账号后，新请求立即被拒。

## 核证说明

路由、守卫、scope 规则、错误码与响应形状已对照后端源码并在本地开发后端只读实测（initialize、tools/list、kb_search、401/405 负例；admin 账号）。certlogin 交换需要内网 SSO 网关，仅源码核证；对接方在自己的部署上实测。非管理员 scope 拒绝为源码核证（kb-scope-policy）；实测确认归部署对接方。
