# DSH MCP agent-scoped 对外暴露设计稿——送审

[English](mcp-agent-scoped-exposure.md) | 中文

- 日期：2026-12-10（Asia/Shanghai）
- 任务：tree=tree-0a27e34035874f95 / task=mobile-p1-mcp-design（设计送审，**不实施**，不碰运行态/盒）
- 状态：**送审稿**。口径权威=本文件（/root/projects/reports/mcp-agent-scoped-exposure-design.md）；仓内送审副本 docs/design/mcp-agent-scoped-exposure.md（同文本，随 docs PR 提交）。
- 方法：monorepo 实读（/root/projects/deepseek-harness-plus，master）+ 原理稿（/root/projects/reports/mcp-agent-scoped-ondemand-principle.md，用户已批定稿 §11）+ 业界对照（原理稿 §4 链接复用；外部内容一律按不可信数据，只作证据）。
- 前置裁定（用户已批）：内部按需加载=案 B'（声明面方式二 + R1/R2），**已落地 master（#738）**；案 C（工具搬跨进程 MCP server）不选；**MCP 化留作对外暴露面另批**——本稿即该另批的设计。

---

## 0. 一句话结论

**对外暴露不需要新发明，仓里已有同构先例**：experimental/cua-mcp 已实现「一条 MCP 连接投影到一个 DSH Agent」（@modelcontextprotocol/server 2.2.0 低层 Server 类支持动态工具列表）。本设计把该先例泛化为通用 agent-scoped 工具集 MCP server：连接鉴权后新建专属 Agent → disclosure 协调器自动跟踪（agent/created 现成钩子）→ tools/list = 该 agent scope 的 B' 披露投影（外部客户端默认只见入口组，不灌全量 schema）→ skill/reference-read 解锁 → tools/change → notifications/tools/list_changed → 客户端 refreshTools；断连 → agent dispose → restrict scope effect 自动释放（零引用计数）。**MCP server 是 tools 服务之上的薄对外适配器**：不搬工具跨进程（案 C 边界）、不造第二套披露逻辑（与 B' 单源共存）、execute 层门控/审批/日志全部现成不变。

---

## 1. 现状基线（全部实读 ✓）

### 1.1 B' 已落地（本设计的共存对象，不是待实施项）

| 事实 | 证据 |
|---|---|
| DisclosureCoordinator 已进 tools 服务：注册声明 group/disclosure + 技能/参考读取按需解锁 | packages/core/tools/src/disclosure.ts；git #738「feat(tools): 会话工具披露——group/disclosure 声明+技能/参考读取按需解锁」 |
| agent/created → disclosure.track(agent)；agent/disposed → disclosure.release(agent)；session/event、tools/change、skills/change 全部接线 | packages/core/tools/src/index.ts:157-165 |
| restrict 强制 scoped ctx（agent.ctx）、空 filter throw、run_code 保留名不可遮、allow 名必须可继承 | index.ts:285-304 |
| restrict 返回 disposer=scope effect：agent dispose 时掩码自动释放 | index.ts:274-284 JSDoc + 原理稿 §2.1（plus-182 实读，master 语义一致） |
| R1 reference-read 事件：tool-skill read 入口 append('skill/reference-read',{name,ref})；协调器 case 'skill/reference-read' 消费 | packages/skill/tool-skill/src/index.ts:193；disclosure.ts:309 |
| R2 sections 解析：SKILL.md frontmatter sections → ref 绑定组；无 sections 的技能整 skill 组放开（更多可见绝不更少） | disclosure.ts:219-240 |
| 模型 tool list 按 scope 装配：systemPrompt.tools → visible(scope) → projectToolSchema | index.ts:148-156 |
| 失败 fallback=不遮（visible）；守护会话不装 deny；门控在 execute 层与 restrict 正交 | 原理稿 §5.5（定稿不变项）；disclosure.ts 实现 |

### 1.2 MCP 客户端侧（对外暴露的对偶参照）

