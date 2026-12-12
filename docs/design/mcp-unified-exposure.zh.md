# DSH MCP 统一对外暴露设计稿——送审（R1 修订）

[English](mcp-unified-exposure.md) | 中文

- 日期：2026-12-11（Asia/Shanghai）；初稿 2026-12-10。
- 任务：tree=tree-0a27e34035874f95 / task=mcp-unified-revision（设计送审，**不实施**，不碰运行态/盒）。
- 状态：**送审稿 R1**，记录 2026-12-11 用户裁定。本稿取代 2026-12-10 的 agent-scoped 对外暴露设计稿（#796，已被 #821 从 master 撤回）；修订稿落新路径，不复用废案文件名。口径权威=/root/projects/reports/mcp-unified-exposure-design.md；仓内送审副本 docs/design/mcp-unified-exposure.md（同文本，随 docs PR 提交）。
- 方法：monorepo 实读（/root/projects/deepseek-harness-plus，master）+ DataOps 后端只读核证（/root/projects/dataops）+ 原理稿（/root/projects/reports/mcp-agent-scoped-ondemand-principle.md，用户已批定稿 §11）+ 业界对照（原理稿 §4 链接复用；外部内容一律按不可信数据，只作证据）。
- 前置裁定（用户已批）：内部按需加载=案 B'（声明面方式二 + R1/R2），**已落地 master（#738）**；案 C（工具搬跨进程 MCP server）不选。2026-12-11 裁定：对外暴露用后端统一 MCP URL + 统一认证中心 token；KB 与问数 MCP 已是后端统一 server；中心 gateway 是第一版形态，不是后期评估项。同日追问裁定（令牌过期）：MCP 入口直收认证中心 token 每请求代验；API Key 为长期选项；OAuth 2.1 自动刷新留 M3；换得的 JWT 仅调试用。

---

## 0. 一句话结论

**外部 AI 用一条凭据链连一个后端统一 MCP 入口；任何按工作区的 URL 都不需要人工发现或填写。** MCP 入口直收统一认证中心 token 并每请求代验（AuthGuard external-token 扩展 → 现成 verifyExternalAccessToken 链 → 服务端内部签短 JWT 用完即弃），客户端零手动换令牌；后端把 token 映射为万相身份（SSO userinfo claims jh=警号 / gmsfz=身份证号 → 账号匹配），再把连接路由到该人的工作区。分两层：KB/问数检索留在已实现的后端统一 server（`ai/knowledge-mcp`、`ai/data-query/mcp`——不重做）；agent-scoped 会话工具/技能暴露层=后端→工作区中继（mobile-bridge relay 模式），终点是每连接新建专属 Agent 的 MCP server，其 B' 披露投影、execute 门控、断连→dispose→释放语义从废案原样承接不变。stdio 保留为本地开发态可选。工作区侧 server 仍是 tools 服务之上的薄适配器：工具不搬跨进程（案 C 边界）、不造第二套披露逻辑。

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
| connection.authentication：AuthenticationProvider 注册面（relayAuthenticator 先例） | packages/client/connection/src/authentication.ts；mobile-bridge/src/index.ts:199-210、:934-940 |
| 仓内**无**通用 MCP server 包（packages/mcp 只有 account/client/manager/resources，全消费侧） | packages/mcp/ 目录实读 |

### 1.4 DataOps 后端统一 MCP + 认证中心映射（只读核证 ✓）

