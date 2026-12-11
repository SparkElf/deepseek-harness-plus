# Connect an external AI client to Wanxiang MCP

English | [中文](mcp-external-integration.zh.md)

Wanxiang (DataOps) exposes three unified MCP servers over Streamable HTTP: a read-only knowledge-base server, a data-query server, and an agent-scoped workspace-tool server. Every external AI client — Claude Desktop, Cursor, Codex, or your own platform — connects to the same deployment URLs; there are no per-workspace URLs to discover. This guide covers the three credential options, the External Access settings panel, client configuration, the tool surface, scope rules, error codes, and token lifecycle. The architecture decisions live in the [unified-exposure design](../../design/mcp-unified-exposure.md).

## What you need

- A Wanxiang account reachable through the unified auth center (certificate or QR login).
- Your deployment's base URL (ask your administrator; examples use `https://wanxiang.example.com`).
- An MCP client that speaks Streamable HTTP, or a stdio bridge such as mcp-remote.
- For the workspace-tool server: a running workspace (open the AI workbench once) and the team, intranet-team, or police edition.

## Choose a credential (three options)

### Option 1: the auth-center token directly (recommended)

Use the unified auth-center token as the Bearer directly. The MCP entry proxy-verifies it on every request through the SSO `/oauth2/userinfo` endpoint (claims `jh`=police number / `gmsfz`=ID number → account match by ID number → police number → username; a multi-match is refused), then signs an internal short-lived JWT that is discarded after the request. You never exchange tokens by hand and the internal JWT never reaches you. On expiry, obtain a fresh token from the auth center and keep calling; a refreshed token takes effect immediately. The MCP path maps existing enabled accounts only — it does not provision accounts.

### Option 2: MCP API Key (long-lived)

Issue a user-bound key in the workspace's **Settings → External Access** panel (see below) and use it as the Bearer. The key starts with `wxmcp_`; the plaintext is shown once at issuance. Keys carry an optional expiry and can be revoked at any time; revocation and expiry refuse new requests immediately. Use this option for long-running server-to-server integrations that cannot re-authenticate through the auth center.

### Option 3: exchanged DataOps JWT (debug-only)

Exchange an auth-center token at `POST /api/auth/certlogin` — the same chain the police certificate login uses — and use the returned DataOps JWT as the Bearer. This manual-exchange path is debug-only; prefer Option 1.

1. Obtain an auth-center access token from the unified auth center (SSO gateway) via certificate (PKI) or QR login. The token carries identity claims: `jh` (police number), `gmsfz` (ID number), `username`.
2. Exchange it:

```sh
curl -sS -X POST "$BASE/api/auth/certlogin" \
  -H 'Content-Type: application/json' \
  -d '{"accessToken":"<auth-center token>","loginType":"pki"}'
```

3. The backend validates the token against the SSO `/oauth2/userinfo` endpoint, matches your account by ID number → police number → username (a multi-match is refused), enriches or provisions identity from the police directory when needed, and issues a DataOps JWT. The response body is `{"accessToken":"<DataOps JWT>","user":{...}}`; use `accessToken` as the Bearer. `loginType` is `pki` or `qrcode`; certificate-login rate limiting applies. The JWT is valid for 7 days by default.

## The External Access panel

The workspace's **Settings → External Access** page is the self-service entry for integrators: it lists the three unified URLs with copy buttons, explains the three credential options, generates client configuration snippets (Cursor, Claude Desktop, generic) with one-click copy, and manages your MCP API keys (issue with a name and lifetime — 30/90/365 days or no expiry — list masked rows with expiry and last-use times, revoke). The panel never embeds a real credential into copied snippets; replace the `<credential>` placeholder yourself.

## Configure your client

The generic shape is one URL plus an Authorization header. Cursor supports remote servers natively in `mcp.json` (Settings → Tools & MCP); the Bearer is your chosen credential:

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

Claude Desktop connects stdio servers natively; for these HTTP endpoints use the mcp-remote bridge in `claude_desktop_config.json`:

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

Client config shapes follow each client's public documentation ([Cursor MCP](https://cursor.com/docs/context/mcp), [mcp-remote](https://github.com/geelen/mcp-remote)); verify against your installed version. Replace the host with your deployment's base URL, and keep credentials out of shared repositories.

## Call the servers directly (curl)

The knowledge and data-query servers are stateless: each POST is independent and no session id is kept. Responses are SSE-framed (`text/event-stream`); send `Accept: application/json, text/event-stream`. Initialize first:

```sh
curl -sS -X POST "$BASE/api/ai/knowledge-mcp" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"my-client","version":"0.0.1"}}}'
```

Then call a tool:

```sh
curl -sS -X POST "$BASE/api/ai/knowledge-mcp" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"kb_search","arguments":{"query":"知识库","topK":5}}}'
```