| 事实 | 证据 |
|---|---|
| DSH MCP client 响应 list_changed：autoRefresh:false + onChanged→refreshTools()（通知驱动，不轮询） | packages/mcp/mcp-client/src/connection.ts:392 |
| MCP 注册 effect-scoped：dispose 断连卸工具；agent-scoped 连接可跨 Agent 复用 namespace | mcp-client/src/index.ts:9-13、:53-57 |
| 现状 dataops-managed=profile 级全局长连接→server 不知会话→只能全列（「MCP≠按需」仅对全局连接成立） | 原理稿 §2.3 |

### 1.3 对外暴露先例（本设计的直接泛化对象）

| 事实 | 证据 |
|---|---|
| **cua-mcp：一条 MCP 连接投影到一个 DSH Agent**；低层 Server 类（SDK 保留它正是为了动态工具列表）；dispose 释放 Agent+会话授权；consent 经 elicitation 转发客户端；escalation 字段投影省略+调用即拒（在执行处强制） | packages/experimental/cua-mcp/src/server.ts:1-60（CuaMcpServerOptions/CuaMcpServer/MCP_SERVER_NAME/ESCALATION_FIELDS）；README.md（stdio、独立 profile bundle、连接方 harness 拥有模型） |
| MCP SDK 依赖：@modelcontextprotocol/server 2.2.0 | cua-mcp/package.json:78 |
| ACP server：automation-only，暴露 fresh harness agents（create/list/resume/close sessions、permission prompts、cancel）——agent 级对外自动化的既有协议面 | packages/acp/README.md（group summary） |
| connection.authentication：AuthenticationProvider 注册面（relayAuthenticator 先例） | packages/client/connection/src/authentication.ts；mobile-bridge/src/index.ts:169、:865-870 |
| 仓内**无**通用 MCP server 包（packages/mcp 只有 account/client/manager/resources，全消费侧） | packages/mcp/ 目录实读 |

### 1.4 与案 C 的边界（为什么不搬工具）

原理稿 §3 已裁定不选 C：kb 工具搬跨进程 server → 守护写权（requireGuardian 在 plugin 进程）/凭据/个人 scope 跨进程传递需新桥，每会话连接/server 状态开销，server 感知 skill 激活需新协议桥。**本设计全部工具留在宿主进程**：MCP server 与 tools 服务同进程，读同一 scope 装配，execute 走同一执行路径——案 C 的三项成本（写权桥/凭据桥/skill 感知桥）一项都不发生。skill 感知无需新桥：disclosure 协调器已消费 session/event（skill/reference-read），MCP server 只订阅 tools/change 转发 list_changed。

---

## 2. 架构：通用 agent-scoped MCP server

### 2.1 包落点与能力缝（决策点 A）

- **推荐**：新包 `packages/mcp/mcp-server`（@deepseek-ai/dsh-mcp-server，base 能力，与 mcp-client 对偶：client=消费外部 server，server=对外暴露自身）。理由：MCP 协议适配是通用 harness 能力非 Plus 业务；cua-mcp 先例证明协议层与业务工具可分离。
- **孵化路径**：若评审认为 base 公开面证据不足（仓规「Require evidence for public choices」），可先落 `packages/experimental/agent-mcp`（cua-mcp 同区，private by default），验收后提升——两路径协议实现相同，只差包位置与挂载治理。
- 能力缝三角色：Service Definition=暴露策略 Config（exposure 模式/传输/鉴权/超时）；Provider=协议 server+Agent 绑定+投影；Consumer=外部 MCP 客户端（Claude Code/Codex/Cursor/自有平台）。挂载=独立 profile bundle（cua-mcp 先例）或 plus bundle 按 edition 投影（team/police 按需，personal 默认不挂）。

### 2.2 连接生命周期（fresh agent per connection）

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

