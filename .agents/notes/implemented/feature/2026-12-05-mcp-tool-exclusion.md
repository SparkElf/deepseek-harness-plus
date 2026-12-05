# Agent Note: MCP tool exclusion by configured glob, with the Cua Driver's browser tools banned by default

Status: implemented

English | [中文](2026-12-05-mcp-tool-exclusion.zh.md)

## Problem

The installed Cua Driver MCP server advertises desktop GUI tools and `browser_*` web-page tools in one list. The deployment's automation convention assigns web pages to a dedicated browser carrier and keeps Cua Driver for non-browser GUI only, but a convention in prompts and skills is not enforcement: while both tool families sit in the same tool list, the model can still call a `browser_*` tool. More generally, `dsh-mcp-client` offered no way to withhold specific tools of a connected server — an operator could accept the whole advertised catalog or not mount the server at all.

## Decision

`dsh-mcp-client` accepts `excludeTools: string[]` on both transport schemas (default `[]`): glob patterns in picomatch syntax matched against the server's **raw** tool names. The connection supervisor compiles the patterns once at load, so an invalid pattern rejects the instance before any effect registers; matching uses `dot: true` because tool names are not file paths and a leading dot is an ordinary name character.

The single enforcement point is the fetch phase of `syncTools`, where every generation is built: a tool whose raw name matches is skipped before its definition, loader offer, and recovery send are constructed. One skip therefore covers eager registration, the on-demand catalog and `load_tools` validation (an excluded name is not offered, so a load rejects it), and the session-expiry recovery send map. Every later sync — reconnect, tool-list notification, credential replacement — rebuilds through the same point, and the loader's existing publish logic withdraws a loaded tool the new generation no longer offers.

`experimental-computer-use-cua-driver-mcp` passes its own `excludeTools` config through to the MCP client and defaults it to `['browser_*']`: the driver's web-page tools never reach the model, while non-browser GUI tools stay available. A profile overrides the patterns in the entry's `config`; `excludeTools: []` offers every tool the driver lists.

## Alternatives considered

**Hide the tools in the prompt or catalog only.** Filtering the on-demand catalog or adding guidance text leaves eager registration and direct callers untouched; a decision enforced outside the operation that builds the generation is bypassable. The exclusion lives where definitions, offers, and sends are constructed.

**Deny names through `tools.restrict()` or an execution guard.** Restriction masks are scope-local and do not filter tools an agent loads into its own scope (a documented on-demand limitation), and a guard judges each execution while the tool stays visible and callable elsewhere. Config-level exclusion removes the tool from every surface of the instance.

**Match the public `mcp__<serverName>__<rawName>` names.** Patterns are written against the server's own documented vocabulary (`browser_*`); the public form adds a local namespace and lossy-normalization hashes, so patterns would depend on configuration and naming internals. Raw names are also the only names sent on the wire.

**Hand-roll the glob matcher.** picomatch is already a maintained dependency in this repository (`boot/hmr` ignore patterns); reusing it deletes owned matching code and its tests.

## Consequences

Excluded tools contribute no schema tokens and no catalog lines; the connected `toolCount` reflects the filtered generation. The one-shot probe still lists everything the server advertises, because it answers a configuration surface's "test this server" without registering anything — an operator can see what a pattern would exclude. The MCP manager's entry schema does not expose `excludeTools`; manager-mounted servers resolve through the client schema and get the default no-filter behavior. The Cua Driver default is a policy default, not a wire constant: a deployment that wants the driver's browser tools sets `excludeTools: []` explicitly.

## Testing

`packages/mcp/mcp-client/tests/exclude-tools.spec.ts` pins the schema defaults on both transports, eager exclusion with a near-miss negative control, multi-pattern and exact-name matching, the unfiltered default, on-demand catalog absence and `load_tools` rejection through the executor, loaded-tool withdrawal across generations with an excluded replacement, and configured patterns through a live stdio connection. `packages/experimental/computer-use-cua-driver-mcp/tests/composition.spec.ts` boots the real Loader composition with a scripted driver advertising `browser_*` tools: the default keeps them out of the registry and the model's tool list, `excludeTools: []` restores and calls one, and a custom pattern excludes `screenshot` instead. `lifecycle.spec.ts` pins the resolved passthrough (`['browser_*']` by default, `[]` when configured) and rejects a non-array value.

## Related

- [MCP client package reference](../../../../packages/mcp/mcp-client/README.md#excluding-tools)
- [Cua Driver provider reference](../../../../packages/experimental/computer-use-cua-driver-mcp/README.md)