On these two endpoints `GET` and `DELETE` return HTTP 405 with JSON-RPC error `-32000` (the protocol is POST-only).

The workspace-tool server is stateful: one connection owns one Agent. Three steps — initialize (capture the `Mcp-Session-Id` response header), list, call — then DELETE to terminate:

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

A `GET` with the session id opens the standalone SSE notification stream (`list_changed` arrives there); a request without a session id is refused with HTTP 400 unless it is an initialize.

## Knowledge MCP tools

URL: `$BASE/api/ai/knowledge-mcp`. Permission point: `kb:file:read` (open to all DSH roles; per-document visibility is still decided by resource authorization). Four read-only tools:

| Tool | Input | Returns |
|---|---|---|
| `kb_search` | `query` (required), `topK` (1–50, default 10), `scope` (optional) | chunk hits with stable citation tokens `kb://doc/<docId>/chunk/<key>`, paths, headings, snippets |
| `kb_outline` | `docId` | one document's navigation index: summary status, TOC, section summaries (navigation only, never citable) |
| `kb_chunk_get` | `citation` token, or `docId`+`chunkId` | the original source chunk: quote, heading, paragraph text, PDF page/boxes or spreadsheet anchors |
| `kb_file_list` | `path` (optional, relative) | one directory level of your permission-filtered knowledge view; denied rows are removed entirely |

### scope rules

Omitted `scope` searches your union: granted global ∪ your personal ∪ your departments. Explicit narrowing accepts `personal`, `department`, `global`, `department/<code>`, `personal/<ownerId>`:

- `personal` always means your own personal knowledge base.
- `global` requires admin (level ≤ 2); non-admins are refused.
- `department/<code>` requires membership in that department subtree; cross-department targeting is refused.
- `personal/<ownerId>` targeting another person is refused for non-admins.
- Admins pass the targeting gate, but per-path resource permissions still filter every result; permission-resolution exceptions fail closed (denied).

Refusals return an `isError` tool result with code `KB_SCOPE_FORBIDDEN`.

## Data-query MCP tools

URL: `$BASE/api/ai/data-query/mcp`. Permission points: AI agent execute + data resource read. The tool set is role-gated — `tools/list` is authoritative for your account. Groups (super-admin view verified live):

| Group | Tools |
|---|---|
| Resource discovery | `search_resources`, `list_resources`, `describe_resource` |
| Query guidance | `search_query_guidance`, `search_standard_queries`, `get_standard_query` |
| Execution | `execute_sql`, `call_data_api`, `read_query_result`, `export_query_result` |
| Governance feedback | `govern_metadata`, `submit_staging_feedback`, `list_staging_changes`; `decide_staging_change` (super admin only) |
| Catalog management | `catalog_list_tree`, `catalog_create_node`, `catalog_rename_node`, `catalog_move_resource` |
| Workflow | `workflow_query`, `workflow_definition`, `workflow_deployment`, `workflow_run_control` |
| SQL API authoring (admins with interface-proxy/resource management) | `sql_api_list`, `sql_api_create`, `sql_api_update`, `sql_api_validate`, `sql_api_publish` |
| Browser bridge (when the bridge service is present) | `browser_bridge_status`, `browser_bridge_connect` |

Write operations are labeled in their tool descriptions; governance decisions re-check roles at execution even when the tool is visible.

## Workspace agent tools

URL: `$BASE/api/ai/agent-tools-mcp`. Permission points: AI agent execute + AI workspace access. The server relays each request to your own workspace; the target is resolved server-side from the authenticated identity, never from anything the client sends.

- **One connection, one Agent.** `initialize` creates a fresh Agent in your workspace with the default preset. The connection's tool list is the Agent's disclosure projection: entry groups first, skill-gated groups hidden until unlocked. Tool names are the workspace's own names; your client prefixes them with the server name (for example `mcp__wanxiang-agent__kb_search`).
- **Skill unlock and list_changed.** Call the `skill` tool to load a skill; the same event chain that serves internal sessions unlocks the skill's tool groups and the server sends `notifications/tools/list_changed` on the SSE stream. Clients that ignore the notification keep the initialize-time snapshot until they reconnect — re-list after loading a skill if your client does not refresh automatically. Reference-gated groups unlock when the skill's bound reference file is read (`skill` with `ref`).
- **Calls run the workspace's execution path.** Execute-layer gating, permissions, and approval are unchanged: a masked or unknown tool called directly returns an `unknown tool` error result before execution. A call that needs approval waits for the owner: clients with the `elicitation` capability receive the approval form directly; otherwise the owner approves in the workspace Web UI or through the mobile push notification. Approval timeout is refused (fail-closed).
- **Lifecycle.** DELETE terminates the session; an idle session is disposed after 30 minutes by default; in-flight calls settle before the Agent is released. Every call is logged to the connection's session (turn, tool call, tool result), so activity is reconstructable from the workspace's session history.