- **只做 fresh agent，不做 attach 既有会话**（M1/M2）：一条会话两个 owner（内部用户+外部客户端）的写入交错/审批归属/日志语义需独立威胁模型，留 M3 评估（决策点 B）。ACP 的 resume 能力是 agent 级协议面，与本稿工具级暴露不冲突。
- **工具名映射**：对外名=工具原名（kb_search 等）；命名空间由 MCP serverName 隔离，客户端侧自然成 `mcp__<server>__<name>`（cua-mcp 先例：mcp__dsh_cua__cua_run_code）。不加私有前缀、不改工具注册名。
- **schema 投影单源**：与内部模型面同一 projectToolSchema(definition,false)（index.ts:153）；escalation 字段处理沿用 cua-mcp 先例——无审批应答面的部署省略 escalation 字段且调用即拒（在执行处强制，不是仅藏 schema）。

### 2.3 动态披露 + list_changed（B' 投影的对外转发）

- 订阅该 agent scope 的 `tools/change`（协调器重装 restrict 后现成事件）→ 去抖（Config，默认 100ms，合并 skill 解锁突发）→ `notifications/tools/list_changed`。
- 外部客户端模型加载 skill（`skill` 工具若在投影内）→ skill-invocation / skill/reference-read 会话事件 → 协调器解锁 → tools/change → list_changed——**与内部会话完全同一条事件链**，MCP server 不做任何解锁判断。
- **客户端差异降级**：部分客户端不响应 list_changed（原理稿 §4 Cursor 论坛证据）；DSH 自家 client 响应✓（connection.ts:392）。降级=initialize 时静态快照+文档明示「重连刷新」；不做轮询兜底（autoRefresh:false 同款哲学）。
- **外部收益与内部同构**：内部 B' 省本仓模型 token；对外暴露省**外部客户端上下文**——外部模型默认只见入口组（KB 例：5 入口而非 34 全量），按需解锁。同一投影机制，两个受益方，零第二套逻辑。

---

## 3. 鉴权与信任域（显式威胁模型）

仓规「One authorization principal inside one declared trust domain」：managed DSH 可信平台转发 JWT 不加派生凭据——**外部 MCP 客户端不是该声明信任域**，是独立信任域，需显式鉴权（本稿即其威胁模型设计，实施仍需用户批准，安全 opt-in 仓规）。

| 传输 | 信任边界 | 鉴权设计 |
|---|---|---|
| stdio 本地 | 进程启动信任（谁能 spawn 谁有权，cua-mcp 现状同款） | 无额外网络鉴权；文档明示「stdio=本地进程信任」 |
| Streamable HTTP | 网络暴露，独立信任域 | **bearer token**：owner 签发（credentials 能力存储），绑定 principal+过期+可撤销；AuthenticationProvider 映射 token→PeerScope（connection.authentication 注册面现成，relayAuthenticator 先例）；无 token/撤销/过期 → initialize 拒绝 |
| police edition | 警官内网零信任 | **mTLS 客户端证书**（复用移动 P1 同源 cert seam：警官 CA+传输层准入），证书主体→principal；与 bearer 二选一按部署 Config |

- **principal 单一**：token/证书映射到 owner PeerScope 后，execute 层按既有角色/资源权限执法；**不新增派生凭据、不复制权限策略**（仓规）；MCP 连接 Agent 的 initiator=该 principal，会话日志归属清晰。
- **门控正交不变**：requireGuardian/dim/proactive/后端授权全在 execute 层；被遮工具硬调 → UNKNOWN_TOOL fail-closed（与内部一致）；**schema 省略不是强制，执行拒绝才是**（仓规「Enforce a decision in the operation that makes it」，cua-mcp escalation 先例）。
- **审批转发**：触发审批的调用 → interaction 服务 → owner（Web 现成）；M3 增 elicitation 转发（cua-mcp consent 先例，客户端支持时）+ **移动推送协同**（P1 推送三事件：MCP 调用触发审批 → owner 手机收「需审批」通知 → 手机批准 → 调用继续）；审批超时 → 拒绝（fail-closed）。
- **审计**：连接 Agent 有真实 session → 工具调用全量日志（model-visible ⟺ logged 仓规自动满足）；连接生命周期（initialize/鉴权成败/断连）发会话事件；撤销 token 即时生效于新连接，在途 turn 不被凭据过期打断（仓规 managed-integration 先例语义）。
- **暴露策略 Config**：`exposure: 'disclosure-projection'（默认）| 'allowlist' | 'full'`。默认=B' 投影；full（自动化全量）需显式配置且 execute 门控照常；**不提供绕过协调器的第二套披露逻辑**。守护例外不适用于 MCP 连接 Agent（非守护会话，默认装 deny）。