| 事实 | 证据 |
|---|---|
| 问数 MCP=所有 DSH 工作区共用的一个后端统一 server：路由 `ai/data-query/mcp`（全局前缀 `api`），AuthGuard+PermissionGuard，AllowDshDelegatedAuth+AllowSessionlessAccess，权限点 AI.AGENT_EXECUTE+DATA.RESOURCE_READ | backend/src/ai/ai-data-query-mcp.controller.ts:10-15；backend/src/main.ts:54 |
| 知识库 MCP 同链统一：路由 `ai/knowledge-mcp`，权限点 DSH.KB_FILE_READ；无状态 Streamable HTTP 逐请求；四件只读工具复用 KB 插件 `read-index` 纯函数（与宿主 kb_* 工具同一实现） | backend/src/ai/ai-knowledge-mcp.controller.ts:17-21；ai-knowledge-mcp.service.ts:166-184、:195-357 |
| scope 闸门 fail-closed：`personal\|department\|global\|department/<code>\|personal/<ownerId>`；裸 personal 恒为本人；裸 global 仅管理员（level≤2）；非管理员跨部门/他人 personal 以 KB_SCOPE_FORBIDDEN 拒绝；逐路径 canRead 把 personal 归一到调用者本人、任何异常即拒 | ai-knowledge-mcp.service.ts:42-48、:363-394、:400-414；kb-scope-policy.ts:77-91、:103-112 |
| 认证中心 token→身份映射：POST `auth/certlogin` {accessToken, loginType pki\|qrcode} → verifyExternalAccessToken 调 SSO `/oauth2/userinfo`（claims jh=警号、gmsfz=身份证号、username）→ findExternalSsoUser 按 idNumber→oaNumber→username 匹配（多命中拒绝）→ 警官目录补全/建号 → 签发 DataOps JWT | backend/src/auth/auth.controller.ts:142-163；auth.service.ts:997-1103、:933-977、:1188-1264；dto/cert-login.dto.ts |
| Bearer 受理：AuthGuard 先查撤销，再验 DataOps JWT（或 DSH delegated token）；sessionless 路由不要求浏览器会话存活，但签名/过期/撤销/权限逐请求全校验 | backend/src/auth/auth.guard.ts:143-170、:200-213 |
| AuthGuard 现行接受面：Bearer=DataOps JWT 或 DSH delegated token；Basic api-client 凭据要求路由带 PrincipalSafe 标记，MCP controller 未带；认证中心原始 token 今日不被 MCP 路由受理 | backend/src/auth/auth.guard.ts:128-170、:248-256；ai-knowledge-mcp.controller.ts:17-21 |
| 每请求外部 token 代验先例（资源 SDK 路由）：`x-dataops-external-token` 头 → verifyExternalAccessToken → jh/gmsfz claims → 启用账号匹配 → principal；严格模式只接受外部统一认证 token | backend/src/external-resource-sdk/sdk-secondary-auth.service.ts:29、:84-128、:303-337 |
| 身份→工作区路由先例：Nginx auth_request 解析绑定 (userId, workspaceId, authTabId) 的 per-tab 令牌，返回工作区上游地址+internal token+runtime bearer；owner 服务端复核 | backend/src/ai/ai-dsh-route.controller.ts:17-60 |
| 中继先例：relayAuthenticator(marker, peer) 注册 AuthenticationProvider；relayToLocalWeb 把单条请求转发到本地 loopback web，流感知（SSE） | downstream/packages/plugins/mobile-bridge/src/index.ts:199-210、:222-267、:934-940 |
| 本地开发后端（3101）只读实测：initialize 返回 @dataops/knowledge 0.1.0（协议 2025-06-18、tools.listChanged 能力）；KB tools/list=四件工具；问数 tools/list=超管视角 29 件；无 token/坏 token→401；GET→405 JSON-RPC -32000；响应为 SSE 帧 | 2026-12-11 本地实测（admin 账号；非管理员 scope 拒绝路径为源码核证 kb-scope-policy.ts:77-91，实测确认归部署对接方） |

### 1.5 与案 C 的边界（为什么不搬工具）

原理稿 §3 已裁定不选 C：kb 工具搬跨进程 server → 守护写权（requireGuardian 在 plugin 进程）/凭据/个人 scope 跨进程传递需新桥，每会话连接/server 状态开销，server 感知 skill 激活需新协议桥。**本设计工作区工具全部留在宿主进程**：工作区 MCP server 与 tools 服务同进程，读同一 scope 装配，execute 走同一执行路径——案 C 的三项成本（写权桥/凭据桥/skill 感知桥）一项都不发生。skill 感知无需新桥：disclosure 协调器已消费 session/event（skill/reference-read），MCP server 只订阅 tools/change 转发 list_changed。KB/问数检索是已在后端侧的刻意例外：它以调用者 principal 读共享索引，根本不需要工作区进程。

---

## 2. 架构：后端统一入口 + 工作区中继（第一版形态）

### 2.1 部署形态与分层（决策点 A，修订）

