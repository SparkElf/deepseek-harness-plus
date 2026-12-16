# 桌面端万相（DataOps）登录与连接

[English](desktop-wanxiang-login.md) | 中文

- 日期：2026-12-17。状态：设计。

## 当前网页版流程

内网团队版把 DeepSeek Harness 跑在 DataOps 工作区容器里。DataOps 门户用每标签页路由令牌（`/dsh/t/<token>/`）把 DSH 工作台作为 iframe 嵌入，工作区网关在请求到达 DSH Host 之前完成认证。

- 配置接线：`images/workspace/context/dataops-dsh-embedded.patch.yml` 把 `dataops-managed` 固定为 `baseUrl: DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL`、空 `webBaseUrl`（门户同源）和 `credentialRef: DATAOPS_ACCESS_TOKEN`；`knowledge-base` 使用同一 base URL 和凭据，并设 `storageMode: remote`。`images/workspace/context/profile-defaults/cordis.patch.yml` 增加独立的 `dataops-data-query-mcp` 客户端（`${DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL}/api/ai/data-query/mcp`，`bearerTokenRef: DATAOPS_ACCESS_TOKEN`），以及 `artifact-app`、`dataops-im`。
- 门户登录：用户在 DataOps 门户登录（密码加 MFA、OIDC 单点登录或证书登录，按部署配置而定）。浏览器会话是一条带刷新 cookie 的 DataOps `AuthSession`；默认空闲有效期为两小时，并随活动滑动续期。
- 网关注入：门户调用 `/api/ai/workbench/dsh/ensure` 获取绑定到 `(userId, workspaceId, authTabId)` 的每标签页路由令牌。Nginx 的 `auth_request` 调用 `/_internal/dsh/route`，校验路由令牌和存活的 `AuthSession`，并返回 `X-Dataops-Bearer`（由 `AiWorkspaceRuntimeTokenService` 签发的工作区运行时令牌）、`X-Dsh-Upstream` 和 `X-Dsh-Internal-Token`。Nginx 把该 bearer 以 `Authorization: Bearer <jwt>` 转发给 DSH Host。
- 令牌接收：`downstream/packages/plugins/dataops-managed/src/index.ts`（`adoptRequestJwt`、`MANAGED_AUTH_PATH`）在值变化时把请求头的值写入 `ctx.credentials` 的 `DATAOPS_ACCESS_TOKEN`；`POST /integrations/dataops/managed-auth` 在门户重新登录后重复这一动作。这里没有刷新协议：网关给每个请求重新附带当前令牌，所以门户会话存活期间存储的副本始终保持新鲜。遇到 401 会在进程内记录 `expired` 状态（`src/auth-state.ts`）；`ReloginPrompt.tsx` 提示用户重新登录门户。
- 身份展示：`downstream/packages/plugins/dataops-account` 通过 `postMessage` 接收父门户发来的纯展示记录 `dataops:user`，并替换官方账号入口。它只是展示数据，从不作为授权依据；没有门户父页面时身份为空。
- 凭据存储：DSH 通过 `ctx.credentials`（`dsh-credentials-local`）保存令牌，落到私有 YAML 文件 `<DSH_HOME>/.credentials.yaml`，POSIX 下权限 0600，Windows 下不做权限检查。`downstream/packages/plugins/credential-manager` 另有一个 AES-256-GCM 保险库（`~/.dsh/workbench-vault.json`），但没有接入这些 DataOps 插件。
- 数据与模型端点：问数（`dataops-query` 技能）使用 `/api/ai/data-query/mcp` 提供的 DataOps MCP 工具；`dataops-managed` 还对外声明 `/api/ai/knowledge-mcp` 与 `/api/ai/agent-tools-mcp`；知识库以 `Authorization: Bearer <DATAOPS_ACCESS_TOKEN>` 请求 `${baseUrl}/api/ai/...`；`ocr`、`artifact-app`、`task-bus`、`dataops-im` 和 `group-chat` 共用同一套 base URL 与凭据约定。模型推理不使用用户令牌：后端通过回环设置 RPC（`DSH_MANAGED_MODEL_CONFIG_SYNC_SCRIPT`）向 `llm-pi-ai` 写入 `dataops-managed` 提供商，并携带独立的 `baseURL` 与 `DATAOPS_DSH_MANAGED_API_KEY`。
- 仓库里已有的独立连接替代方案：`downstream/packages/plugins/dataops-integration` 对 DataOps 实现 OAuth 2.0 授权码加 PKCE（`/api/auth/dsh/authorize`、`/api/auth/dsh/token`、`/api/auth/dsh/userinfo`、`/api/auth/dsh/revoke`，客户端 `deepseek-harness-plus`，作用域 `openid dataops.mcp`）。它把委托令牌存到 `DATAOPS_MCP_TOKEN`，通过 `DATAOPS_DSH_TARGET`（`target_ref`）把安装实例绑定到首个批准授权的 DataOps 账号，并注册同一个 `/api/ai/data-query/mcp` MCP 服务器。访问令牌随剩余 DataOps `AuthSession` 寿命到期；没有刷新令牌或后台续期。团队版（`packages/bundle/plus/package.json` 的 `dshPlus.editions.team`）挂载的是 `dataops-managed`，不含 `dataops-integration`，且文档约定两者不能同时安装。

