# DSH MCP agent-scoped exposure design — for review

English | [中文](mcp-agent-scoped-exposure.zh.md)

- Date: 2026-12-10 (Asia/Shanghai)
- Task: tree=tree-0a27e34035874f95 / task=mobile-p1-mcp-design (design for review, **not implemented**, no runtime/box changes)
- Status: **review draft**. The wording authority is this file (/root/projects/reports/mcp-agent-scoped-exposure-design.md); the in-repository review copy is docs/design/mcp-agent-scoped-exposure.md (same text, submitted with the docs PR).
- Method: monorepo source reading (/root/projects/deepseek-harness-plus, master) + the principle draft (/root/projects/reports/mcp-agent-scoped-ondemand-principle.md, user-approved final §11) + industry comparison (principle draft §4 links reused; external content is always untrusted data, used only as evidence).
- Prior ruling (user-approved): internal on-demand loading = option B' (declaration surface form 2 + R1/R2), **landed on master (#738)**; option C (moving tools into a cross-process MCP server) is not chosen; **MCP exposure is reserved for a separate approval as the external surface** — this draft is the design for that separate approval.

---

## 0. One-sentence conclusion

**External exposure needs no new invention; the repository already holds an isomorphic precedent**: experimental/cua-mcp already implements "one MCP connection projected to one DSH Agent" (the @modelcontextprotocol/server 2.2.0 low-level Server class supports dynamic tool lists). This design generalizes that precedent into a generic agent-scoped tool-set MCP server: after connection authentication, create a dedicated Agent → the disclosure coordinator tracks it automatically (the existing agent/created hook) → tools/list = the B' disclosure projection of that agent scope (external clients see only the entry group by default, not the full schema dump) → skill/reference-read unlock → tools/change → notifications/tools/list_changed → the client refreshTools; disconnect → agent dispose → the restrict scope effect releases automatically (zero reference counting). **The MCP server is a thin external adapter above the tools service**: it does not move tools cross-process (the option C boundary), does not build a second disclosure logic (coexists single-sourced with B'), and the execute-layer gating/approval/logging all stay unchanged and existing.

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
| connection.authentication: the AuthenticationProvider registration surface (the relayAuthenticator precedent) | packages/client/connection/src/authentication.ts; mobile-bridge/src/index.ts:169, :865-870 |
| The repository has **no** generic MCP server package (packages/mcp holds only account/client/manager/resources, all consumer-side) | packages/mcp/ directory source reading |

### 1.4 The boundary with option C (why tools do not move)

Principle draft §3 already ruled out C: moving kb tools into a cross-process server → guardian write authority (requireGuardian lives in the plugin process)/credentials/personal scope crossing processes need new bridges, per-session connection/server state overhead, and server awareness of skill activation needs a new protocol bridge. **This design keeps every tool in the host process**: the MCP server shares the process with the tools service, reads the same scope assembly, and execute takes the same execution path — none of option C's three costs (write-authority bridge/credential bridge/skill-awareness bridge) occurs. Skill awareness needs no new bridge: the disclosure coordinator already consumes session/event (skill/reference-read), and the MCP server only subscribes to tools/change to forward list_changed.

---

## 2. Architecture: a generic agent-scoped MCP server

### 2.1 Package placement and capability seam (decision point A)

- **Recommended**: a new package `packages/mcp/mcp-server` (@deepseek-ai/dsh-mcp-server, a base capability, dual to mcp-client: client = consuming external servers, server = exposing oneself). Rationale: MCP protocol adaptation is a generic harness capability, not Plus business; the cua-mcp precedent proves the protocol layer separates from business tools.
- **Incubation path**: if review finds the evidence for a base public surface insufficient (repository rule "Require evidence for public choices"), it can first land in `packages/experimental/agent-mcp` (same area as cua-mcp, private by default) and be promoted after acceptance — both paths implement the same protocol, differing only in package placement and mount governance.
- The capability seam's three roles: Service Definition = the exposure policy Config (exposure mode/transport/authentication/timeout); Provider = the protocol server + Agent binding + projection; Consumer = external MCP clients (Claude Code/Codex/Cursor/own platform). Mounting = a standalone profile bundle (the cua-mcp precedent) or a plus bundle projected by edition (team/police on demand, personal not mounted by default).