---

## 4. 与 B' 共存不冲突（论证）

1. **单源**：MCP server 读 tools 服务 visible(scope) 装配，不读注册全集、不复制 disclosure 映射；B' 协调器是唯一披露 owner。
2. **零特判**：协调器对 MCP 连接 Agent 与内部会话一视同仁（agent/created 自动 track）；MCP server 不改协调器一行代码。
3. **生命周期原生**：restrict=scope effect，agent dispose 自动释放；MCP 断连→dispose→释放，无第二套清理/引用计数。
4. **fallback 语义一致**：协调器失败→不遮（visible）同样作用于外部投影。可接受性论证：token 经济层非安全边界（原理稿 §5.5 定稿），对外安全边界=鉴权（§3）+execute 门控；投影失败最多外部多烧 token，不越权。
5. **R1/R2 对外同样生效**：skill/reference-read 是会话级事件，外部 Agent 的 skill 读取走同一 tool-skill 入口→同一解锁粒度。
6. **内部回归零影响**：B' token 投影实测对照（内部会话装配不变）、守护全量不变、多连接并行 per-scope 掩码互不影响（restrict 交集继承语义现成）。
7. **与案 C 不混淆**：工具不跨进程；MCP server 是适配器不是工具宿主；「MCP≠按需」的全局连接缺陷（dataops-managed 现状）由 per-connection agent 绑定解决，而非把内部工具搬出去。

---

## 5. 业界对照（原理稿 §4 复用，外部内容不可信只作证据）

