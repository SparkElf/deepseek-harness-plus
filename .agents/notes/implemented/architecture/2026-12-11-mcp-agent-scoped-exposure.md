# Agent Note: Agent-scoped MCP exposure behind the unified entry

Status: implemented

English | [中文](2026-12-11-mcp-agent-scoped-exposure.zh.md)

## Problem

External AI clients need the workspace's session tools without a per-workspace endpoint to discover, and without a second disclosure or authorization logic. The unified-exposure design ([design draft](../../../../docs/design/mcp-unified-exposure.md)) fixes the shape: one backend URL per capability, auth-center tokens accepted directly, and one fresh Agent per MCP connection whose B' disclosure projection is the tool list.

## Decision

- `packages/plus/mcp-server` serves `/agent-tools-mcp` on the workspace web server with stateful Streamable HTTP: the session id addresses one fresh Agent created with the default preset. The DataOps relay (`ai/agent-tools-mcp`) stays stateless — it admits the caller (auth-center token proxy verification or user-bound MCP API Key), resolves the caller's own workspace server-side, and forwards frames with the managed routing credentials. The KB and data-query servers keep their stateless POST-only contract.
- The listing reads `ctx.tools.getAll(agent)` through the same `projectToolSchema` the internal model face uses; the plugin never copies disclosure state. A masked or absent name called directly is refused before execution. `tools/change` reaches the client as a debounced `notifications/tools/list_changed`; clients without a notification stream keep the initialize-time snapshot.
- Each call runs as the Agent's maintenance activity through `ctx.tools.execute` and is logged as one turn (`turn/start`, `tool/call`, `tool/result`, `turn/end`), so external activity is reconstructable from the session log. DELETE, the idle deadline, and plugin unload dispose the Agent; the disclosure mask releases through its scope effect.
- Approval rides the existing interaction chain: an elicitation-capable client receives the approval form; otherwise the owner's Web/mobile chain decides, and timeout stays fail-closed.
- The MCP API Key is a user-bound credential (`mcp_api_keys`: sha256 hash, display prefix, optional expiry, revocation, last use). The application-level `x-api-key` resource SDK chain is unchanged and is not accepted at the MCP entry. The External Access settings panel in `dataops-managed` owns issuance, listing, and revocation through the portal's owner-boundary endpoints.
- `allowlist` narrows inherited tools by intersection with the disclosure projection; an empty list applies no mask. `full` exposure is not implemented: the coordinator installs the default mask on every created Agent and the plugin does not modify the coordinator.
- The transport and protocol server come from `@modelcontextprotocol/sdk` (the Streamable HTTP server transport line); the split `@modelcontextprotocol/server` 2.x package ships no node HTTP server transport at the pinned version.

## Alternatives considered

**Stateless agent-tools entry (the KB skeleton verbatim).** Rejected: one connection must own one Agent across requests for skill unlock state, approval waits, and disposal; a per-request Agent cannot carry them.

**Application-level x-api-key at the MCP entry.** Rejected for the first version: app credentials carry no expiry and are administrator-managed, while the panel contract is per-user issuance, expiry, and revocation. The user-bound key reuses the SDK credential's hash-and-prefix shape without touching the app chain.

**A second disclosure filter in the MCP server.** Rejected by the design's single-source rule; the server is a thin adapter over the tools service.

## Consequences

External clients receive the same progressive disclosure internal sessions get, so an external model's context carries entry groups instead of the full tool set, and the unlock event chain, execute gating, approval, and disposal stay single-owner. The cost is one Agent and session per connection, bounded by the idle deadline and the connection ceiling; clients that ignore `list_changed` keep a stale snapshot until they reconnect; the stateful session requires the relay to forward the protocol headers and the caller's workspace to be running. The user-bound key adds a credential surface, mitigated by hash-only storage, one-time plaintext display, expiry, and immediate revocation.

## Verification

`packages/plus/mcp-server/tests/composition.spec.ts` boots a real Loader composition and drives a real MCP client over Streamable HTTP: projection single source, masked-tool refusal, the real skill chain with `list_changed` (including reference-gated groups), approval elicitation accept/deny, DELETE and idle disposal, the connection ceiling, allowlist narrowing, unload release, and unauthenticated refusal. Backend tests cover the guard's external paths, the mock-SSO mapping chain (`DATAOPS_SSO_USERINFO_BASE_URL`), key lifecycle, and relay header/stream/isolation behavior.