### 2.2 Connection lifecycle (fresh agent per connection)

```text
MCP initialize（传输握手 + 鉴权 §3）
  → 新建专属 Agent（ctx.agents.withInitiator；initiator=鉴权所得 principal；
     独立 session，cwd/工作区=Config；cua-mcp/ACP fresh-agent 先例）
  → agent/created → disclosure.track 自动装 default:hidden deny（现成钩子，零特判）
  → tools/list = visible(agent.scope) 投影（projectToolSchema 同一函数，单源）
  → tools/call → tools 服务 execute 路径（权限门控/审批/日志全现成）
  → 断连 / idle 超时（Config，默认 30min）/ 服务端关停
  → 在途调用 settle → agent dispose（cua-mcp dispose 先例）
  → restrict scope effect 自动释放 + session 授权释放（零引用计数，原生语义）
```

- **Fresh agent only, no attach to existing sessions** (M1/M2): one session with two owners (internal user + external client) needs an independent threat model for write interleaving/approval ownership/log semantics, reserved for M3 evaluation (decision point B). ACP's resume capability is an agent-level protocol surface and does not conflict with this draft's tool-level exposure.
- **Tool name mapping**: the external name = the tool's original name (kb_search etc.); the namespace is isolated by the MCP serverName, naturally becoming `mcp__<server>__<name>` on the client side (cua-mcp precedent: mcp__dsh_cua__cua_run_code). No private prefix, no change to registered tool names.
- **Single-sourced schema projection**: the same projectToolSchema(definition,false) as the internal model surface (index.ts:153); escalation field handling follows the cua-mcp precedent — a deployment without an approval response surface omits escalation fields and rejects calls outright (enforced at execution, not merely hiding the schema).

### 2.3 Dynamic disclosure + list_changed (external forwarding of the B' projection)

- Subscribe to that agent scope's `tools/change` (the existing event after the coordinator re-installs restrict) → debounce (Config, default 100ms, merging skill-unlock bursts) → `notifications/tools/list_changed`.
- The external client's model loads a skill (if the `skill` tool is in the projection) → skill-invocation / skill/reference-read session events → coordinator unlock → tools/change → list_changed — **exactly the same event chain as internal sessions**; the MCP server makes no unlock decision of its own.
- **Client-difference fallback**: some clients do not respond to list_changed (principle draft §4 Cursor forum evidence); the DSH own client responds ✓ (connection.ts:392). Fallback = a static snapshot at initialize + documentation stating "reconnect to refresh"; no polling fallback (the same philosophy as autoRefresh:false).
- **External benefit is isomorphic to internal**: internal B' saves this repository's model tokens; external exposure saves **external client context** — the external model sees only the entry group by default (KB example: 5 entries instead of the full 34), unlocking on demand. One projection mechanism, two beneficiaries, zero second logic.

---

## 3. Authentication and trust domain (explicit threat model)

Repository rule "One authorization principal inside one declared trust domain": a managed DSH trusted platform forwards JWTs without derived credentials — **external MCP clients are not that declared trust domain**; they are an independent trust domain requiring explicit authentication (this draft is its threat-model design; implementation still needs user approval, the security opt-in repository rule).

| Transport | Trust boundary | Authentication design |
|---|---|---|
| stdio local | Process-launch trust (whoever can spawn has authority, same as cua-mcp today) | No extra network authentication; documentation states "stdio = local process trust" |
| Streamable HTTP | Network exposure, independent trust domain | **bearer token**: issued by the owner (stored via the credentials capability), bound to principal + expiry + revocable; AuthenticationProvider maps token→PeerScope (the connection.authentication registration surface exists, relayAuthenticator precedent); no token/revoked/expired → initialize rejected |
| police edition | Police intranet zero trust | **mTLS client certificate** (reusing the mobile P1 same-source cert seam: police CA + transport-layer admission), certificate subject→principal; either-or with bearer per deployment Config |

