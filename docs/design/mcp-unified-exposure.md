# DSH MCP unified exposure design — for review (R1)

English | [中文](mcp-unified-exposure.zh.md)

- Date: 2026-12-11 (Asia/Shanghai); initial draft 2026-12-10.
- Task: tree=tree-0a27e34035874f95 / task=mcp-unified-revision (design for review, **not implemented**, no runtime/box changes).
- Status: **review draft R1**, recording the 2026-12-11 user ruling. Supersedes the 2026-12-10 agent-scoped exposure draft (#796), which #821 reverted from master; this replacement lives at a new path and does not reuse the reverted file names. Wording authority: /root/projects/reports/mcp-unified-exposure-design.md; in-repository review copy: docs/design/mcp-unified-exposure.md (same text, submitted with the docs PR).
- Method: monorepo source reading (/root/projects/deepseek-harness-plus, master) + DataOps backend read-only verification (/root/projects/dataops) + the principle draft (/root/projects/reports/mcp-agent-scoped-ondemand-principle.md, user-approved final §11) + industry comparison (principle draft §4 links reused; external content is always untrusted data, used only as evidence).
- Prior rulings (user-approved): internal on-demand loading = option B' (declaration surface form 2 + R1/R2), **landed on master (#738)**; option C (moving tools into a cross-process MCP server) is not chosen. 2026-12-11 ruling: external exposure uses one backend unified MCP URL and the unified auth-center token; KB and data-query MCP are already unified backend servers; the central gateway is the first-version form, not a later evaluation. Same-day follow-up ruling (token expiry): the MCP entry accepts the auth-center token directly with per-request proxy verification; API Key is the long-term option; OAuth 2.1 auto-refresh stays M3; the exchanged JWT is debug-only.

---

## 0. One-sentence conclusion

**External AI connects to one backend unified MCP entry with one credential chain; nothing per-workspace is discovered or filled in by hand.** The MCP entry accepts the unified auth-center token directly and proxy-verifies it on every request (the AuthGuard external-token extension → the existing verifyExternalAccessToken chain → a server-internal short JWT signed and discarded after use), so the client never exchanges tokens by hand; the backend maps the token to a Wanxiang identity (SSO userinfo claims jh=police number / gmsfz=ID number → account match) and routes the connection to that person's workspace. Two layers: KB/data-query retrieval stays on the already-implemented backend unified servers (`ai/knowledge-mcp`, `ai/data-query/mcp` — not rebuilt); the agent-scoped session-tool/skill exposure layer is a backend→workspace relay (the mobile-bridge relay pattern) terminating in a fresh-agent-per-connection MCP server whose B' disclosure projection, execute gating, and disconnect→dispose→release semantics carry over unchanged from the reverted draft. stdio stays an optional local-development mode. The workspace-side server remains a thin adapter above the tools service: tools do not move cross-process (the option C boundary), and no second disclosure logic is built.

---

## 1. Current baseline (all source-verified ✓)

### 1.1 B' landed (the coexistence object of this design, not a pending item)

| Fact | Evidence |
|---|---|
| DisclosureCoordinator is in the tools service: registered declaration group/disclosure + skill/reference-read on-demand unlock | packages/core/tools/src/disclosure.ts; git #738 "feat(tools): 会话工具披露——group/disclosure 声明+技能/参考读取按需解锁" |
| agent/created → disclosure.track(agent); agent/disposed → disclosure.release(agent); session/event, tools/change, skills/change all wired | packages/core/tools/src/index.ts:157-165 |
| restrict enforces scoped ctx (agent.ctx), empty filter throws, run_code reserved name cannot be masked, allow names must be inheritable | index.ts:285-304 |
| restrict returns disposer = scope effect: the mask releases automatically on agent dispose | index.ts:274-284 JSDoc + principle draft §2.1 (plus-182 source reading, master semantics consistent) |
| R1 reference-read event: the tool-skill read entry appends ('skill/reference-read',{name,ref}); the coordinator consumes case 'skill/reference-read' | packages/skill/tool-skill/src/index.ts:193; disclosure.ts:309 |
| R2 sections parsing: SKILL.md frontmatter sections → ref-bound groups; a skill without sections opens the whole skill group (more visible never less) | disclosure.ts:219-240 |
| The model tool list assembles by scope: systemPrompt.tools → visible(scope) → projectToolSchema | index.ts:148-156 |
| Failure fallback = no masking (visible); the guardian session installs no deny; gating lives in the execute layer, orthogonal to restrict | principle draft §5.5 (final unchanged items); disclosure.ts implementation |

### 1.2 MCP client side (the dual reference for external exposure)

| Fact | Evidence |
|---|---|
| The DSH MCP client responds to list_changed: autoRefresh:false + onChanged→refreshTools() (notification-driven, no polling) | packages/mcp/mcp-client/src/connection.ts:392 |
| MCP registration is effect-scoped: dispose disconnects and unloads tools; an agent-scoped connection can reuse a namespace across Agents | mcp-client/src/index.ts:9-13, :53-57 |
| Today dataops-managed = a profile-level global long connection → the server does not know the session → can only list everything ("MCP≠on-demand" holds only for global connections) | principle draft §2.3 |

### 1.3 External-exposure precedent (the direct generalization object of this design)

| Fact | Evidence |
|---|---|
| **cua-mcp: one MCP connection projected to one DSH Agent**; the low-level Server class (the SDK keeps it precisely for dynamic tool lists); dispose releases the Agent + session authorization; consent forwards to the client via elicitation; escalation fields are omitted in projection + calls rejected outright (enforced at execution) | packages/experimental/cua-mcp/src/server.ts:1-60 (CuaMcpServerOptions/CuaMcpServer/MCP_SERVER_NAME/ESCALATION_FIELDS); README.md (stdio, standalone profile bundle, the connecting harness owns the model) |
| MCP SDK dependency: @modelcontextprotocol/server 2.2.0 | cua-mcp/package.json:78 |
| ACP server: automation-only, exposes fresh harness agents (create/list/resume/close sessions, permission prompts, cancel) — the existing protocol surface for agent-level external automation | packages/acp/README.md (group summary) |
| connection.authentication: the AuthenticationProvider registration surface (the relayAuthenticator precedent) | packages/client/connection/src/authentication.ts; mobile-bridge/src/index.ts:199-210, :934-940 |
| The repository has **no** generic MCP server package (packages/mcp holds only account/client/manager/resources, all consumer-side) | packages/mcp/ directory source reading |

### 1.4 DataOps backend unified MCP + auth-center mapping (read-only verified ✓)

| Fact | Evidence |
|---|---|
| Data-query MCP is one unified backend server shared by all DSH workspaces: route `ai/data-query/mcp` (global prefix `api`), AuthGuard+PermissionGuard, AllowDshDelegatedAuth+AllowSessionlessAccess, permissions AI.AGENT_EXECUTE+DATA.RESOURCE_READ | backend/src/ai/ai-data-query-mcp.controller.ts:10-15; backend/src/main.ts:54 |
| Knowledge MCP is unified on the same chain: route `ai/knowledge-mcp`, permission DSH.KB_FILE_READ; stateless Streamable HTTP per request; four read-only tools reuse the KB plugin `read-index` pure functions (the same implementation as the host kb_* tools) | backend/src/ai/ai-knowledge-mcp.controller.ts:17-21; ai-knowledge-mcp.service.ts:166-184, :195-357 |
| scope gate fail-closed: `personal\|department\|global\|department/<code>\|personal/<ownerId>`; bare personal is always the caller; bare global requires admin (level≤2); cross-department and foreign personal are refused with KB_SCOPE_FORBIDDEN for non-admins; per-path canRead normalizes personal to the caller and denies on any exception | ai-knowledge-mcp.service.ts:42-48, :363-394, :400-414; kb-scope-policy.ts:77-91, :103-112 |
| Auth-center token→identity mapping: POST `auth/certlogin` {accessToken, loginType pki\|qrcode} → verifyExternalAccessToken calls the SSO `/oauth2/userinfo` endpoint (claims jh=police number, gmsfz=ID number, username) → findExternalSsoUser matches idNumber→oaNumber→username (multi-match refused) → police-directory enrichment/provisioning → DataOps JWT issued | backend/src/auth/auth.controller.ts:142-163; auth.service.ts:997-1103, :933-977, :1188-1264; dto/cert-login.dto.ts |
| Bearer acceptance: AuthGuard checks revocation first, then verifies the DataOps JWT (or a DSH delegated token); sessionless routes still verify signature/expiry/revocation/permissions without requiring a live browser session | backend/src/auth/auth.guard.ts:143-170, :200-213 |
| AuthGuard current acceptance surface: Bearer = DataOps JWT or DSH delegated token; Basic api-client credentials require the route's PrincipalSafe mark, which the MCP controllers do not carry; raw auth-center tokens are not accepted at MCP routes today | backend/src/auth/auth.guard.ts:128-170, :248-256; ai-knowledge-mcp.controller.ts:17-21 |
| Per-request external-token proxy-verification precedent (resource SDK routes): the `x-dataops-external-token` header → verifyExternalAccessToken → jh/gmsfz claims → enabled-user match → principal; strict mode accepts only the external unified auth token | backend/src/external-resource-sdk/sdk-secondary-auth.service.ts:29, :84-128, :303-337 |
| Identity→workspace routing precedent: Nginx auth_request resolves a per-tab token bound to (userId, workspaceId, authTabId) and returns the workspace upstream address + internal token + runtime bearer; the owner is re-checked server-side | backend/src/ai/ai-dsh-route.controller.ts:17-60 |
| Relay precedent: relayAuthenticator(marker, peer) registers an AuthenticationProvider; relayToLocalWeb forwards one request to the local loopback web, stream-aware (SSE) | downstream/packages/plugins/mobile-bridge/src/index.ts:199-210, :222-267, :934-940 |
| Live read-only verification on the local dev backend (3101): initialize returns @dataops/knowledge 0.1.0 (protocol 2025-06-18, tools.listChanged capability); KB tools/list = the four tools; data-query tools/list = 29 tools for a super admin; no token / bad token → 401; GET → 405 JSON-RPC -32000; responses are SSE-framed | local verification 2026-12-11 (admin account; the non-admin scope-refusal path is source-verified at kb-scope-policy.ts:77-91, live confirmation owned by the deployment integrator) |

### 1.5 The boundary with option C (why tools do not move)

Principle draft §3 already ruled out C: moving kb tools into a cross-process server → guardian write authority (requireGuardian lives in the plugin process)/credentials/personal scope crossing processes need new bridges, per-session connection/server state overhead, and server awareness of skill activation needs a new protocol bridge. **This design keeps every workspace tool in the host process**: the workspace MCP server shares the process with the tools service, reads the same scope assembly, and execute takes the same execution path — none of option C's three costs (write-authority bridge/credential bridge/skill-awareness bridge) occurs. Skill awareness needs no new bridge: the disclosure coordinator already consumes session/event (skill/reference-read), and the MCP server only subscribes to tools/change to forward list_changed. KB/data-query retrieval is the deliberate exception that already lives backend-side: it reads the shared index with the caller's principal and needs no workspace process at all.

---

## 2. Architecture: backend unified entry + workspace relay (first-version form)

### 2.1 Deployment form and layering (decision point A, revised)

- **Unified entry is the first-version form**: external AI configures one backend URL per capability; the reverted draft's "start with a per-workspace endpoint" recommendation is withdrawn. The central gateway is not an M3 evaluation item.
- **L1 retrieval layer (implemented, not rebuilt)**: KB and data-query stay on the backend unified servers (§1.4). They already read the shared KB index and DataOps resources with the caller's principal; moving them into workspaces would re-create the option C costs.
- **L2 agent-scoped layer (this design's new work)**: a backend relay entry (proposed route `ai/agent-tools-mcp`, design only, not implemented) authenticates the caller, routes to that person's workspace (the ai-dsh-route binding precedent), and relays MCP frames to the workspace agent-scoped server (the mobile-bridge relay pattern: marker-vouched requests, stream-aware forwarding).
- **Workspace-side server placement (unchanged recommendation)**: new package `packages/plus/mcp-server` (@sparkelf/dsh-mcp-server, a base capability dual to mcp-client: client = consuming external servers, server = exposing oneself), or incubation in `packages/experimental/agent-mcp` (cua-mcp's area, private by default) with later promotion — both paths implement the same protocol. The server mounts behind the relay, never as a public per-workspace endpoint. **stdio local-development mode stays an M1 option** (same protocol implementation, process-launch trust).
- Capability seam roles unchanged: Service Definition = the exposure policy Config (exposure mode/transport/authentication/timeout); Provider = the protocol server + Agent binding + projection; Consumer = external MCP clients (Claude Code/Codex/Cursor/own platform) via the unified entry. Mounting = a standalone profile bundle (the cua-mcp precedent) or a plus bundle projected by edition (team/police on demand, personal not mounted by default).

### 2.2 Connection lifecycle (fresh agent per connection, relay hop added)

```text
外部客户端 MCP initialize（统一 URL + Bearer §3）
  → 后端统一入口：认证中心 token 链 → DataOps principal
  → 路由到该人的工作区（ai-dsh-route 绑定先例；
     relay marker 担保，mobile-bridge 模式）
  → 工作区 MCP server：新建专属 Agent（ctx.agents.withInitiator；
     initiator=映射所得 principal；独立 session；cwd/工作区=Config）
  → agent/created → disclosure.track 自动装 default:hidden deny（现成钩子）
  → tools/list = visible(agent.scope) 投影（projectToolSchema，单源）
  → tools/call → tools 服务 execute 路径（门控/审批/日志不变）
  → 断连 / idle 超时（Config，默认 30min）/ 服务端关停
  → 在途调用 settle → agent dispose（cua-mcp 先例）
  → restrict scope effect 自动释放 + session 授权释放（零引用计数）
```

- **Fresh agent only, no attach to existing sessions** (M1/M2): one session with two owners (internal user + external client) needs an independent threat model for write interleaving/approval ownership/log semantics; attach/old-session support is an M3 evaluation item (decision point B). ACP's resume capability is an agent-level protocol surface and does not conflict with this draft's tool-level exposure.
- **Scope isolation and disconnect-release semantics are unchanged** from the reverted draft (user ruling): per-connection masks intersect-inherit, and dispose releases natively.
- **Tool name mapping**: the external name = the tool's original name; the namespace is isolated by the MCP serverName, naturally becoming `mcp__<server>__<name>` on the client side (cua-mcp precedent: mcp__dsh_cua__cua_run_code). No private prefix, no change to registered tool names.
- **Single-sourced schema projection**: the same projectToolSchema(definition,false) as the internal model surface (index.ts:153); escalation field handling follows the cua-mcp precedent — a deployment without an approval response surface omits escalation fields and rejects calls outright (enforced at execution, not merely hiding the schema).

### 2.3 Dynamic disclosure + list_changed (external forwarding of the B' projection)

- Subscribe to that agent scope's `tools/change` (the existing event after the coordinator re-installs restrict) → debounce (Config, default 100ms, merging skill-unlock bursts) → `notifications/tools/list_changed`; the backend relay forwards notifications stream-aware (the relayToLocalWeb SSE precedent).
- The external client's model loads a skill (if the `skill` tool is in the projection) → skill-invocation / skill/reference-read session events → coordinator unlock → tools/change → list_changed — **exactly the same event chain as internal sessions**; the MCP server makes no unlock decision of its own.
- **Client-difference fallback**: some clients do not respond to list_changed (principle draft §4 Cursor forum evidence); the DSH own client responds ✓ (connection.ts:392). Fallback = a static snapshot at initialize + documentation stating "reconnect to refresh"; no polling fallback (the same philosophy as autoRefresh:false).
- **External benefit is isomorphic to internal**: internal B' saves this repository's model tokens; external exposure saves **external client context** — the external model sees only the entry group by default (KB example: 5 entries instead of the full 34), unlocking on demand. One projection mechanism, two beneficiaries, zero second logic.

### 2.4 Connection configuration and settings panel (user ruling)

- The connection snippet is one unified URL plus the auth-center token as Bearer (three credential options in the guide); the full external-integration guide (credential options, client examples, tool list, scope rules, error codes, curl, refresh/revocation) lives at [docs/user/guide/mcp-external-integration.md](../user/guide/mcp-external-integration.md).
- A DataOps settings-page panel shows the unified URLs, the token-acquisition guidance, and connection status/revocation; external AI never discovers per-workspace URLs.
- Proposed shape for the agent-scoped entry (design only; `ai/agent-tools-mcp` is not implemented):

```json
{
  "mcpServers": {
    "wanxiang-agent": {
      "url": "https://<dataops-host>/api/ai/agent-tools-mcp",
      "headers": { "Authorization": "Bearer <unified auth-center token>" }
    }
  }
}
```

- The implemented unified URLs today are `/api/ai/knowledge-mcp` and `/api/ai/data-query/mcp` (§1.4, live-verified).

---

## 3. Authentication and trust domain (unified auth-center token)

Repository rule "One authorization principal inside one declared trust domain": a managed DSH trusted platform forwards JWTs without derived credentials — **external MCP clients are not that declared trust domain**; they are an independent trust domain requiring explicit authentication (this draft is its threat-model design; implementation still needs user approval, the security opt-in repository rule).

| Transport | Trust boundary | Authentication design |
|---|---|---|
| stdio local (development only) | Process-launch trust (whoever can spawn has authority, same as cua-mcp today) | No extra network authentication; documentation states "stdio = local process trust"; optional in M1 |
| Streamable HTTP via the backend unified entry (first version) | Network exposure, independent trust domain | **Bearer = the unified auth-center token, accepted directly** (M1 AuthGuard extension): an external-token path proxy-verifies every request through the existing verifyExternalAccessToken chain, maps jh/gmsfz to the account, and signs a server-internal short JWT discarded after use (never returned to the client, never persisted); the existing guard chain consumes that principal. Zero manual token exchange. No token / rejected / expired / revoked → initialize refused |
| police edition | Police intranet zero trust | Certificate login (PKI) already consumes the same auth-center token chain (certLogin loginType=pki); mTLS client certificate remains an optional transport hardening per deployment Config (M3 evaluation) |

- **Single principal**: the token maps to one DataOps principal; the server-internal short JWT is a per-request implementation detail (discarded after use, never issued to the client), not a new client credential. The backend→workspace relay hop uses the existing managed routing credentials (the ai-dsh-route internal token/runtime bearer) and marker vouching (the relayAuthenticator precedent) — not a second identity system. The execute layer enforces existing role/resource permissions; **no new derived credentials, no replicated permission policy** (repository rule). The connection Agent's initiator = that principal, so session-log ownership is clear.
- **Credential options (three, user ruling)**: ① the auth-center token directly (the default above); ② API Key as the long-term option — the existing application-level `x-api-key` surface (the SDK gateway verifies the app key; user identity rides the secondary-auth chain), extended to the MCP entry by this design; ③ the certlogin-exchanged DataOps JWT (7-day TTL, implemented today) is debug-only. OAuth 2.1 auto-refresh stays an M3 evaluation.
- **Extension-point disclosure**: AuthGuard does not accept raw auth-center tokens at MCP routes today (§1.4); the per-request mapping precedent is SdkSecondaryAuthService on resource SDK routes. The external-token acceptance path is M1 work, not implemented behavior.
- **scope alignment (user ruling)**: the agent-scoped layer reuses the ai-knowledge-mcp scope vocabulary and the kb-scope-policy fail-closed gates (bare personal = caller, global = admin, cross-scope refused); no second scope policy is invented.
- **Gating stays orthogonal and unchanged**: requireGuardian/dim/proactive/backend authorization all live in the execute layer; a hard call to a masked tool → UNKNOWN_TOOL fail-closed (consistent with internal); **schema omission is not enforcement, execution rejection is** (repository rule "Enforce a decision in the operation that makes it", cua-mcp escalation precedent).
- **Approval forwarding**: a call triggering approval → the interaction service → the owner (Web exists); M2 adds elicitation forwarding (cua-mcp consent precedent, when the client supports it) + mobile push coordination (the P1 push chain landed, #812: an MCP call triggers approval → the owner's phone receives an "approval needed" notification → phone approves → the call continues); approval timeout → rejection (fail-closed).
- **Audit**: the connection Agent has a real session → full tool-call logging (the model-visible ⟺ logged repository rule is satisfied automatically); connection lifecycle (initialize/auth success-failure/disconnect) emits session events; backend MCP tool calls already land in the alert table (event `ai.mcp.tool_call`, knowledge-mcp/data-query channel tags). Revocation takes effect immediately for new requests; an in-flight turn is not interrupted by credential expiry (AllowSessionlessAccess semantics, the managed-integration precedent of the repository rule).
- **Exposure policy Config**: `exposure: 'disclosure-projection' (default) | 'allowlist' | 'full'`. Default = the B' projection; full (automation full set) requires explicit configuration and execute gating applies as usual; **no second disclosure logic bypassing the coordinator is provided**. The guardian exception does not apply to MCP connection Agents (not guardian sessions, deny installed by default).

---

## 4. Coexistence with B' without conflict (argument)

1. **Single source**: the MCP server reads the tools service's visible(scope) assembly, not the full registry, and replicates no disclosure mapping; the B' coordinator is the sole disclosure owner.
2. **Zero special-casing**: the coordinator treats MCP connection Agents and internal sessions alike (agent/created auto-tracks); the MCP server changes not one line of coordinator code.
3. **Native lifecycle**: restrict = scope effect, released automatically on agent dispose; MCP disconnect→dispose→release, no second cleanup/reference counting.
4. **Consistent fallback semantics**: coordinator failure → no masking (visible) applies equally to the external projection. Acceptability argument: the token-economy layer is not a security boundary (principle draft §5.5 final); the external security boundary = authentication (§3) + execute gating; a projection failure at most burns extra external tokens, never escalates privilege.
5. **R1/R2 apply externally too**: skill/reference-read is a session-level event; the external Agent's skill reads go through the same tool-skill entry → the same unlock granularity.
6. **Zero internal regression impact**: B' token projection measured comparison (internal session assembly unchanged), guardian full set unchanged, parallel multi-connection per-scope masks do not interfere (the existing restrict intersection-inheritance semantics).
7. **No confusion with option C**: workspace tools do not cross processes; the MCP server is an adapter, not a tool host; the global-connection defect of "MCP≠on-demand" (dataops-managed today) is solved by per-connection agent binding behind the relay, not by moving internal tools out.

---

## 5. Industry comparison (principle draft §4 reused; external content untrusted, evidence only)

| Approach | Representative | Relation to this design |
|---|---|---|
| tool-search meta-tool | [Claude tool-search-tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool) | schema not resident, discovered on demand — this design achieves the same effect with **standard list_changed + the B' projection**, building no meta-tool (option D heaviest, not chosen) |
| deferred loading | [Copilot CLI](https://docs.github.com/en/enterprise-cloud@latest/copilot/concepts/agents/copilot-cli/tool-search), [trueforge](https://github.com/truefoundry/trueforge/blob/6e3a3204db35338cd5d524a41820990dc8749c77/docs/key-features/deferred-tool-loading.mdx) | MCP definition preloading can be disabled — same idea; this design's default projection is "preload minimization" |
| server lazy meta-tools | [unifi-mcp](https://github.com/sirkirby/unifi-mcp/blob/7a40f40fd2af69bc5cd0c6b531888f54601cc613/docs/tool-index.md) | a filtering meta-tool beside the standard list — this design builds no meta-tool; disclosure state is driven by host skill events, standard notifications suffice |
| pattern survey | [Tool Search Lazy Loading](https://www.agentic-patterns.com/patterns/tool-search-lazy-loading) | a mature Context&Memory pattern, the project rationale |
| pain-point evidence | [Reddit: skills progressive vs MCP full](https://www.reddit.com/r/Anthropic/comments/1pumj33/skills_are_progressively_disclosed_but_mcp_tools/) | the acknowledged contradiction — this design solves exactly it: external MCP is progressive too |
| client differences | [Cursor forum](https://forum.cursor.com/t/mcp-client-update-tools/77294) | some clients do not respond to list_changed → §2.3 static fallback; the DSH client responds ✓ |

---

## 6. Phased task list + acceptance criteria

### 6.1 Phases

| Phase | Module | Content | File scope |
|---|---|---|---|
| M1 | Unified entry + relay + static projection | Backend relay entry (proposed `ai/agent-tools-mcp`) + the AuthGuard external-token extension (per-request proxy verification + internal short JWT discarded after use) + workspace routing + the workspace generic server (§2.1 placement): fresh agent per connection, initialize static projection, tools/call through the execute path, session logging, idle dispose; stdio local-dev option; KB/data-query untouched | backend relay controller/service + AuthGuard external-token path + packages/plus/mcp-server (or experimental/agent-mcp) + bundle row |
| M2 | Dynamic disclosure + approval coordination + settings panel | tools/change→list_changed relay forwarding (debounced); elicitation + mobile push approval coordination (the P1 push chain landed); the settings panel (unified URLs + token guidance + revocation management); connection audit events | same as above + interaction wiring + the DataOps settings panel |
| M3 | Evaluation items | attach/old-session evaluation (independent threat model); OAuth 2.1 full-flow + auto-refresh evaluation (the MCP spec authentication framework); police mTLS transport hardening (optional) | evaluation reports; no implementation assertion in this draft |

Dependencies: KB/data-query unified servers implemented ✓; B' landed ✓; cua-mcp precedent ✓; the relay pattern ✓; the routing precedent ✓; the P1 push chain landed (#812). No cross-draft blocker remains for M1/M2. Auth-center verification tests run against a mock SSO userinfo endpoint (jh/gmsfz claims) injected via DATAOPS_SSO_USERINFO_BASE_URL — no real certificate or auth center (lead supplement).

### 6.2 Acceptance criteria

1. **M1 real external connection**: a real Codex/Claude Code connection through the unified URL with an exchanged token → tools/list = the default disclosure projection (measured, not estimated) → a session-tool call succeeds and the session log reconstructs → a hard call to a masked tool returns UNKNOWN_TOOL → disconnect disposes the agent (log + restrict release evidenced) → token A cannot reach user B's workspace (routing isolation evidenced) → no/rejected/expired/revoked token all refused at initialize.
2. **M2 dynamic + approval + panel**: the external model loads a skill → list_changed → the client re-fetches and sees the new group; reading a graph ref unlocks the kg group (R2 granularity effective externally); non-responding clients get the static fallback + documentation; a call triggering approval → owner phone push → approve → the call continues; approval timeout rejection fail-closed; the panel shows unified URLs, token guidance, and revocation.
3. **M3 evaluations**: attach/OAuth/mTLS evaluation reports with threat models; no implementation assertion.
4. **Coexistence regression**: internal session B' token projection measured comparison unchanged; guardian session full set unchanged; parallel multi-MCP-connection masks do not interfere; under coordinator-failure fallback the execute gating still rejects privilege-escalating calls (security boundary evidenced).
5. **Resource lifecycle**: idle timeout dispose; release after in-flight calls settle (cua-mcp precedent semantics); the concurrent-connection cap Config takes effect.

---

## 7. Risk list

| # | Risk | Fact/evidence | Countermeasure |
|---|---|---|---|
| 1 | External clients do not respond to list_changed | Cursor forum evidence (principle draft §4) | Static snapshot fallback + documentation; no polling/meta-tool fallback built |
| 2 | Long-connection Agent resource occupancy | One Agent + session per connection (isomorphic to cua-mcp) | Idle timeout + concurrency cap Config; dispose settle semantics |
| 3 | Token leakage | The Bearer is the short-lived auth-center token, proxy-verified per request; the internal JWT is discarded after use | Auth-center re-issuance on expiry + per-request verification + TLS; the debug JWT expires (7d) and logout revokes immediately; police may add mTLS |
| 4 | Approval timeout experience | External calls wait for owner approval | Timeout fail-closed + explicit error; mobile push shortens response (the P1 chain landed) |
| 5 | Sensitive results leaving the domain | Tool results flow to external client models | Exposure policy Config (default projection/allowlist) + execute gating + full audit; the egress boundary = the mapped principal, same trust semantics as remote-connection |
| 6 | External model prompt injection | Tool arguments come from untrusted external models | Wire-boundary JSON validation (repository rule: model/tool JSON and wire boundaries must validate at runtime); escalation fields rejected on call (cua-mcp precedent) |
| 7 | experimental→base promotion governance | Repository rule experimental private by default | Decision point A explicitly rules the placement; promotion goes through the public-exception approval |
| 8 | Overlap confusion with the ACP surface | ACP = agent-level automation protocol (fresh agents/resume/permission) | This draft = tool-level exposure; documentation draws the line: "drive an agent" uses ACP, "use DSH tools" uses the MCP server; no overlap before the attach evaluation |
| 9 | Relay mis-routing to another person's workspace | The relay hop resolves the target workspace from the mapped identity | The ai-dsh-route binding precedent (userId, workspaceId, authTabId) + server-side owner re-check; routing isolation is an M1 acceptance item |
| 10 | Auth-center gateway unavailability | verifyExternalAccessToken fails closed (GATEWAY_UNAVAILABLE/TOKEN_REJECTED precedent) | Refuse the exchange and new connections; never fall back to anonymous or self-signed credentials |

---

## 8. ADR summary + revision record + review decision points

- **ADR-M-1 External exposure = a tool-level MCP server with fresh agent per connection**, generalizing the cua-mcp precedent; agent-level automation still belongs to ACP, not rebuilt.
- **ADR-M-2 Single disclosure source = the B' projection**: the MCP server is a thin adapter, tools/list = visible(scope), the unlock event chain fully same-sourced with internal; no second disclosure/meta-tool built (option D not chosen).
- **ADR-M-3 Dynamic = list_changed notification-driven** (the DSH client verified responsive), static fallback for non-responding clients; no polling.
- **ADR-M-4 Authentication = the unified auth-center token accepted directly** (revised twice): stdio process trust for local development; HTTP Bearer = the auth-center token proxy-verified per request (internal short JWT discarded after use); API Key long-term option; the exchanged JWT debug-only; police mTLS optional hardening; single principal, execute gating orthogonal and unchanged, approval fail-closed.
- **ADR-M-5 Lifecycle = native scope effect**: disconnect→dispose→restrict auto-release, zero reference counting, zero second cleanup path.
- **ADR-M-6 Tools do not cross processes** (the option C boundary held): none of the write-authority/credential/skill-awareness three bridge costs occurs for workspace tools.
- **ADR-M-7 Deployment = the backend unified MCP entry as the first-version form** (2026-12-11 user ruling): one URL per capability; per-workspace endpoint discovery withdrawn; the workspace server mounts behind the relay.
- **ADR-M-8 Layering = retrieval stays backend-unified, agent-scoped exposure relays** (2026-12-11 user ruling): the implemented KB/data-query servers are not rebuilt; the relay routes by the mapped identity to that person's workspace; scope isolation and disconnect-release semantics unchanged.
- **ADR-M-9 Token expiry = auth-center refresh, not manual exchange** (2026-12-11 follow-up ruling): the entry proxy-verifies the auth-center token per request; on expiry the client re-obtains it from the auth center; OAuth 2.1 auto-refresh stays M3.

**Revision record (2026-12-11 user ruling; supersedes #796, reverted by #821)**: ① deployment changed to the backend unified MCP entry (the ai/*-mcp controller family), withdrawing the per-workspace-endpoint start (stdio kept as an M1 local-dev option); ② authentication changed to the unified auth-center token→identity mapping (the certLogin chain; the Bearer is not self-signed); ③ layering: KB/data-query stay on the implemented backend unified servers, agent-scoped session tools/skills = the backend→workspace relay (the mobile-bridge pattern); ④ the central gateway is the first-version form, M3 becomes attach/old-session + OAuth evaluation; ⑤ the connection snippet = unified URL + token-acquisition guidance + the settings panel; ⑥ scope parameters/fail-closed gates align with ai-knowledge-mcp/kb-scope-policy, no second policy; ⑦ token-expiry follow-up ruling: the MCP entry accepts the auth-center token directly with per-request proxy verification (internal short JWT discarded after use, zero manual exchange), API Key is the long-term option (the existing x-api-key surface), OAuth 2.1 auto-refresh stays M3, and the exchanged JWT is debug-only.

**Review decision points** (need lead/user ruling):
- **A. Package placement**: recommended packages/plus/mcp-server (base capability, dual to client); alternative experimental/agent-mcp incubation then promotion. Explicit approval of the public surface is required (the security opt-in repository rule).
- **B. fresh-only vs attach**: ruled fresh-only for M1/M2; attach/old sessions reserved for M3 independent threat-model evaluation (the two-session-owner problem).
- **C. HTTP authentication start**: ruled = the unified auth-center token accepted directly (per-request proxy verification); API Key long-term option; the exchanged JWT debug-only; the owner-self-signed bearer of the reverted draft is withdrawn; OAuth 2.1 auto-refresh reserved for M3 evaluation.
- **D. Default exposure policy**: recommended disclosure-projection (the B' projection); full only via explicit Config (automation scenarios), allowlist for police/team whitelist deployments.
- **E. Mount edition**: the workspace server mounts behind the relay; personal edition exposes no public MCP endpoint; team/police project on demand (the same governance precedent as the mobile-bridge edition pre-mount difference).

---

## 9. Evidence and source-reading paths

In-repository source reading (/root/projects/deepseek-harness-plus, master plus258-source-base, 2026-12-11):
- packages/core/tools/src/index.ts:148-166 (systemPrompt.tools assembly + DisclosureCoordinator wiring + agent/created track/agent/disposed release), :274-304 (restrict semantics/disposer/reserved names); disclosure.ts:219-240 (sections parsing), :309 (skill/reference-read consumption); git #738.
- packages/skill/tool-skill/src/index.ts:193 (reference-read event append).
- packages/mcp/mcp-client/src/connection.ts:388-393 (listChanged autoRefresh:false + onChanged refreshTools); index.ts:9-13, :53-57 (effect-scoped + agent-scoped namespace).
- packages/experimental/cua-mcp/src/server.ts:1-60 (one connection one Agent/Server dynamic list/consent/ESCALATION_FIELDS execution rejection/dispose settle); README.md (stdio standalone profile, the connecting side owns the model); package.json:78 (@modelcontextprotocol/server 2.2.0).
- packages/acp/README.md (automation-only fresh agents, resume, permission prompts); packages/client/connection/src/authentication.ts (AuthenticationProvider registration surface); downstream/packages/plugins/mobile-bridge/src/index.ts:199-210 (relayAuthenticator), :222-267 (relayToLocalWeb), :934-940 (registration).
- packages/mcp/ directory (account/client/manager/resources, no server package); packages/bundle/plus/package.json dshPlus.editions (mount governance precedent).

DataOps backend read-only verification (/root/projects/dataops, 2026-12-11):
- backend/src/ai/ai-data-query-mcp.controller.ts:10-15; ai-knowledge-mcp.controller.ts:17-21; ai-knowledge-mcp.service.ts:42-48, :166-184, :363-394, :400-414; kb-scope-policy.ts:77-91, :103-112; backend/src/main.ts:54 (global prefix api).
- backend/src/auth/auth.controller.ts:142-163 (certlogin), :76-90 (completeSession response {accessToken,user}); auth.service.ts:933-977 (findExternalSsoUser), :997-1103 (certLogin), :1188-1264 (verifyExternalAccessToken); dto/cert-login.dto.ts; auth.guard.ts:143-170, :200-213; access-token.service.ts:9 (ACCESS_TOKEN_TTL_SECONDS=7d); external-sso-token-store.service.ts:12 (hard TTL 1h).
- backend/src/external-resource-sdk/sdk-secondary-auth.service.ts:29 (x-dataops-external-token), :84-128 (resolveRequest, strict mode), :303-337 (resolveTokenIdentity per-request proxy verification); auth.guard.ts:128-170 (current Bearer acceptance), :248-256 (the PrincipalSafe requirement).
- backend/src/ai/ai-dsh-route.controller.ts:17-60 (the identity→workspace routing precedent).
- Live read-only verification on the local dev backend (3101, admin account): initialize/tools/list/tools/call kb_search, 401/405 negatives; the non-admin scope-refusal path is source-verified, live confirmation owned by the deployment integrator.
- Principle draft /root/projects/reports/mcp-agent-scoped-ondemand-principle.md (§2 native seams, §3 option C boundary, §4 industry comparison, §5 B' final, §11 approval record).

Evidence limits: external client list_changed behavior differences cite the forum evidence collected in the principle draft, not re-tested one by one; the @modelcontextprotocol/server 2.2.0 low-level Server's dynamic-list capability rests on cua-mcp comments and implementation, to be re-checked against SDK documentation during M1 implementation; the proposed `ai/agent-tools-mcp` route, the relay entry, the AuthGuard external-token extension, and the settings panel are design assertions, not implemented behavior; attach/old sessions, OAuth 2.1 auto-refresh, and elicitation approval forwarding are M3 evaluation items, and this draft makes no implementation assertion about them.

(Time disclosure: the task's 10min cap was exceeded by verification + drafting; disclosed to the lead in the milestone message.)