- **统一入口是第一版形态**：外部 AI 按能力各配一个后端 URL；废案「每工作区 endpoint 起步」推荐撤回。中心 gateway 不是 M3 评估项。
- **L1 检索层（已实现，不重做）**：KB 与问数留在后端统一 server（§1.4）。它们已以调用者 principal 读共享 KB 索引与 DataOps 资源；搬进工作区会重新制造案 C 成本。
- **L2 agent-scoped 层（本设计的新工作）**：后端中继入口（拟议路由 `ai/agent-tools-mcp`，仅设计未实现）鉴权调用者、路由到该人的工作区（ai-dsh-route 绑定先例），把 MCP 帧中继到工作区 agent-scoped server（mobile-bridge relay 模式：marker 担保请求、流感知转发）。
- **工作区侧 server 落点（推荐不变）**：新包 `packages/plus/mcp-server`（@sparkelf/dsh-mcp-server，base 能力，与 mcp-client 对偶：client=消费外部 server，server=对外暴露自身），或先落 `packages/experimental/agent-mcp`（cua-mcp 同区，private by default）孵化后提升——两路径协议实现相同。server 挂在中继之后，绝不做公开的每工作区 endpoint。**stdio 本地开发态保留为 M1 可选**（同一协议实现，进程启动信任）。
- 能力缝三角色不变：Service Definition=暴露策略 Config（exposure 模式/传输/鉴权/超时）；Provider=协议 server+Agent 绑定+投影；Consumer=外部 MCP 客户端（Claude Code/Codex/Cursor/自有平台）经统一入口接入。挂载=独立 profile bundle（cua-mcp 先例）或 plus bundle 按 edition 投影（team/police 按需，personal 默认不挂）。

### 2.2 连接生命周期（fresh agent per connection，增加中继一跳）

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

- **只做 fresh agent，不做 attach 既有会话**（M1/M2）：一条会话两个 owner（内部用户+外部客户端）的写入交错/审批归属/日志语义需独立威胁模型；attach/老会话支持是 M3 评估项（决策点 B）。ACP 的 resume 能力是 agent 级协议面，与本稿工具级暴露不冲突。
- **scope 隔离与断连释放语义不变**（用户裁定，承接废案）：per-connection 掩码交集继承，dispose 原生释放。
- **工具名映射**：对外名=工具原名；命名空间由 MCP serverName 隔离，客户端侧自然成 `mcp__<server>__<name>`（cua-mcp 先例：mcp__dsh_cua__cua_run_code）。不加私有前缀、不改工具注册名。
- **schema 投影单源**：与内部模型面同一 projectToolSchema(definition,false)（index.ts:153）；escalation 字段处理沿用 cua-mcp 先例——无审批应答面的部署省略 escalation 字段且调用即拒（在执行处强制，不是仅藏 schema）。

### 2.3 动态披露 + list_changed（B' 投影的对外转发）

- 订阅该 agent scope 的 `tools/change`（协调器重装 restrict 后现成事件）→ 去抖（Config，默认 100ms，合并 skill 解锁突发）→ `notifications/tools/list_changed`；后端中继流感知转发通知（relayToLocalWeb SSE 先例）。
- 外部客户端模型加载 skill（`skill` 工具若在投影内）→ skill-invocation / skill/reference-read 会话事件 → 协调器解锁 → tools/change → list_changed——**与内部会话完全同一条事件链**，MCP server 不做任何解锁判断。
- **客户端差异降级**：部分客户端不响应 list_changed（原理稿 §4 Cursor 论坛证据）；DSH 自家 client 响应✓（connection.ts:392）。降级=initialize 时静态快照+文档明示「重连刷新」；不做轮询兜底（autoRefresh:false 同款哲学）。
- **外部收益与内部同构**：内部 B' 省本仓模型 token；对外暴露省**外部客户端上下文**——外部模型默认只见入口组（KB 例：5 入口而非 34 全量），按需解锁。同一投影机制，两个受益方，零第二套逻辑。

### 2.4 接入配置与设置页面板（用户裁定）

- 接入 snippet=一个统一 URL + 认证中心 token 作 Bearer（指南给三种凭据选项）；完整外部对接指南（凭据选项、客户端示例、工具清单、scope 规则、错误码、curl、刷新/撤销）见 [docs/user/guide/mcp-external-integration.zh.md](../user/guide/mcp-external-integration.zh.md)。
- DataOps 设置页面板展示统一 URL、token 获取指引、连接状态/撤销；外部 AI 永不发现每工作区 URL。
- agent-scoped 入口的拟议形状（仅设计；`ai/agent-tools-mcp` 未实现）：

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

