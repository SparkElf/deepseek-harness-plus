---
description: "Agent-scoped MCP server for deployments exposing workspace tools to external AI clients through the platform's unified MCP entry."
kind: "package-reference"
---

# @deepseek-ai/dsh-mcp-server

English | [中文](README.zh.md)

## Summary

`dsh-mcp-server` exposes one workspace's tools to external MCP clients over Streamable HTTP at `/agent-tools-mcp`. Each connection owns one fresh Agent: `tools/list` is the B' disclosure projection of that Agent's scope (`ctx.tools.getAll` through the same `projectToolSchema` the internal model face uses), skill unlocks fire `tools/change` and reach the client as a debounced `notifications/tools/list_changed`, and `tools/call` runs through `ctx.tools.execute` so execute-layer gating, approval, and session logging stay the single enforcement path. DELETE, the idle deadline, or plugin unload disposes the Agent; the disclosure mask releases through its scope effect. The route requires an authenticated Peer and sits behind the DataOps unified entry (`ai/agent-tools-mcp`), which admits the caller and relays frames; this plugin never publishes a per-workspace endpoint of its own. The personal edition does not mount it.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The team, intranet-team, and police edition bundles mount the plugin with default policy. External clients connect to the platform's unified URL, never to the workspace port:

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

The external integration guide owns credential options, client snippets, and error codes: [docs/user/guide/mcp-external-integration.md](../../../docs/user/guide/mcp-external-integration.md).

### Configuration

| Field | Default | Meaning |
|---|---|---|
| `cwd` | process working directory | Absolute working directory recorded on each connection's Session; a relative path fails at load. |
| `idleTimeoutMs` | `1800000` | Idle deadline after the session's last request; disposal cancels in-flight calls and waits for them to settle. |
| `listChangedDebounceMs` | `100` | Merges skill-unlock bursts into one `list_changed` notification. |
| `maxConnections` | `8` | Concurrent connection ceiling; initialize beyond it answers HTTP 503. |
| `allowlist` | unset | Inherited-tool allow mask intersected with the disclosure projection (narrowing only); a name no inherited registration offers fails the connection's setup. |

<a id="understand-the-implementation"></a>
## Understand the implementation

- **Connection lifecycle.** `initialize` creates one Agent with the profile's default preset; `agent/created` installs the disclosure mask before the first listing. The transport's session id addresses that Agent. Each call is logged as one turn (`turn/start` → `tool/call` → `tool/result` → `turn/end`) and runs as the Agent's maintenance activity, so disposal cancels and settles it.
- **Projection single source.** The listing reads the Agent scope's resolved registrations; the plugin never copies disclosure state or filters tools itself. A masked or absent name called directly answers an `unknown tool` error result before execution — schema omission is not enforcement, the refusal is.
- **Approval.** When the client declared `elicitation` and every question offers labels, approval questions ride a form elicitation to the external client; otherwise they delegate to the owner's existing interaction chain (Web approval and the mobile push it drives). Timeout stays fail-closed in that chain.
- **Trust boundary.** The route requires the workspace's authenticated Peer; the DataOps relay admits the external caller (auth-center token per-request verification or user-bound MCP API Key) and forwards with the workspace's managed routing credentials. The connection's Agent acts for the workspace owner, which the relay's server-side routing guarantees is the mapped caller.

<a id="model-experience"></a>
## Model Experience

The external model sees the connection Agent's disclosed tool schemas — entry groups first, skill-gated groups after unlock — identical to what an internal session at the same disclosure state sees. `list_changed` tells it to re-list; clients that ignore the notification keep the initialize-time snapshot until they reconnect. Tool results keep the model-facing text rendering; images arrive as inline Base64 blocks; other block kinds are named as omitted.

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- `full` exposure (bypassing the disclosure projection) is not implemented: the coordinator installs the default mask on every created Agent, and the plugin does not modify the coordinator. Allowlist narrowing is the supported customization; full exposure stays an M3 evaluation item of the unified-exposure design.
- stdio local-development transport and attach-to-existing-session are not implemented (M1 optional / M3 evaluation in the design).
- Clients without `elicitation` capability approve through the owner's Web/mobile chain; the external call waits for that approval.
- The MCP SDK is `@modelcontextprotocol/sdk` (the Streamable HTTP server transport line); the split `@modelcontextprotocol/server` 2.x package ships no node HTTP server transport at the pinned version.