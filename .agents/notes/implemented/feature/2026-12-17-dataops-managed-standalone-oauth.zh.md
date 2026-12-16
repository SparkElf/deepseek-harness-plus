# Agent Note: dataops-managed 自动选择托管 JWT 或 standalone OAuth

Status: implemented

[English](2026-12-17-dataops-managed-standalone-oauth.md) | 中文

## Problem

独立的 `@sparkelf/dsh-dataops-integration` 是 `@sparkelf/dsh-dataops-managed` 之外的第二套 DataOps 连接实现。桌面端和 standalone 构建需要 `dataops-integration` 提供的 OAuth 流程，DataOps 托管容器则需要 `dataops-managed` 的网关注入 JWT 接收。两个 owner 重复维护 DataOps MCP 接线、凭据引用和用户旅程；而且 `dataops-integration` 的回调路由沿用默认 Host 鉴权策略，系统浏览器跳转到回环回调时会被拒绝。

## Decision

`@sparkelf/dsh-dataops-managed` 同时拥有两种连接传输，并在激活时选择一种。`authMode: auto`（默认）在设置了任一 DataOps 托管工作区环境标记（`DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL`、`DATAOPS_AI_WORKSPACE_INTERNAL_TOKEN` 或 `DATAOPS_AI_WORKSPACE_USER_ID`）时选择 `managed`，否则选择 `standalone`；`managed` 和 `standalone` 可显式固定。托管模式保留 `managed-auth` 与 `auth-state` 上的请求 bearer 接收，不暴露连接控件。standalone 模式不接收请求头，`managed-auth` 返回 409。

standalone 模式针对 `baseUrl` 运行 OAuth 2.0 授权码加 PKCE：作用域 `openid dataops.mcp`，客户端 `deepseek-harness-plus`，安装包构建器只提供万相 origin。DSH Host 用自身 WebServer origin 加 `/integrations/dataops/callback`（或配置的 `callbackOrigin`）构造回调地址；`webBaseUrl` 为空时使用 `baseUrl` 的 origin。回调路由以 `auth: 'anonymous'` 注册，安全性依赖随机 43 字符一次性 state、S256 PKCE verifier 和十分钟事务 TTL。回调在 `/api/auth/dsh/token` 交换授权码，在 `/api/auth/dsh/userinfo` 校验身份，把令牌存入 `credentialRef`（默认 `DATAOPS_ACCESS_TOKEN`），并通过与托管模式相同的 `ensureMcp` 路径挂载 DataOps MCP client。`targetCredentialRef`（默认 `DATAOPS_DSH_TARGET`）把安装实例绑定到批准授权的账号；退出时吊销授权、清除凭据，并在可写时轮换目标。

Host 通过 `GET /integrations/dataops/connection` 报告 `mode`、`baseUrl`、`webBaseUrl`、`connected`、`state`、账号身份和进行中的连接操作；`POST /integrations/dataops/oauth/start` 创建或续用 PKCE 事务并返回 `{ authorizationUrl }`；`GET /integrations/dataops/auth-state` 报告 `{ state, mode }`。standalone 还在 Plugins 页以 `@sparkelf/dsh-dataops-managed` 注册连接器账户，提供连接、重新授权、退出和重试。

`@sparkelf/dsh-dataops-integration` 归档到 `downstream/archived/plugins/dataops-integration`，从 workspace、release manifest、dataops-web profile 和影响域清单中移除；Connectors 标签页的万相行改为指向 `@sparkelf/dsh-dataops-managed@0.4.13`。

## Alternatives considered

**保留两个插件，按版本挂载对应包。** 否决：桌面团队版已经为了工具、技能、品牌和浏览器桥挂载 `dataops-managed`，再留第二个 DataOps 连接插件会让一个凭据和一个 MCP 服务器有两个 owner。

**只从请求头识别托管模式。** 否决：连接传输在激活时就要决定注册哪些路由和连接器账户，早于任何浏览器请求到达；托管容器稳定的环境标记无需等待流量就能识别，显式 `authMode` 覆盖特殊部署。

**每次 OAuth 尝试临时安装 `webserver/request` 监听器。** 否决：带一次性 state 与 PKCE 绑定的精确匿名回调路由只暴露授权码交换处理，未知或重放 state 会被拒绝且不会影响进行中的事务，也不依赖中间件顺序。

**为回调另起一个回环 HTTP 监听器。** 否决：DSH WebServer 已经在 Host 回环 origin 上监听，可以承载精确回调路径；另起监听器会引入第二个 origin、端口生命周期和清理面。

## Consequences

托管容器行为不变，桌面端或 standalone 只需配置 `baseUrl` 即可使用。回调可在没有 DSH cookie 的系统浏览器和桌面同窗口导航中访问，授权码只被交换一次并写入共享凭据，现有团队数据插件解析同一个令牌。DataOps 不签发刷新令牌，OAuth 访问令牌仍随 DataOps `AuthSession` 到期，用户需通过连接器账户区或重新登录提示重连。OS 凭据存储和桌面引导 UI 仍是后续工作。