- 今日已实现的统一 URL 是 `/api/ai/knowledge-mcp` 与 `/api/ai/data-query/mcp`（§1.4，已实测）。

---

## 3. 鉴权与信任域（统一认证中心 token）

仓规「One authorization principal inside one declared trust domain」：managed DSH 可信平台转发 JWT 不加派生凭据——**外部 MCP 客户端不是该声明信任域**，是独立信任域，需显式鉴权（本稿即其威胁模型设计，实施仍需用户批准，安全 opt-in 仓规）。

| 传输 | 信任边界 | 鉴权设计 |
|---|---|---|
| stdio 本地（仅开发态） | 进程启动信任（谁能 spawn 谁有权，cua-mcp 现状同款） | 无额外网络鉴权；文档明示「stdio=本地进程信任」；M1 可选 |
| Streamable HTTP 经后端统一入口（第一版） | 网络暴露，独立信任域 | **Bearer=统一认证中心 token 直收**（M1 AuthGuard 扩展）：external-token 路径每请求经现成 verifyExternalAccessToken 链代验、把 jh/gmsfz 映射到账号、服务端内部签短 JWT 用完即弃（不返回客户端、不落盘）；既有守卫链消费该 principal。客户端零手动换令牌。无 token/被拒/过期/已撤销 → initialize 拒绝 |
| police edition | 警官内网零信任 | 证书登录（PKI）已走同一认证中心 token 链（certLogin loginType=pki）；mTLS 客户端证书保留为按部署 Config 的可选传输加固（M3 评估） |

- **principal 单一**：token 映射到唯一 DataOps principal；服务端内部短 JWT 是每请求实现细节（用完即弃、绝不发给客户端），不是新客户端凭据。后端→工作区中继一跳沿用现成 managed 路由凭据（ai-dsh-route 的 internal token/runtime bearer）与 marker 担保（relayAuthenticator 先例）——不是第二套身份系统。execute 层按既有角色/资源权限执法；**不新增派生凭据、不复制权限策略**（仓规）。连接 Agent 的 initiator=该 principal，会话日志归属清晰。
- **凭据三选项（用户裁定）**：① 认证中心 token 直收（上述默认）；② API Key 长期选项——现成应用级 `x-api-key` 面（SDK gateway 验应用 key，用户身份走二次鉴权链），本设计扩展到 MCP 入口；③ certlogin 换得的 DataOps JWT（7 天 TTL，今日已实现）仅调试用。OAuth 2.1 自动刷新留 M3 评估。
- **扩展点披露**：AuthGuard 今日不在 MCP 路由受理认证中心原始 token（§1.4）；每请求映射先例是资源 SDK 路由的 SdkSecondaryAuthService。external-token 受理路径是 M1 工作，不是已实现行为。
- **scope 对齐（用户裁定）**：agent-scoped 层复用 ai-knowledge-mcp 的 scope 词表与 kb-scope-policy fail-closed 闸门（裸 personal=本人、global=管理员、跨 scope 拒绝）；不另造第二套 scope 策略。
- **门控正交不变**：requireGuardian/dim/proactive/后端授权全在 execute 层；被遮工具硬调 → UNKNOWN_TOOL fail-closed（与内部一致）；**schema 省略不是强制，执行拒绝才是**（仓规「Enforce a decision in the operation that makes it」，cua-mcp escalation 先例）。
- **审批转发**：触发审批的调用 → interaction 服务 → owner（Web 现成）；M2 增 elicitation 转发（cua-mcp consent 先例，客户端支持时）+ 移动推送协同（P1 推送链已落地，#812：MCP 调用触发审批 → owner 手机收「需审批」通知 → 手机批准 → 调用继续）；审批超时 → 拒绝（fail-closed）。
- **审计**：连接 Agent 有真实 session → 工具调用全量日志（model-visible ⟺ logged 仓规自动满足）；连接生命周期（initialize/鉴权成败/断连）发会话事件；后端 MCP 工具调用已落 alert 表（事件 `ai.mcp.tool_call`，knowledge-mcp/问数通道 tag）。撤销即时生效于新请求；在途 turn 不被凭据过期打断（AllowSessionlessAccess 语义，仓规 managed-integration 先例）。
- **暴露策略 Config**：`exposure: 'disclosure-projection'（默认）| 'allowlist' | 'full'`。默认=B' 投影；full（自动化全量）需显式配置且 execute 门控照常；**不提供绕过协调器的第二套披露逻辑**。守护例外不适用于 MCP 连接 Agent（非守护会话，默认装 deny）。

