# Connect an external AI client to Wanxiang MCP

English | [中文](mcp-external-integration.zh.md)

Wanxiang (DataOps) exposes two unified MCP servers over Streamable HTTP: a read-only knowledge-base server and a data-query server. Every external AI client — Claude Desktop, Cursor, Codex, or your own platform — connects to the same deployment URLs; there are no per-workspace URLs to discover. This guide covers the three credential options, client configuration, the tool surface, scope rules, error codes, and token lifecycle. The agent-scoped session-tool exposure layer and direct auth-center-token acceptance are a separate design under review ([design draft](../../design/mcp-unified-exposure.md)); each section labels what is implemented today and what is design pending implementation.

## What you need

- A Wanxiang account reachable through the unified auth center (certificate or QR login).
- Your deployment's base URL (ask your administrator; examples use `https://wanxiang.example.com`).
- An MCP client that speaks Streamable HTTP, or a stdio bridge such as mcp-remote.

## Choose a credential (three options)

### Option 1: the auth-center token directly (recommended; design, M1 pending)

The first-version design has the MCP entry accept the unified auth-center token as the Bearer directly: an AuthGuard external-token path proxy-verifies it on every request through the existing verifyExternalAccessToken chain (SSO `/oauth2/userinfo`, claims `jh`=police number / `gmsfz`=ID number → account match), and the server signs an internal short JWT discarded after use. You never exchange tokens by hand; on expiry, obtain a fresh token from the auth center and keep calling. This acceptance path is not implemented at the MCP routes today — AuthGuard currently accepts only the DataOps JWT (Option 3); the per-request proxy-verification precedent exists on the resource SDK routes (`x-dataops-external-token`).

### Option 2: API Key (long-term option)

The platform's application-level `x-api-key` surface exists today on the resource SDK routes: the SDK gateway verifies the app key, and user identity rides the secondary-auth chain (strict mode accepts only the external unified auth token). The design extends the same surface to the MCP entry as the long-term option for server-to-server integrations; MCP acceptance is pending implementation.

### Option 3: exchanged DataOps JWT (implemented today; debug-only)

Exchange an auth-center token at `POST /api/auth/certlogin` — the same chain the police certificate login uses — and use the returned DataOps JWT as the Bearer. Per the user ruling this manual-exchange path is debug-only; prefer Option 1 once it lands.

1. Obtain an auth-center access token from the unified auth center (SSO gateway) via certificate (PKI) or QR login. The token carries identity claims: `jh` (police number), `gmsfz` (ID number), `username`.
2. Exchange it:

```sh
curl -sS -X POST "$BASE/api/auth/certlogin" \
  -H 'Content-Type: application/json' \
  -d '{"accessToken":"<auth-center token>","loginType":"pki"}'
```

3. The backend validates the token against the SSO `/oauth2/userinfo` endpoint, matches your account by ID number → police number → username (a multi-match is refused), enriches or provisions identity from the police directory when needed, and issues a DataOps JWT. The response body is `{"accessToken":"<DataOps JWT>","user":{...}}`; use `accessToken` as the Bearer. `loginType` is `pki` or `qrcode`; certificate-login rate limiting applies. The JWT is valid for 7 days by default.

## Configure your client

The generic shape is one URL plus an Authorization header. Cursor supports remote servers natively in `mcp.json` (Settings → Tools & MCP); the Bearer is your chosen credential (the Option 1 auth-center token once implemented, the Option 3 JWT today):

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

Both servers are stateless: each POST is independent and no session id is kept. Responses are SSE-framed (`text/event-stream`); send `Accept: application/json, text/event-stream`. Initialize first (the example uses the implemented Option 3 JWT):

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

`GET` and `DELETE` return HTTP 405 with JSON-RPC error `-32000` (the protocol is POST-only).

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

## Errors and refusal codes

| Layer | Signal | Meaning |
|---|---|---|
| HTTP 401 | `未提供登录凭证` (no credential) / `登录凭证已注销` (credential revoked) | missing Bearer, or revoked/invalid token |
| HTTP 401 | account-disabled message | the account is disabled; contact an administrator |
| HTTP 403 | permission message | the account lacks the route's permission points |
| HTTP 405 | JSON-RPC `-32000` | GET/DELETE on a POST-only MCP endpoint |
| Tool result `isError` | `KB_SCOPE_FORBIDDEN` | explicit scope targeting refused (cross-department, foreign personal, non-admin global) |
| Tool result `isError` | `KB_CITATION_INVALID` / `KB_CHUNK_REF_REQUIRED` / `KB_PATH_INVALID` | malformed citation token / missing chunk reference / invalid path |
| Tool result `isError` | `status: NOT_FOUND` | document or chunk not found in the index |
| Tool result `isError` | `status: FAILED` + code | data-query execution failure; the backend error code passes through |

Every tool call lands in the backend audit log (event `ai.mcp.tool_call`, channel tags `knowledge-mcp` / data-query), including refusals.

A 401 on the auth-center path (Option 1, once implemented) means the per-request proxy verification refused the token: expired/invalid (`TOKEN_REJECTED`) or the auth-center gateway unreachable (`GATEWAY_UNAVAILABLE`) — both fail closed. Refresh mechanism: obtain a fresh token from the unified auth center (certificate/QR re-auth or the auth center's own refresh) and retry; the DataOps backend never refreshes auth-center tokens itself and never asks you to re-run certlogin on this path.

## Token expiry, refresh, and revocation

- Option 1 (design): the auth-center token is short-lived (the backend stores it with a 1-hour hard TTL for re-verification); on expiry, re-obtain it from the auth center. Every request is proxy-verified, so a refreshed token takes effect immediately.
- Option 3 (debug): the DataOps JWT expires after 7 days by default; on expiry repeat the certlogin exchange. `POST /api/auth/logout` with the Bearer revokes the token; a revoked token is refused immediately on new requests (HTTP 401).
- Both MCP routes are sessionless: browser-session idle or expiry does not interrupt running agent work, but signature, expiry, revocation, and permissions are still verified on every request.
- An administrator disabling the account refuses new requests immediately.

## Verification note

Routes, guards, scope rules, error codes, and response shapes were verified against the backend source and live read-only calls on a local dev backend (initialize, tools/list, kb_search, 401/405 negatives; admin account, Option 3 path). The certlogin exchange requires the intranet SSO gateway and was source-verified only; integrators verify it against their deployment. Option 1 direct acceptance and Option 2 MCP acceptance are design assertions (the per-request precedent is source-verified at sdk-secondary-auth.service.ts); auth-center verification tests run against a mock SSO userinfo endpoint injected via DATAOPS_SSO_USERINFO_BASE_URL. Non-admin scope refusal is source-verified (kb-scope-policy); live confirmation is owned by the deployment integrator.
