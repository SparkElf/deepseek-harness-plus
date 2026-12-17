# @sparkelf/dsh-xiaohongshu

[English](README.md) | 中文

DeepSeek Harness 的只读小红书连接器。Host 插件不依赖浏览器，直接访问小红书网页接口：使用 `@ikenxuan/xhshow-ts` 为每个请求生成签名，维护带签名的 Cookie 容器，并把登录态保存到 `$DSH_HOME/data/xiaohongshu/session.json`（权限 0600）。用户在插件连接器页或通过 `xhs_login_qr_create` / `xhs_login_qr_poll` 模型工具，用小红书 App 扫码并确认登录。登录后，隐藏的模型工具通过随包 `xiaohongshu` 技能解锁，用于搜索笔记、读取笔记详情、评论、用户资料和本人账号信息。**网页接口为非官方接口：端点可能随时变化，高频自动化访问可能触发人机验证或账号限制。连接器绝不发布、点赞、评论或关注。**

### 安装

```sh
dsh plugin --profile web add @sparkelf/dsh-xiaohongshu@0.1.0
```

包的 `dsh.bundle` 挂载 Host 插件，`dsh.client` 加载连接器页区块。安装 bundle 会一并注册 `/api/xiaohongshu/*` 路由、`xiaohongshu` 技能提供者和九个模型工具；停用或移除 bundle 会一并收回工具、路由与技能提供者。

### 配置

| 字段 | 含义 |
|---|---|
| `enabled` | 总开关；关闭后模型工具与扫码登录路由拒绝请求，已保存的登录态保留。默认 true。 |
| `sessionPath` | 会话文件路径；留空使用 `$DSH_HOME/data/xiaohongshu/session.json`。在插件启动时读取。 |
| `requestDelayMs` | 两次小红书接口请求之间的最小间隔（毫秒）；默认 1200。 |
| `requestTimeoutMs` | 单次请求超时（毫秒）；默认 20000。 |

### 扫码登录

1. `xhs_login_qr_create`（或 `POST /api/xiaohongshu/login/qr`）生成全新的访客身份与 `a1` / `webId` Cookie，调用 `login/activate`，再请求 `login/qrcode/create`。返回要渲染成二维码的 `qrUrl`，以及 `qrId` 和 `code`。
2. 用小红书 App 扫描二维码，并在手机上确认登录。
3. 通过 `xhs_login_qr_poll(qr_id, code)`（或 `POST /api/xiaohongshu/login/qr/poll`）约每两秒轮询一次。`status` 会从 `waiting` 变成 `scanned`，再到 `confirmed`（或 `expired`，需要重新生成二维码）。`confirmed` 时连接器调用 `login/qrcode/status`，短暂重试直到返回的会话属于已确认的 `userId`（并用 `GET /api/sns/web/v2/user/me` 校验），以 0600 权限保存 Cookie 容器，并返回账号信息。
4. `POST /api/xiaohongshu/logout` 清除已保存的登录态并回到全新的访客身份。

连接器页显示当前登录状态（昵称、用户 ID、小红书号或「未登录」）、启用开关、会话文件路径、「扫码登录」按钮（渲染二维码图片并约每 2 秒轮询，显示「已扫码，请在手机上确认登录」/「登录成功」反馈）以及「退出登录」按钮。

### 工具与技能

九个工具都以 `group: 'xiaohongshu'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:xiaohongshu'] }` 注册；读取随包技能中的 `references/tools.md` 后才会出现在工具列表中（frontmatter 的 `sections` 把该参考绑定到 `xiaohongshu` 工具组）：

- `xhs_login_status` — 读取登录状态；已有会话时会实时校验，过期则清除。
- `xhs_login_qr_create` / `xhs_login_qr_poll` — 创建并轮询扫码登录。
- `xhs_search_notes` — 按关键词搜索笔记，支持翻页、排序与笔记类型筛选；每条结果包含 `id`、`xsecToken`、作者与互动计数。
- `xhs_get_note` — 读取一篇笔记的详情（正文、标签、图片链接、视频链接）；请传入搜索结果或用户笔记列表里的 `xsec_token`。
- `xhs_get_comments` — 读取一页评论，包含作者、点赞数、IP 属地、预览子评论、`cursor` 与 `hasMore`。
- `xhs_get_user` — 读取用户公开资料与互动统计。
- `xhs_list_user_notes` — 列出用户发布的笔记，并带上可供后续调用的 `xsecToken`。
- `xhs_self_info` — 读取当前登录账号自己的资料。

所有读取工具都要求 `enabled=true` 且已登录；失败信息使用中文诊断，区分已停用、未登录、登录过期、人机验证（`verifytype`）、请求限流（HTTP 429）与接口不支持（code -1）。连接器不提供任何写工具（不发布、不点赞、不评论、不关注、不发私信）。

### 会话存储与签名

Host 插件把 `{ cookies, userId, nickname, redId, savedAt }` 以 JSON 保存到会话路径。写入先落到临时文件、`chmod 0600` 后原子重命名；父目录以 0700 权限创建。每个响应的 `Set-Cookie` 都会合并进 Cookie 容器。请求同时携带 `@ikenxuan/xhshow-ts` 生成的签名头（`x-s`、`x-s-common`、`x-t`、`x-b3-traceid`、`x-xray-traceid`、`x-mns`、`xy-direction`，搜索/详情流还带 `x-rap-param`）、显式浏览器请求头、`Cookie`，以及扫码轮询时的 `service-tag: webcn`。用户资料与用户笔记接口使用 XYW 签名格式；搜索与详情流使用 x-rap-param。HTTP 461/471 会抛出人机验证错误，响应体 code -100 表示登录过期，code 300012/300015 分别映射为 IP 限制与签名错误。

### 已知限制

- 按设计只读；未实现发布、点赞、收藏、评论、关注与私信。
- 小红书网页接口非官方，可能随时变化或要求额外校验；访客会话无法读取笔记搜索、详情流、评论或用户资料。
- `xhs_get_note` 与 `xhs_get_comments` 依赖搜索或用户笔记结果返回的 `xsec_token`；不带该参数可能被拒绝或返回空结果。
- 二维码约四分钟后过期；必须在有效期内调用 `xhs_login_qr_poll`。
- 每个配置的 `sessionPath` 只保存一个登录会话；不支持多账号。
- 连接器不为拒绝 API 的端点提供 HTML 回退，也没有自动挂载到任何 profile 版本或 Connectors 目录行；请显式安装 bundle，或由 profile 自行携带。
- 请保持低请求量；内置请求间隔只是最低限制，不代表允许批量抓取。