---

## 4. 与 B' 共存不冲突（论证）

1. **单源**：MCP server 读 tools 服务 visible(scope) 装配，不读注册全集、不复制 disclosure 映射；B' 协调器是唯一披露 owner。
2. **零特判**：协调器对 MCP 连接 Agent 与内部会话一视同仁（agent/created 自动 track）；MCP server 不改协调器一行代码。
3. **生命周期原生**：restrict=scope effect，agent dispose 自动释放；MCP 断连→dispose→释放，无第二套清理/引用计数。
4. **fallback 语义一致**：协调器失败→不遮（visible）同样作用于外部投影。可接受性论证：token 经济层非安全边界（原理稿 §5.5 定稿），对外安全边界=鉴权（§3）+execute 门控；投影失败最多外部多烧 token，不越权。
5. **R1/R2 对外同样生效**：skill/reference-read 是会话级事件，外部 Agent 的 skill 读取走同一 tool-skill 入口→同一解锁粒度。
6. **内部回归零影响**：B' token 投影实测对照（内部会话装配不变）、守护全量不变、多连接并行 per-scope 掩码互不影响（restrict 交集继承语义现成）。
7. **与案 C 不混淆**：工作区工具不跨进程；MCP server 是适配器不是工具宿主；「MCP≠按需」的全局连接缺陷（dataops-managed 现状）由中继之后的 per-connection agent 绑定解决，而非把内部工具搬出去。

---

## 5. 业界对照（原理稿 §4 复用，外部内容不可信只作证据）