## Errors and refusal codes

| Layer | Signal | Meaning |
|---|---|---|
| HTTP 401 | `未提供登录凭证` (no credential) / `登录凭证已注销` (credential revoked) | missing Bearer, or revoked/invalid token |
| HTTP 401 | auth-center refusal message | per-request proxy verification refused the token: expired/invalid (`TOKEN_REJECTED`), gateway unreachable (`GATEWAY_UNAVAILABLE`), identity matched no account or multiple accounts, or the account is disabled — all fail closed |
| HTTP 401 | `MCP API Key 无效/已撤销/已过期` | the key is unknown, revoked, or expired |
| HTTP 403 | permission message | the account lacks the route's permission points |
| HTTP 400 | JSON-RPC `-32000` / `-32700` | missing session id on a non-initialize request, or an unparseable body (agent-tools) |
| HTTP 404 | JSON-RPC `-32000` | unknown or terminated session id (agent-tools) |
| HTTP 405 | JSON-RPC `-32000` | GET/DELETE on the POST-only knowledge/data-query endpoints |
| HTTP 409 | workspace-not-running message | open the AI workbench once to start your workspace, then retry (agent-tools) |
| HTTP 502/503 | JSON-RPC `-32000` | workspace gateway unreachable, or the connection ceiling is reached (agent-tools) |
| Tool result `isError` | `unknown tool` | a masked or absent tool was called directly; execution refused it (agent-tools) |
| Tool result `isError` | `KB_SCOPE_FORBIDDEN` | explicit scope targeting refused (cross-department, foreign personal, non-admin global) |
| Tool result `isError` | `KB_CITATION_INVALID` / `KB_CHUNK_REF_REQUIRED` / `KB_PATH_INVALID` | malformed citation token / missing chunk reference / invalid path |
| Tool result `isError` | `status: NOT_FOUND` | document or chunk not found in the index |
| Tool result `isError` | `status: FAILED` + code | data-query execution failure; the backend error code passes through |

Knowledge and data-query tool calls land in the backend audit log (event `ai.mcp.tool_call`, channel tags `knowledge-mcp` / data-query), including refusals; workspace-tool calls land in the connection's session log.

A 401 on the auth-center path means the per-request proxy verification refused the token. Refresh mechanism: obtain a fresh token from the unified auth center (certificate/QR re-auth or the auth center's own refresh) and retry; the DataOps backend never refreshes auth-center tokens itself and never asks you to re-run certlogin on this path. OAuth 2.1 automatic refresh is a later evaluation item, not part of this surface.

## Token expiry, refresh, and revocation

- Option 1: the auth-center token is short-lived; on expiry, re-obtain it from the auth center. Every request is proxy-verified, so a refreshed token takes effect immediately.
- Option 2: an MCP API Key lives until its expiry or revocation. Revoke it in the External Access panel (or `DELETE /api/ai/mcp-keys/<id>` with your platform credential); revoked and expired keys are refused immediately on new requests. In-flight workspace calls are not interrupted by revocation, matching the sessionless contract below.
- Option 3 (debug): the DataOps JWT expires after 7 days by default; on expiry repeat the certlogin exchange. `POST /api/auth/logout` with the Bearer revokes the token; a revoked token is refused immediately on new requests (HTTP 401).
- All three MCP routes are sessionless: browser-session idle or expiry does not interrupt running agent work, but signature, expiry, revocation, and permissions are still verified on every request.
- An administrator disabling the account refuses new requests immediately.

## Security boundaries

- Every refusal fails closed: no anonymous fallback, no self-signed credential, no identity inferred from client-sent headers. The workspace target is resolved server-side from the authenticated principal, so one account's credential can never reach another account's workspace.
- Disclosure is a token-economy layer, not the security boundary: the execute layer enforces permissions and approval on every call, including calls that name a hidden tool.
- The external model's arguments cross a wire boundary and are validated by the tool's own schema before execution.
- Police-deployment mTLS transport hardening is a later evaluation item; certificate login already rides the same auth-center chain.

## Verification note

Routes, guards, scope rules, error codes, and response shapes are verified against the backend source and live read-only calls on a local dev backend (initialize, tools/list, kb_search, 401/405 negatives). Auth-center proxy verification is tested end-to-end against a mock SSO userinfo endpoint injected via `DATAOPS_SSO_USERINFO_BASE_URL` (claim mapping, multi-match refusal, invalid token, gateway outage, disabled account); the workspace server is tested with a real MCP client over Streamable HTTP (disclosure projection, skill unlock with list_changed, masked-tool refusal, approval elicitation, DELETE/idle disposal). Non-admin scope refusal is source-verified (kb-scope-policy); live confirmation against a production auth center is owned by the deployment integrator.