## 网页版与 Windows 桌面端的差异

- 桌面端 Host 跑在 `127.0.0.1` 的随机端口上，通过私有的 `dsh-desktop-session` cookie 认证自己的渲染进程（`apps/desktop/src/web-document.ts`、`apps/desktop/src/main.ts`）。它前面没有 DataOps 网关，因此请求不会带注入的 `Authorization` 头，`dataops-managed` 也永远收不到令牌。
- 桌面端渲染进程 origin 是 `dsh-app://app`；Electron 主进程携带私有 cookie 把它的 HTTP 请求转发给 Host。插件相对路由仍可用，但 `webBaseUrl: ''` 会解析成 Host origin 而不是 DataOps 门户 origin，因此资源标签页 iframe 和其他指向门户的链接必须显式配置 DataOps base URL。
- 系统浏览器没有桌面端 Host 的 cookie。DSH 路由默认 `auth: 'required'`（`packages/host/webserver/README.md`）；`dataops-integration` 用默认策略注册 `/integrations/dataops/callback`，而 DeepSeek 账号的类似回调会临时挂载 `webserver/request` 监听器（`packages/account/deepseek-account/src/index.ts`）。除非该路由匿名放行或在准入前处理，否则浏览器跳转到回环回调会被拒绝。
- 现有桌面端登录只覆盖 DeepSeek 平台或提供商 API Key：`apps/desktop/src/account-backend.ts` 在 Host origin 上发起浏览器登录，`main.ts` 用 `shell.openExternal` 打开授权地址；`welcome-api.ts` 的 `needsWelcome` 只按 `loggedIn` 或 `hasApiKey` 判断是否进入欢迎页。`apps/desktop` 和桌面端 profile（`$DSH_HOME/profiles/desktop`，由 `project-manager.ts` 按 Web 模板初始化）都不认识万相。
- `dataops-account` 依赖门户父页面来提供身份和反馈（`postMessage`），桌面窗口两者都没有。桌面端 profile 归 Electron 所有、按 Web 模板初始化，只有安装包写入团队版 bundle 和配置后，插件集才是团队版。

## 拟议的桌面端流程

### 可选方案

- A. 复用独立的 OAuth 连接器：在桌面团队版 profile 挂载 `dataops-integration`，让团队数据插件配置到同一个 DataOps origin 和凭据引用，并移除 `dataops-managed`/`dataops-account` 或为它们补桌面分支。
- B. 复用受管流程：通过内嵌 Electron 窗口或桌面配对端点获取 DataOps 工作区令牌，直接把 `DATAOPS_ACCESS_TOKEN` 写进 `ctx.credentials`，保留 `dataops-managed` 插件集。
- C. 手动输入令牌：给出 bearer 令牌或 DataOps 凭据引用输入框。实现最简单，但体验差、很快过期且容易泄露。
- D. 设备码或二维码配对：桌面显示验证码或二维码，操作者在已登录的 DataOps 会话里批准，桌面轮询获取委托授权。需要新的 DataOps 端点，但适合严格隔离的内网和无界面安装。

