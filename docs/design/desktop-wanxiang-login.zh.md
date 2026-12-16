# 桌面端万相（DataOps）登录与连接

[English](desktop-wanxiang-login.md) | 中文

- 日期：2026-12-17。状态：设计。

## 背景

内网团队版把 DeepSeek Harness 跑在 DataOps 工作区容器里。DataOps 门户用每标签页路由令牌把 DSH 作为 iframe 嵌入，网关在每个浏览器请求上附带当前工作区 bearer（`Authorization: Bearer <jwt>`）；`dataops-managed` 把该请求头写入共享凭据 `DATAOPS_ACCESS_TOKEN`。门户登录（密码与 MFA、OIDC 单点登录或证书登录）由 DataOps 门户负责，浏览器会话随活动滑动续期。

Windows 桌面端 Host 跑在 `127.0.0.1` 的随机端口上，通过私有的 `dsh-desktop-session` cookie 认证自己的渲染进程。它前面没有 DataOps 网关，渲染进程 origin 是 `dsh-app://app`，现有欢迎流程只覆盖 DeepSeek 平台登录或提供商 API Key。

## 连接架构

- 单一连接实现：`dataops-managed` 同时处理两种环境。不再有独立的 `dataops-integration` 插件；该包退役并归档。桌面团队版挂载 `dataops-managed` 和共享团队数据插件，不装第二个连接器。
- 环境自动识别：受管工作区容器里存在网关环境标记时选择受管模式，插件按原行为接收请求 bearer；没有网关、没有注入请求头的独立桌面安装选择独立模式，对 DataOps 走 OAuth 2.0 授权码加 PKCE。
- Builder 输入：安装包 builder 只提供万相地址，即 `baseUrl`（Host 调用服务端使用的 API origin）和 `webBaseUrl`（浏览器访问的门户 origin，缺省等于 `baseUrl`）。两者都校验为绝对 HTTP(S) origin，不带路径、查询串、凭据或片段。
- 客户端构造回调：OAuth 回调 URL 由客户端根据 DSH Host 回环 origin（`http://127.0.0.1:<webServer 端口>`）加 `/integrations/dataops/callback` 构造，builder 不提供该地址。`dataops-managed` 负责一次性 state、PKCE S256 verifier、10 分钟事务有效期、在 `/api/auth/dsh/token` 换取令牌、userinfo 校验、把凭据存到共享的 `DATAOPS_ACCESS_TOKEN` 引用，并挂载 `/api/ai/data-query/mcp` 的 DataOps MCP 服务器。
- 登录页：授权使用与网页版相同的万相登录/授权页（`/api/auth/dsh/authorize`）；密码/MFA、单点登录和证书登录由门户处理。
- 提供给桌面端的 Host 接口：已认证的 `GET /integrations/dataops/connection` 返回 `mode`、`baseUrl`、`webBaseUrl`、`connected`、`state`（`unknown`/`valid`/`expired`）、账号身份以及正在进行的连接操作；已认证的 `POST /integrations/dataops/oauth/start` 创建或恢复 PKCE 事务并返回 `{ authorizationUrl }`；回调路由在 Host 回环 origin 上匿名可达，返回简短的結果页。`GET /integrations/dataops/auth-state` 继续返回观察到的凭据状态。
- 回调路由只接受绑定一次性 state 与 PKCE 的授权码；state 和 verifier 首次使用即删除，十分钟后过期。凭据值不进入渲染进程；桌面端只读配置状态、连接状态、过期状态和账号展示记录。

## 桌面端启动、登录与原地跳转