- **Single principal**: after the token/certificate maps to the owner PeerScope, the execute layer enforces existing role/resource permissions; **no new derived credentials, no replicated permission policy** (repository rule); the MCP connection Agent's initiator = that principal, so session-log ownership is clear.
- **Gating stays orthogonal and unchanged**: requireGuardian/dim/proactive/backend authorization all live in the execute layer; a hard call to a masked tool → UNKNOWN_TOOL fail-closed (consistent with internal); **schema omission is not enforcement, execution rejection is** (repository rule "Enforce a decision in the operation that makes it", cua-mcp escalation precedent).
- **Approval forwarding**: a call triggering approval → the interaction service → the owner (Web exists); M3 adds elicitation forwarding (cua-mcp consent precedent, when the client supports it) + **mobile push coordination** (P1 push three events: an MCP call triggers approval → the owner's phone receives an "approval needed" notification → phone approves → the call continues); approval timeout → rejection (fail-closed).
- **Audit**: the connection Agent has a real session → full tool-call logging (the model-visible ⟺ logged repository rule is satisfied automatically); connection lifecycle (initialize/auth success-failure/disconnect) emits session events; a revoked token takes effect immediately for new connections, and an in-flight turn is not interrupted by credential expiry (the managed-integration precedent semantics of the repository rule).
- **Exposure policy Config**: `exposure: 'disclosure-projection' (default) | 'allowlist' | 'full'`. Default = the B' projection; full (automation full set) requires explicit configuration and execute gating applies as usual; **no second disclosure logic bypassing the coordinator is provided**. The guardian exception does not apply to MCP connection Agents (not guardian sessions, deny installed by default).

---

## 4. Coexistence with B' without conflict (argument)

1. **Single source**: the MCP server reads the tools service's visible(scope) assembly, not the full registry, and replicates no disclosure mapping; the B' coordinator is the sole disclosure owner.
2. **Zero special-casing**: the coordinator treats MCP connection Agents and internal sessions alike (agent/created auto-tracks); the MCP server changes not one line of coordinator code.
3. **Native lifecycle**: restrict = scope effect, released automatically on agent dispose; MCP disconnect→dispose→release, no second cleanup/reference counting.
4. **Consistent fallback semantics**: coordinator failure → no masking (visible) applies equally to the external projection. Acceptability argument: the token-economy layer is not a security boundary (principle draft §5.5 final); the external security boundary = authentication (§3) + execute gating; a projection failure at most burns extra external tokens, never escalates privilege.
5. **R1/R2 apply externally too**: skill/reference-read is a session-level event; the external Agent's skill reads go through the same tool-skill entry → the same unlock granularity.
6. **Zero internal regression impact**: B' token projection measured comparison (internal session assembly unchanged), guardian full set unchanged, parallel multi-connection per-scope masks do not interfere (the existing restrict intersection-inheritance semantics).
7. **No confusion with option C**: tools do not cross processes; the MCP server is an adapter, not a tool host; the global-connection defect of "MCP≠on-demand" (dataops-managed today) is solved by per-connection agent binding, not by moving internal tools out.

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
| M1 | stdio generic exposure | New package (§2.1 placement): fresh agent per connection + initialize static projection + tools/call through the execute path + session logging + idle dispose; stdio process trust, no network authentication; standalone profile bundle mount | packages/mcp/mcp-server (or experimental/agent-mcp) + bundle row |
| M2 | Dynamic disclosure + HTTP authentication | tools/change→list_changed (debounced); Streamable HTTP + bearer token (issuance/revocation/expiry management surface, owner settings); AuthenticationProvider mapping; connection audit events | same as above + credentials management surface + connection.authentication registration |
| M3 | Approval forwarding + police + evaluation items | elicitation approval forwarding + mobile push coordination (depends on the mobile P1 push chain); police mTLS (reusing the P1 cert seam); attach-to-existing-session evaluation (independent threat model); OAuth 2.1 full-flow evaluation (the MCP spec authentication framework, starting with bearer) | same as above + interaction wiring + police deployment configuration |

Dependencies: M1 has no prerequisite (B' landed ✓, cua-mcp precedent ✓); M2 depends on M1; M3 approval coordination depends on the mobile P1-B push chain (separate draft), mTLS depends on P1-C police CA/relay (separate draft) — cross-draft dependencies are registered explicitly and do not block M1/M2.

### 6.2 Acceptance criteria

1. **M1 real external connection**: a real Codex/Claude Code connection → tools/list = the default disclosure projection (KB example 5 entries, assembly projection measured not estimated) → calling kb_search succeeds and the session log reconstructs → a hard call to a masked tool returns UNKNOWN_TOOL → after disconnect the agent disposes (log + restrict release evidenced).
2. **M2 dynamic**: the external model loads the KB skill → list_changed → the client re-fetches and sees the new group; reading a graph ref → the kg group unlocks (R2 granularity effective externally); clients not responding to list_changed get the static fallback + documentation; HTTP with no token/revoked token/expired token all rejected; token→principal mapping correct (execute gating distinguished by identity, evidenced).
3. **M3 approval**: a call triggering approval → owner phone push approval → the call continues; the elicitation client forwarding path; approval timeout rejection fail-closed; police mTLS handshake + certificate principal evidenced.
4. **Coexistence regression**: internal session B' token projection measured comparison unchanged; guardian session full set unchanged; parallel multi-MCP-connection masks do not interfere; under coordinator-failure fallback the execute gating still rejects privilege-escalating calls (security boundary evidenced).
5. **Resource lifecycle**: idle timeout dispose; release after in-flight calls settle (cua-mcp precedent semantics); the concurrent-connection cap Config takes effect.

---

## 7. Risk list

| # | Risk | Fact/evidence | Countermeasure |
|---|---|---|---|
| 1 | External clients do not respond to list_changed | Cursor forum evidence (principle draft §4) | Static snapshot fallback + documentation; no polling/meta-tool fallback built |
| 2 | Long-connection Agent resource occupancy | One Agent + session per connection (isomorphic to cua-mcp) | Idle timeout + concurrency cap Config; dispose settle semantics |
| 3 | Token leakage | HTTP bearer independent trust domain | Expiry + revocation effective immediately + TLS; police uses mTLS; revocation management surface visible to the owner |
| 4 | Approval timeout experience | External calls wait for owner approval | Timeout fail-closed + explicit error; mobile push shortens response (P1 coordination) |
| 5 | Sensitive results leaving the domain | Tool results flow to external client models | Exposure policy Config (default projection/allowlist) + execute gating + full audit; the egress boundary = the owner-authorized principal, same trust semantics as remote-connection |
| 6 | External model prompt injection | Tool arguments come from untrusted external models | Wire-boundary JSON validation (repository rule: model/tool JSON and wire boundaries must validate at runtime); escalation fields rejected on call (cua-mcp precedent) |
| 7 | experimental→base promotion governance | Repository rule experimental private by default | Decision point A explicitly rules the placement; promotion goes through the public-exception approval |
| 8 | Overlap confusion with the ACP surface | ACP = agent-level automation protocol (fresh agents/resume/permission) | This draft = tool-level exposure; documentation draws the line: "drive an agent" uses ACP, "use DSH tools" uses the MCP server; no overlap before the attach evaluation |

---

## 8. ADR summary + review decision points

- **ADR-M-1 External exposure = a tool-level MCP server with fresh agent per connection**, generalizing the cua-mcp precedent; agent-level automation still belongs to ACP, not rebuilt.
- **ADR-M-2 Single disclosure source = the B' projection**: the MCP server is a thin adapter, tools/list = visible(scope), the unlock event chain fully same-sourced with internal; no second disclosure/meta-tool built (option D not chosen).
- **ADR-M-3 Dynamic = list_changed notification-driven** (the DSH client verified responsive), static fallback for non-responding clients; no polling.
- **ADR-M-4 Authentication = transport-tiered**: stdio process trust / HTTP bearer→principal / police mTLS; single principal, execute gating orthogonal and unchanged, approval fail-closed.
- **ADR-M-5 Lifecycle = native scope effect**: disconnect→dispose→restrict auto-release, zero reference counting, zero second cleanup path.
- **ADR-M-6 Tools do not cross processes** (the option C boundary held): none of the write-authority/credential/skill-awareness three bridge costs occurs.

**Review decision points** (need lead/user ruling):
- **A. Package placement**: recommended packages/mcp/mcp-server (base capability, dual to client); alternative experimental/agent-mcp incubation then promotion. Explicit approval of the public surface is required (the security opt-in repository rule).
- **B. fresh-only vs attach**: recommended M1/M2 fresh agent only; attach to existing sessions reserved for M3 independent threat-model evaluation (the two-session-owner problem).
- **C. HTTP authentication start**: recommended bearer token (owner issuance/revocation, the existing credentials capability); the OAuth 2.1 full flow (MCP spec framework) reserved for M3 evaluation, not built heavy in the first phase.
- **D. Default exposure policy**: recommended disclosure-projection (the B' projection); full only via explicit Config (automation scenarios), allowlist for police/team whitelist deployments.
- **E. Mount edition**: recommended personal not mounted by default, team/police projected on demand (the same governance precedent as the mobile-bridge edition pre-mount difference).

---

## 9. Evidence and source-reading paths

In-repository source reading (/root/projects/deepseek-harness-plus, master, 2026-12-10):
- packages/core/tools/src/index.ts:148-166 (systemPrompt.tools assembly + DisclosureCoordinator wiring + agent/created track/agent/disposed release), :274-304 (restrict semantics/disposer/reserved names); disclosure.ts:219-240 (sections parsing), :309 (skill/reference-read consumption); git #738.
- packages/skill/tool-skill/src/index.ts:193 (reference-read event append).
- packages/mcp/mcp-client/src/connection.ts:388-393 (listChanged autoRefresh:false + onChanged refreshTools); index.ts:9-13, :53-57 (effect-scoped + agent-scoped namespace).
- packages/experimental/cua-mcp/src/server.ts:1-60 (one connection one Agent/Server dynamic list/consent/ESCALATION_FIELDS execution rejection/dispose settle); README.md (stdio standalone profile, the connecting side owns the model); package.json:78 (@modelcontextprotocol/server 2.2.0).
- packages/acp/README.md (automation-only fresh agents, resume, permission prompts); packages/client/connection/src/authentication.ts (AuthenticationProvider registration surface); mobile-bridge/src/index.ts:169, :865-870 (relayAuthenticator precedent).
- packages/mcp/ directory (account/client/manager/resources, no server package); packages/bundle/plus/package.json dshPlus.editions (mount governance precedent).
- Principle draft /root/projects/reports/mcp-agent-scoped-ondemand-principle.md (§2 native seams, §3 option C boundary, §4 industry comparison, §5 B' final, §11 approval record).

Evidence limits: external client list_changed behavior differences cite the forum evidence collected in the principle draft, not re-tested one by one; the @modelcontextprotocol/server 2.2.0 low-level Server's dynamic-list capability rests on cua-mcp comments and implementation, to be re-checked against SDK documentation during M1 implementation; attach to existing sessions, OAuth 2.1, and elicitation approval forwarding are all M3 evaluation items, and this draft makes no implementation assertion about them.

(Time disclosure: the task's 10min cap was exceeded by verification + drafting, already disclosed to the lead in the milestone message.)