### 推荐方案

以方案 A 作为桌面团队版基线，并补两项扩展：由 Host 拥有的首次启动 URL/引导卡片，以及 DataOps 侧的刷新授权。

- 引导：桌面团队版用万相连接卡片替代 DeepSeek 账号/API Key 门槛，卡片显示万相 URL（由安装包 builder 预填、用户可改）、"连接万相"按钮和连接状态。Host 校验 origin，把它存为非敏感 profile 配置，并据此派生 `baseUrl`（Host 服务端调用）和 `webBaseUrl`（浏览器资源链接）。
- 登录：点击连接后，Host 侧 `dataops-integration` 账号创建 PKCE 事务并返回授权地址。桌面端在系统浏览器打开（现有 `setWindowOpenHandler` 把 HTTP(S) 的 `window.open` 交给 `shell.openExternal`），用户在原生万相页面完成登录（密码/MFA、单点登录或证书，按部署配置）并确认账号。DataOps 在首次批准时把 `target_ref` 绑定到该账号，然后跳转到 `http://127.0.0.1:<port>/integrations/dataops/callback`。
- 回调：Host 校验 `state` 和 PKCE，带 verifier 到 `/api/auth/dsh/token` 换取令牌，用 `/api/auth/dsh/userinfo` 校验身份，把令牌写进共享凭据引用，并启动 DataOps MCP 服务器。回调路由必须在没有 DSH cookie 的情况下接受浏览器跳转：标为 `auth: 'anonymous'` 并依赖一次性、绑定 state 与 PKCE 的授权码，或者像 DeepSeek 账号流程那样按每次登录临时挂 `webserver/request` 监听器。
- 凭据接线：`dataops-integration` 应写入团队插件读取的同一个引用（`DATAOPS_ACCESS_TOKEN`），或把所有团队插件配置成连接器使用的引用。MCP 客户端每次请求都解析引用（`@sparkelf/dsh-plugin-mcp-credentials`），因此续期后的令牌无需重载即可生效。
- 存储：通过 `ctx.credentials` 保存长期授权和目标身份。Windows 上为桌面团队版 profile 增加系统级凭据提供方（Electron `safeStorage`/DPAPI 或 Windows 凭据管理器），不再依赖明文 `credentials.yaml`；令牌绝不发给渲染进程。
- 刷新：给 DataOps OAuth 增加轮换的 `refresh_token`（`/api/auth/dsh/token`），或仿照 `AiWorkspaceRuntimeTokenService` 提供可撤销的桌面运行时授权（运行时会话、每请求检查撤销与账号启用状态）。Host 在到期前和首次 401 时刷新并更新凭据，只在授权被撤销或账号停用时提示重连。如果 DataOps 不改，委托令牌会随浏览器会话（默认两小时空闲窗口）失效，迫使重新走一遍浏览器。
- 配对与退出：`DATAOPS_DSH_TARGET` 是桌面安装实例的配对标识。首次批准将它绑定到一个万相账号；重新授权沿用同一账号。退出时调用 `/api/auth/dsh/revoke`，删除存储的凭据，轮换目标凭据并清掉缓存 MCP 状态，以便另一个账号配对。
- 离线行为：允许配置 HTTP(S) 内网 origin，做合法性校验并对明文 HTTP 给出明显提示；打开浏览器前先探测 DataOps origin，不可达时给出可操作的"无法连接万相"状态而不是笼统错误。断开连接时保持本地会话和个人功能可用，隐藏 DataOps 工具或只给一个明确的"连接万相"操作，避免重试风暴。机器没有足够新的系统浏览器时可用随包分发的 egolite/解包浏览器作为登录载体；DataOps 目前要求自己的页面上 Chromium ≥ 150 或 Gecko ≥ 152（`browser-version.ts`）。