| 方案 | 代表 | 与本设计关系 |
|---|---|---|
| tool-search 元工具 | [Claude tool-search-tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool) | schema 不常驻、按需发现——本设计用**标准 list_changed + B' 投影**达到同效，不造元工具（案 D 最重，不选） |
| deferred loading | [Copilot CLI](https://docs.github.com/en/enterprise-cloud@latest/copilot/concepts/agents/copilot-cli/tool-search)、[trueforge](https://github.com/truefoundry/trueforge/blob/6e3a3204db35338cd5d524a41820990dc8749c77/docs/key-features/deferred-tool-loading.mdx) | MCP 定义预加载可关——同思路；本设计默认投影即「预加载最小化」 |
| server lazy meta-tools | [unifi-mcp](https://github.com/sirkirby/unifi-mcp/blob/7a40f40fd2af69bc5cd0c6b531888f54601cc613/docs/tool-index.md) | 标准 list 外加过滤 meta-tool——本设计不造元工具，披露状态由宿主 skill 事件驱动，标准通知足够 |
| 模式综述 | [Tool Search Lazy Loading](https://www.agentic-patterns.com/patterns/tool-search-lazy-loading) | Context&Memory 成熟模式，立项依据 |
| 痛点佐证 | [Reddit：skills 渐进 vs MCP 全量](https://www.reddit.com/r/Anthropic/comments/1pumj33/skills_are_progressively_disclosed_but_mcp_tools/) | 公认矛盾——本设计正是解这个矛盾：对外 MCP 也渐进 |
| client 差异 | [Cursor 论坛](https://forum.cursor.com/t/mcp-client-update-tools/77294) | 部分 client 不响应 list_changed → §2.3 静态降级；DSH client 响应✓ |

---

## 6. 分期任务清单 + 验收判据

### 6.1 分期

| 期 | 模块 | 内容 | 文件范围 |
|---|---|---|---|
| M1 | 统一入口 + 中继 + 静态投影 | 后端中继入口（拟议 `ai/agent-tools-mcp`）+ AuthGuard external-token 扩展（每请求代验 + 内部短 JWT 用完即弃）+ 工作区路由 + 工作区通用 server（§2.1 落点）：fresh agent per connection、initialize 静态投影、tools/call 走 execute 路径、会话日志、idle dispose；stdio 本地开发态可选；KB/问数不动 | 后端中继 controller/service + AuthGuard external-token 路径 + packages/plus/mcp-server（或 experimental/agent-mcp）+ bundle 行 |
| M2 | 动态披露 + 审批协同 + 设置面板 | tools/change→list_changed 中继转发（去抖）；elicitation + 移动推送审批协同（P1 推送链已落地）；设置面板（统一 URL + token 指引 + 撤销管理）；连接审计事件 | 同上 + interaction 接线 + DataOps 设置面板 |
| M3 | 评估项 | attach/老会话评估（独立威胁模型）；OAuth 2.1 完整流程 + 自动刷新评估（MCP spec 鉴权框架）；police mTLS 传输加固（可选） | 评估报告；本稿不做实现断言 |

依赖：KB/问数统一 server 已实现✓；B' 已落地✓；cua-mcp 先例✓；中继模式✓；路由先例✓；P1 推送链已落地（#812）。M1/M2 无跨稿阻塞项。认证中心验 token 测试经 DATAOPS_SSO_USERINFO_BASE_URL 指向 mock SSO userinfo 端点（jh/gmsfz claims），不依赖真证书/真认证中心（lead 补充）。

### 6.2 验收判据

1. **M1 外部实连**：Codex/Claude Code 经统一 URL + 换得 token 真实连接 → tools/list=默认披露投影（实测非估算）→ 会话工具调用成功且会话日志可 reconstruct → 硬调被遮工具 UNKNOWN_TOOL → 断连后 agent dispose（日志+restrict 释放实证）→ token A 不可达用户 B 的工作区（路由隔离实证）→ 无/被拒/过期/已撤销 token 全部 initialize 拒绝。
2. **M2 动态 + 审批 + 面板**：外部模型加载 skill → list_changed → 客户端重拉见新组；read graph ref → kg 组解锁（R2 粒度对外生效）；不响应客户端静态降级+文档明示；触发审批的调用 → owner 手机推送 → 批准 → 调用继续；审批超时拒绝 fail-closed；面板展示统一 URL、token 指引与撤销。
3. **M3 评估**：attach/OAuth/mTLS 评估报告含威胁模型；不做实现断言。
4. **共存回归**：内部会话 B' token 投影实测对照不变；守护会话全量不变；多 MCP 连接并行掩码互不影响；协调器失败 fallback 下 execute 门控仍拒越权调用（安全边界实证）。
5. **资源生命周期**：idle 超时 dispose；在途调用 settle 后释放（cua-mcp 先例语义）；并发连接上限 Config 生效。

---

## 7. 风险清单

| # | 风险 | 事实/证据 | 对策 |
|---|---|---|---|
| 1 | 外部客户端不响应 list_changed | Cursor 论坛证据（原理稿 §4） | 静态快照降级+文档；不造轮询/元工具兜底 |
| 2 | 长连接 Agent 资源占用 | 每连接一 Agent+session（cua-mcp 同构） | idle 超时+并发上限 Config；dispose settle 语义 |
| 3 | token 泄露 | Bearer=短时效认证中心 token，每请求代验；内部 JWT 用完即弃 | 过期由认证中心重新签发 + 每请求校验+TLS；调试 JWT 过期（7 天）+ logout 即时撤销；police 可加 mTLS |
| 4 | 审批超时体验 | 外部调用等待 owner 审批 | 超时 fail-closed+明确错误；移动推送缩短响应（P1 链已落地） |
| 5 | 敏感结果出域 | 工具结果流向外部客户端模型 | 暴露策略 Config（默认投影/allowlist）+execute 门控+全量审计；出域边界=映射所得 principal，与 remote-connection 同信任语义 |
| 6 | 外部模型 prompt injection | 工具参数来自不可信外部模型 | wire 边界 JSON 校验（仓规：model/tool JSON 与 wire 边界必须运行时校验）；escalation 字段调用即拒（cua-mcp 先例） |
| 7 | experimental→base 提升治理 | 仓规 experimental private by default | 决策点 A 显式拍板落点；提升走公开例外审批 |
| 8 | 与 ACP 面重叠混淆 | ACP=agent 级自动化协议（fresh agents/resume/permission） | 本稿=工具级暴露；文档划界：要「驱动一个 agent」用 ACP，要「用 DSH 工具」用 MCP server；attach 评估前不重叠 |
| 9 | 中继误路由到他人工作区 | 中继一跳按映射身份解析目标工作区 | ai-dsh-route 绑定先例 (userId, workspaceId, authTabId)+服务端 owner 复核；路由隔离是 M1 验收项 |
| 10 | 认证中心网关不可用 | verifyExternalAccessToken fail-closed（GATEWAY_UNAVAILABLE/TOKEN_REJECTED 先例） | 拒绝交换与新连接；绝不回退匿名或自签凭据 |

---

## 8. ADR 汇总 + 修订记录 + 送审决策点

- **ADR-M-1 对外暴露=fresh agent per connection 的工具级 MCP server**，泛化 cua-mcp 先例；agent 级自动化仍归 ACP，不重复造。
- **ADR-M-2 披露单源=B' 投影**：MCP server 是薄适配器，tools/list=visible(scope)，解锁事件链与内部完全同源；不造第二套披露/元工具（案 D 不选）。
- **ADR-M-3 动态=list_changed 通知驱动**（DSH client 已验证响应），不响应客户端静态降级；不轮询。
- **ADR-M-4 鉴权=统一认证中心 token 直收**（两次修订）：stdio 本地开发态进程信任；HTTP Bearer=认证中心 token 每请求代验（内部短 JWT 用完即弃）；API Key 长期选项；换得 JWT 仅调试用；police mTLS 可选加固；单一 principal，execute 门控正交不变，审批 fail-closed。
- **ADR-M-5 生命周期=原生 scope effect**：断连→dispose→restrict 自动释放，零引用计数零第二清理路径。
- **ADR-M-6 工具不跨进程**（案 C 边界守住）：工作区工具的写权/凭据/skill 感知三桥成本零发生。
- **ADR-M-7 部署=后端统一 MCP 入口为第一版形态**（2026-12-11 用户裁定）：按能力各一个 URL；每工作区 endpoint 发现撤回；工作区 server 挂在中继之后。
- **ADR-M-8 分层=检索留后端统一、agent-scoped 暴露走中继**（2026-12-11 用户裁定）：已实现的 KB/问数 server 不重做；中继按映射身份路由到该人的工作区；scope 隔离与断连释放语义不变。
- **ADR-M-9 令牌过期=认证中心刷新而非手动交换**（2026-12-11 追问裁定）：入口每请求代验认证中心 token；过期由客户端向认证中心重新获取；OAuth 2.1 自动刷新留 M3。

**修订记录（2026-12-11 用户裁定；取代 #796，废案经 #821 撤回）**：① 部署形态改后端统一 MCP 入口（ai/*-mcp controller 族），废「每工作区 endpoint 起步」（stdio 保留 M1 本地开发态可选）；② 鉴权改统一认证中心 token→身份映射（certLogin 链；bearer 非自签）；③ 分层：KB/问数留已实现的后端统一 server，agent-scoped 会话工具/技能=后端→工作区中继（mobile-bridge 模式）；④ 中心 gateway 为第一版形态，M3 改 attach/老会话+OAuth 评估；⑤ 接入 snippet=统一 URL+token 获取指引+设置页面板；⑥ scope 参数/fail-closed 闸门与 ai-knowledge-mcp/kb-scope-policy 对齐，不另造；⑦ 令牌过期追问裁定：MCP 入口直收认证中心 token 每请求代验（内部短 JWT 用完即弃、零手动交换），API Key 长期选项（现成 x-api-key 面），OAuth 2.1 自动刷新留 M3，换得 JWT 仅调试用。

**送审决策点**（需 lead/用户拍板）：
- **A. 包落点**：推荐 packages/plus/mcp-server（base 能力，与 client 对偶）；备选 experimental/agent-mcp 孵化后提升。需显式批准公开面（安全 opt-in 仓规）。
- **B. fresh-only vs attach**：已裁定 M1/M2 只做 fresh agent；attach/老会话留 M3 独立威胁模型评估（两会话 owner 问题）。
- **C. HTTP 鉴权起步**：已裁定=统一认证中心 token 直收（每请求代验）；API Key 长期选项；换得 JWT 仅调试用；废案的 owner 自签 bearer 撤回；OAuth 2.1 自动刷新留 M3 评估。
- **D. 默认暴露策略**：推荐 disclosure-projection（B' 投影）；full 仅显式 Config（自动化场景），allowlist 供警官/团队白名单部署。
- **E. 挂载 edition**：工作区 server 挂在中继之后；personal 版不暴露公开 MCP endpoint；team/police 按需投影（与 mobile-bridge edition 预装差异同治理先例）。

---

## 9. 证据与实读路径

仓内实读（/root/projects/deepseek-harness-plus，master plus258-source-base，2026-12-11）：
- packages/core/tools/src/index.ts:148-166（systemPrompt.tools 装配+DisclosureCoordinator 接线+agent/created track/agent/disposed release）、:274-304（restrict 语义/disposer/保留名）；disclosure.ts:219-240（sections 解析）、:309（skill/reference-read 消费）；git #738。
- packages/skill/tool-skill/src/index.ts:193（reference-read 事件 append）。
- packages/mcp/mcp-client/src/connection.ts:388-393（listChanged autoRefresh:false+onChanged refreshTools）；index.ts:9-13、:53-57（effect-scoped+agent-scoped namespace）。
- packages/experimental/cua-mcp/src/server.ts:1-60（一连接一 Agent/Server 动态列表/consent/ESCALATION_FIELDS 执行拒绝/dispose settle）；README.md（stdio 独立 profile、连接方拥有模型）；package.json:78（@modelcontextprotocol/server 2.2.0）。
- packages/acp/README.md（automation-only fresh agents、resume、permission prompts）；packages/client/connection/src/authentication.ts（AuthenticationProvider 注册面）；downstream/packages/plugins/mobile-bridge/src/index.ts:199-210（relayAuthenticator）、:222-267（relayToLocalWeb）、:934-940（注册）。
- packages/mcp/ 目录（account/client/manager/resources，无 server 包）；packages/bundle/plus/package.json dshPlus.editions（挂载治理先例）。

DataOps 后端只读核证（/root/projects/dataops，2026-12-11）：
- backend/src/ai/ai-data-query-mcp.controller.ts:10-15；ai-knowledge-mcp.controller.ts:17-21；ai-knowledge-mcp.service.ts:42-48、:166-184、:363-394、:400-414；kb-scope-policy.ts:77-91、:103-112；backend/src/main.ts:54（全局前缀 api）。
- backend/src/auth/auth.controller.ts:142-163（certlogin）、:76-90（completeSession 响应 {accessToken,user}）；auth.service.ts:933-977（findExternalSsoUser）、:997-1103（certLogin）、:1188-1264（verifyExternalAccessToken）；dto/cert-login.dto.ts；auth.guard.ts:143-170、:200-213；access-token.service.ts:9（ACCESS_TOKEN_TTL_SECONDS=7 天）；external-sso-token-store.service.ts:12（硬 TTL 1h）。
- backend/src/external-resource-sdk/sdk-secondary-auth.service.ts:29（x-dataops-external-token）、:84-128（resolveRequest，严格模式）、:303-337（resolveTokenIdentity 每请求代验）；auth.guard.ts:128-170（现行 Bearer 受理）、:248-256（PrincipalSafe 要求）。
- backend/src/ai/ai-dsh-route.controller.ts:17-60（身份→工作区路由先例）。
- 本地开发后端（3101，admin 账号）只读实测：initialize/tools/list/tools/call kb_search、401/405 负例；非管理员 scope 拒绝路径为源码核证，实测确认归部署对接方。
- 原理稿 /root/projects/reports/mcp-agent-scoped-ondemand-principle.md（§2 原生接缝、§3 案 C 边界、§4 业界对照、§5 B' 定稿、§11 批复记录）。

证据局限：外部客户端 list_changed 行为差异引自原理稿收录的论坛证据，未逐一复测；@modelcontextprotocol/server 2.2.0 低层 Server 的动态列表能力以 cua-mcp 注释与实现为据，M1 实施期以 SDK 文档复核；拟议 `ai/agent-tools-mcp` 路由、中继入口、AuthGuard external-token 扩展与设置面板是设计断言，不是已实现行为；attach/老会话、OAuth 2.1 自动刷新、elicitation 审批转发均为 M3 评估项，本稿不做实现断言。

（用时披露：任务 10min 帽，核证+成稿超帽，已在里程碑消息向 lead 披露。）