- 启动检查：Host 就绪后，桌面端读取 `GET /integrations/dataops/connection`（仅当该路由不可用时退回检查已存的 `DATAOPS_ACCESS_TOKEN` 是否存在）。
- 凭据有效（`connected: true` 且 state 不是 `expired`）直接进入 AI 工作区（DSH 主界面），不显示 DeepSeek 欢迎门槛。
- 没有凭据或状态为 `expired` 时，在主 Electron 窗口内打开万相登录/授权页：桌面端调用 `POST /integrations/dataops/oauth/start`，然后把同一窗口导航到返回的授权地址。不开新窗口，也不调用 `shell.openExternal`。
- 登录成功后 DataOps 在同一窗口重定向到回环回调。桌面端检测到回调导航后，短暂等待 Host 报告 `connected: true` 且 state 为 `valid`，再把同一窗口导航回 `dsh-app://app/`（AI 工作区）。回调失败或取消时结果页留在窗口内，用户可后退重试。
- DataOps 返回 `401` 会记录 `state: 'expired'`；启动时重复登录门槛，使用过程中弹出重新登录提示，并经同一窗口内登录流程重新授权。
- 原地跳转规则：万相相关的页面切换（登录/授权、回环回调、门户首页、DataOps 网页）都在当前主窗口内导航；这些切换不开新 `BrowserWindow`，也不打开系统浏览器窗口。只有无关的外部链接保留现有的系统浏览器行为。
- 如果某个 profile 尚未提供 Host 握手（连接路由返回 404 或 OAuth 启动路由失败），桌面端把共享 DataOps 凭据是否存在作为门槛，并在同一窗口打开 `webBaseUrl` 门户首页作为安全回退；在 `dataops-managed` 独立模式进入所有团队版安装包之前，这条握手依赖是明确的待办。

## Logo 与 DataOps 网页

- 点击 logo：DSH 工作区展开侧栏里的品牌 logo 调用桌面端 `wanxiang.openPortal` 动作，在同一窗口内导航到 `webBaseUrl` 的万相门户首页。折叠侧栏的 logo 保留展开侧栏开关的作用。
- 返回 DSH：窗口内历史后退可从门户回到 DSH 工作区。窗口处在万相 origin 或回调页时，桌面端支持鼠标后退键、Windows/Linux 的 Alt+Left 以及 macOS 的 Cmd+[ 或 Cmd+Left；再次导航到 DSH 也会重新加载 `dsh-app://app/`。Host 托管的会话保持不变，SPA 重新加载。
- DataOps 网页：门户 origin `webBaseUrl` 在同一桌面窗口内打开，使用 Electron 会话里的门户 cookie；单点登录和 MFA 由门户登录页处理。`baseUrl` 仍是 Host 服务端调用的 API origin，桌面端始终显式配置 `webBaseUrl`，让资源标签页和门户链接解析到门户而不是 Host origin。

## 安装包 builder 字段

- 万相 URL：builder 字段 `DSH_DESKTOP_WANXIANG_URL`（校验为不带路径、查询串、凭据或片段的 HTTP(S) origin）和可选的 `DSH_DESKTOP_WANXIANG_WEB_URL`（门户与 API 分域部署时使用）写入安装包 manifest 的 `dshDesktopWanxiang: { baseUrl, webBaseUrl }`；`webBaseUrl` 缺省等于 `baseUrl`。`dataops-managed` 的 profile 配置使用同一组 origin。
- 团队版：把团队版 bundle 和插件集（`dataops-managed`、`knowledge-base`、`ocr`、`artifact-app`、`task-bus`、`group-chat`、`dataops-im`、`data-insight`、`query-result-analysis` 及其余共享团队插件）物化到 `$DSH_HOME/profiles/desktop`；不安装 `dataops-integration`。
- 浏览器：随包携带 egolite 作为门户/登录的回退浏览器载体；默认路径使用 Electron 窗口原地打开。
- 依赖：通过内网 Astrum 依赖供给提供，见 [桌面版 Astrum](dsh-plus-desktop-astrum.zh.md)；安装包安装后异步完成依赖安装并在侧栏显示进度。
- 模型与品牌：团队版 profile 预置部署方的模型提供商（万相用户令牌不是模型 API Key），提供万相品牌素材，并为共享团队插件设置 `webBaseUrl`/`baseUrl`/`credentialRef`。

## 剩余风险与待办

- 刷新：当前 DataOps OAuth 访问令牌没有刷新令牌，随剩余 `AuthSession` 到期；桌面端长期会话需要 DataOps 侧提供轮换刷新授权或可撤销的桌面运行时授权。
- 会话内 `401` 动作：现有 `dataops-managed` 客户端提示必须调用桌面窗口内登录动作，而不是重新加载页面。
- 密钥存储：需要决定桌面团队版是否增加系统级凭据提供方（Electron `safeStorage`/Windows 凭据管理器/DPAPI），替代 `credentials.yaml`。
- 离线与失败体验：门户不可达、回调失败和握手回退需要明确的取消/重试文案，以及留在工作区使用本地会话的路径。
- 多服务器与重置：已有凭据后修改万相 URL、换机器迁移和恢复 `$DSH_HOME` 备份需要一条明确的重置路径。