### 安装包 builder 必须设置的内容

- 版本：把桌面团队版（团队版 bundle 集：`dataops-integration` 加共享团队插件 `knowledge-base`、`ocr`、`artifact-app`、`task-bus`、`group-chat`、`dataops-im`、`data-insight`、`query-result-analysis` 等）物化到 `$DSH_HOME/profiles/desktop`，并保证依赖可离线安装。桌面端 profile 启动时不运行 pnpm，因此必须由安装包的依赖阶段安装或携带这些包。
- 默认万相 URL：把部署的 DataOps 公网 origin 预置为引导页 URL 输入框的默认值（同时作为插件 `DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL` 等价配置），但允许用户修改。不能带路径后缀、凭据、查询串或片段。
- profile 叠加层：写入 `dataops-dsh-embedded.patch.yml` 的桌面等价物及 `profile-defaults/cordis.patch.yml` 的相关行：为 knowledge-base、artifact-app、ocr、task-bus、dataops-im、group-chat 统一设置 `baseUrl`/`webBaseUrl`/`credentialRef`；禁用 DeepSeek 账号/API Key 引导，或把已连接万相视为完成引导；可选禁用依赖外网的插件市场与更新通道。
- 模型配置：确保团队模型提供商指向部署方 AI 网关（使用 `DATAOPS_DSH_MANAGED_API_KEY` 的受管模型提供商或等价的预置提供商），因为万相用户令牌不是模型 API Key。
- 品牌与身份：提供万相品牌素材，替换或适配 `dataops-account`，让账号入口显示 `/api/auth/dsh/userinfo` 返回的身份，而不是等待门户 `postMessage`。
- 可选的设备配对：如果万相团队选择设备码/二维码流程，builder 可预填服务器 URL，并在欢迎窗口显示配对入口。

## 待定问题与风险

- 刷新是最大缺口：当前 DataOps OAuth 令牌没有刷新令牌，随浏览器 `AuthSession` 到期；在承诺"自动刷新"之前，桌面端需要 DataOps 侧提供刷新或运行时授权。这项 API 改动由谁负责，可接受的 TTL 和策略是什么？
- 回调安全：匿名放行回环回调或准入前监听器要经过 Host origin/CSRF 防护核查；确认只有 `/integrations/dataops/callback` 路径豁免，且 state/PKCE 的一次性校验能拒绝重放。
- 密钥存储：新的系统钥匙串凭据提供方是否在范围内，还是当前内网威胁模型可以接受明文 `credentials.yaml`？目前 `credential-manager` 的保险库对 `ctx.credentials` 的消费方不可见。
- 插件集：`dataops-managed` 与 `dataops-integration` 不能同时安装；需要决定桌面团队版是否放弃 `dataops-managed`（放弃后桌面缺它哪些工具、技能、品牌和浏览器桥功能），还是为它增加桌面端令牌接收路径。
- 依赖门户的功能：`dataops-account` 身份/反馈、`dataops-managed` 资源标签页、模型同步发布、审批通知和品牌都假设存在门户/网关。桌面端需要显式 `webBaseUrl` 和适配后的身份路由，否则这些界面应隐藏。
- 浏览器载体：随包的 egolite 浏览器能否在所有内网环境中完成 DataOps 登录（证书/单点登录/MFA 流程、智能卡认证）？Electron 内置的 Chromium 版本是否满足 DataOps 浏览器下限？桌面端默认是否应复用系统浏览器？
- 多服务器与重新配对：令牌已存在后修改万相 URL、换机器迁移、恢复 `$DSH_HOME` 备份以及 target-ref 冲突都需要明确的重置路径。
- 离线运行：断开的桌面团队版应回退到本地/个人模型，还是阻止进入直到连上万相？这会改变欢迎页门槛和离线体验。
- 安装包协作：安装包 builder、Astrum 依赖阶段和桌面端 profile 所有权互有交叠；builder 写什么、首次启动引导能改什么，需要一份明确的约定。