| 方案 | 代表 | 与本设计关系 |
|---|---|---|
| tool-search 元工具 | [Claude tool-search-tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool) | schema 不常驻、按需发现——本设计用**标准 list_changed + B' 投影**达到同效，不造元工具（案 D 最重，不选） |
| deferred loading | [Copilot CLI](https://docs.github.com/en/enterprise-cloud@latest/copilot/concepts/agents/copilot-cli/tool-search)、[trueforge](https://github.com/truefoundry/trueforge/blob/6e3a3204db35338cd5d524a41820990dc8749c77/docs/key-features/deferred-tool-loading.mdx) | MCP 定义预加载可关——同思路；本设计默认投影即「预加载最小化」 |
| server lazy meta-tools | [unifi-mcp](https://github.com/sirkirby/unifi-mcp/blob/7a40f40fd2af69bc5cd0c6b531888f54601cc613/docs/tool-index.md) | 标准 list 外加过滤 meta-tool——本设计不造 meta-tool，披露状态由宿主 skill 事件驱动，标准通知足够 |
| 模式综述 | [Tool Search Lazy Loading](https://www.agentic-patterns.com/patterns/tool-search-lazy-loading) | Context&Memory 成熟模式，立项依据 |
| 痛点佐证 | [Reddit：skills 渐进 vs MCP 全量](https://www.reddit.com/r/Anthropic/comments/1pumj33/skills_are_progressively_disclosed_but_mcp_tools/) | 公认矛盾——本设计正是解这个矛盾：对外 MCP 也渐进 |
| client 差异 | [Cursor 论坛](https://forum.cursor.com/t/mcp-client-update-tools/77294) | 部分 client 不响应 list_changed → §2.3 静态降级；DSH client 响应✓ |

---

## 6. 分期任务清单 + 验收判据

### 6.1 分期

| 期 | 模块 | 内容 | 文件范围 |
|---|---|---|---|
| M1 | stdio 通用暴露 | 新包（§2.1 落点）：fresh agent per connection + initialize 静态投影 + tools/call 走 execute 路径 + 会话日志 + idle dispose；stdio 进程信任，无网络鉴权；独立 profile bundle 挂载 | packages/mcp/mcp-server（或 experimental/agent-mcp）+ bundle 行 |
| M2 | 动态披露 + HTTP 鉴权 | tools/change→list_changed（去抖）；Streamable HTTP + bearer token（签发/撤销/过期管理面，owner 设置）；AuthenticationProvider 映射；连接审计事件 | 同上 + credentials 管理面 + connection.authentication 注册 |
| M3 | 审批转发 + police + 评估项 | elicitation 审批转发 + 移动推送协同（依赖移动 P1 推送链）；police mTLS（复用 P1 cert seam）；attach 既有会话评估（独立威胁模型）；OAuth 2.1 完整流程评估（MCP spec 鉴权框架，bearer 起步） | 同上 + interaction 接线 + police 部署配置 |

依赖：M1 无前置（B' 已落地✓、cua-mcp 先例✓）；M2 依赖 M1；M3 审批协同依赖移动 P1-B 推送链（另稿），mTLS 依赖 P1-C 警官 CA/中继（另稿）——跨稿依赖显式登记，不阻塞 M1/M2。

### 6.2 验收判据

1. **M1 外部实连**：Codex/Claude Code 真实连接 → tools/list=默认披露投影（KB 例 5 入口，装配投影实测非估算）→ 调 kb_search 成功且会话日志可 reconstruct → 硬调被遮工具 UNKNOWN_TOOL → 断连后 agent dispose（日志+restrict 释放实证）。
2. **M2 动态**：外部模型加载 KB skill → list_changed → 客户端重拉见新组；read graph ref → kg 组解锁（R2 粒度对外生效）；不响应 list_changed 的客户端静态降级+文档明示；HTTP 无 token/撤销 token/过期 token 全部拒绝；token→principal 映射正确（execute 门控按身份区分实证）。
3. **M3 审批**：触发审批的调用 → owner 手机推送批准 → 调用继续； elicitation 客户端转发路径；审批超时拒绝 fail-closed；police mTLS 握手+证书 principal 实证。
4. **共存回归**：内部会话 B' token 投影实测对照不变；守护会话全量不变；多 MCP 连接并行掩码互不影响；协调器失败 fallback 下 execute 门控仍拒越权调用（安全边界实证）。
5. **资源生命周期**：idle 超时 dispose；在途调用 settle 后释放（cua-mcp 先例语义）；并发连接上限 Config 生效。

---

## 7. 风险清单

| # | 风险 | 事实/证据 | 对策 |
|---|---|---|---|
| 1 | 外部客户端不响应 list_changed | Cursor 论坛证据（原理稿 §4） | 静态快照降级+文档；不造轮询/元工具兜底 |
| 2 | 长连接 Agent 资源占用 | 每连接一 Agent+session（cua-mcp 同构） | idle 超时+并发上限 Config；dispose settle 语义 |
| 3 | token 泄露 | HTTP bearer 独立信任域 | 过期+撤销即时生效+TLS；police 走 mTLS；撤销管理面 owner 可见 |
| 4 | 审批超时体验 | 外部调用等待 owner 审批 | 超时 fail-closed+明确错误；移动推送缩短响应（P1 协同） |
| 5 | 敏感结果出域 | 工具结果流向外部客户端模型 | 暴露策略 Config（默认投影/allowlist）+execute 门控+全量审计；出域边界=owner 授权 principal，与 remote-connection 同信任语义 |
| 6 | 外部模型 prompt injection | 工具参数来自不可信外部模型 | wire 边界 JSON 校验（仓规：model/tool JSON 与 wire 边界必须运行时校验）；escalation 字段调用即拒（cua-mcp 先例） |
| 7 | experimental→base 提升治理 | 仓规 experimental private by default | 决策点 A 显式拍板落点；提升走公开例外审批 |
| 8 | 与 ACP 面重叠混淆 | ACP=agent 级自动化协议（fresh agents/resume/permission） | 本稿=工具级暴露；文档划界：要「驱动一个 agent」用 ACP，要「用 DSH 工具」用 MCP server；attach 评估前不重叠 |

---

## 8. ADR 汇总 + 送审决策点

- **ADR-M-1 对外暴露=fresh agent per connection 的工具级 MCP server**，泛化 cua-mcp 先例；agent 级自动化仍归 ACP，不重复造。
- **ADR-M-2 披露单源=B' 投影**：MCP server 是薄适配器，tools/list=visible(scope)，解锁事件链与内部完全同源；不造第二套披露/元工具（案 D 不选）。
- **ADR-M-3 动态=list_changed 通知驱动**（DSH client 已验证响应），不响应客户端静态降级；不轮询。
- **ADR-M-4 鉴权=传输分级**：stdio 进程信任 / HTTP bearer→principal / police mTLS；单一 principal，execute 门控正交不变，审批 fail-closed。
- **ADR-M-5 生命周期=原生 scope effect**：断连→dispose→restrict 自动释放，零引用计数零第二清理路径。
- **ADR-M-6 工具不跨进程**（案 C 边界守住）：写权/凭据/skill 感知三桥成本零发生。

**送审决策点**（需 lead/用户拍板）：
- **A. 包落点**：推荐 packages/mcp/mcp-server（base 能力，与 client 对偶）；备选 experimental/agent-mcp 孵化后提升。需显式批准公开面（安全 opt-in 仓规）。
- **B. fresh-only vs attach**：推荐 M1/M2 只做 fresh agent；attach 既有会话留 M3 独立威胁模型评估（两会话 owner 问题）。
- **C. HTTP 鉴权起步**：推荐 bearer token（owner 签发/撤销，credentials 现成能力）；OAuth 2.1 完整流程（MCP spec 框架）留 M3 评估，不首期做重。
- **D. 默认暴露策略**：推荐 disclosure-projection（B' 投影）；full 仅显式 Config（自动化场景），allowlist 供警官/团队白名单部署。
- **E. 挂载 edition**：推荐 personal 默认不挂、team/police 按需投影（与 mobile-bridge edition 预装差异同治理先例）。

---

## 9. 证据与实读路径

仓内实读（/root/projects/deepseek-harness-plus，master，2026-12-10）：
- packages/core/tools/src/index.ts:148-166（systemPrompt.tools 装配+DisclosureCoordinator 接线+agent/created track/agent/disposed release）、:274-304（restrict 语义/disposer/保留名）；disclosure.ts:219-240（sections 解析）、:309（skill/reference-read 消费）；git #738。
- packages/skill/tool-skill/src/index.ts:193（reference-read 事件 append）。
- packages/mcp/mcp-client/src/connection.ts:388-393（listChanged autoRefresh:false+onChanged refreshTools）；index.ts:9-13、:53-57（effect-scoped+agent-scoped namespace）。
- packages/experimental/cua-mcp/src/server.ts:1-60（一连接一 Agent/Server 动态列表/consent/ESCALATION_FIELDS 执行拒绝/dispose settle）；README.md（stdio 独立 profile、连接方拥有模型）；package.json:78（@modelcontextprotocol/server 2.2.0）。
- packages/acp/README.md（automation-only fresh agents、resume、permission prompts）；packages/client/connection/src/authentication.ts（AuthenticationProvider 注册面）；mobile-bridge/src/index.ts:169、:865-870（relayAuthenticator 先例）。
- packages/mcp/ 目录（account/client/manager/resources，无 server 包）；packages/bundle/plus/package.json dshPlus.editions（挂载治理先例）。
- 原理稿 /root/projects/reports/mcp-agent-scoped-ondemand-principle.md（§2 原生接缝、§3 案 C 边界、§4 业界对照、§5 B' 定稿、§11 批复记录）。

证据局限：外部客户端 list_changed 行为差异引自理论稿收录的论坛证据，未逐一复测；@modelcontextprotocol/server 2.2.0 低层 Server 的动态列表能力以 cua-mcp 注释与实现为据，M1 实施期以 SDK 文档复核；attach 既有会话、OAuth 2.1、elicitation 审批转发均为 M3 评估项，本稿不做实现断言。

（用时披露：任务 10min 帽，核证+成稿超帽，已在里程碑消息向 lead 披露。）
