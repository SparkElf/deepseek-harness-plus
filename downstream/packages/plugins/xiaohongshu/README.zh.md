# @sparkelf/dsh-xiaohongshu

[English](README.md) | 中文

DeepSeek Harness 的小红书连接器，提供只读工具与经用户明确授权的写操作。Host 插件不依赖浏览器，直接访问小红书网页与创作者接口：使用 `@ikenxuan/xhshow-ts` 为每个请求生成签名，维护带签名的 Cookie 容器，并把登录态保存到 `$DSH_HOME/data/xiaohongshu/session.json`（权限 0600）。用户在插件连接器页或通过 `xhs_login_qr_create` / `xhs_login_qr_poll` 模型工具，用小红书 App 扫码并确认登录。登录后，隐藏的模型工具通过随包 `xiaohongshu` 技能解锁，用于搜索笔记、读取笔记详情、评论、用户资料、点赞/收藏/评论/关注、发布图文笔记以及管理自己的笔记；遇到 HTTP 461/471 旋转验证码时，`xhs_captcha_solve` 会下载两张 redcaptcha 图片供查看并提交解出的旋转角度。**网页接口为非官方接口：端点可能随时变化，高频自动化访问可能触发人机验证或账号限制。写操作仅在用户明确要求时执行；人机验证辅助仅用于解决当前遇到的人机验证。**

### 安装

```sh
dsh plugin --profile web add @sparkelf/dsh-xiaohongshu@0.1.0
```

包的 `dsh.bundle` 挂载 Host 插件，`dsh.client` 加载连接器页区块。安装 bundle 会一并注册 `/api/xiaohongshu/*` 路由、`xiaohongshu` 技能提供者和 23 个模型工具（9 个登录/读取工具、13 个写操作/管理工具与 1 个人机验证工具）；停用或移除 bundle 会一并收回工具、路由与技能提供者。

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

全部 23 个工具都以 `group: 'xiaohongshu'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:xiaohongshu'] }` 注册；读取随包技能中的 `references/tools.md` 后才会出现在工具列表中（frontmatter 的 `sections` 把该参考绑定到 `xiaohongshu` 工具组）：

- `xhs_login_status` — 读取登录状态；已有会话时会实时校验，过期则清除。
- `xhs_login_qr_create` / `xhs_login_qr_poll` — 创建并轮询扫码登录。
- `xhs_search_notes` — 按关键词搜索笔记，支持翻页、排序与笔记类型筛选；每条结果包含 `id`、`xsecToken`、作者与互动计数。
- `xhs_get_note` — 读取一篇笔记的详情（正文、标签、图片链接、视频链接）；请传入搜索结果或用户笔记列表里的 `xsec_token`。
- `xhs_get_comments` — 读取一页评论，包含作者、点赞数、IP 属地、预览子评论、`cursor` 与 `hasMore`。
- `xhs_get_user` — 读取用户公开资料与互动统计。
- `xhs_list_user_notes` — 列出用户发布的笔记，并带上可供后续调用的 `xsecToken`。
- `xhs_self_info` — 读取当前登录账号自己的资料。
- `xhs_like_note` / `xhs_unlike_note` — 给笔记点赞或取消点赞。
- `xhs_collect_note` / `xhs_uncollect_note` — 收藏或取消收藏笔记。
- `xhs_comment_note` — 在笔记下发表评论；传入 `target_comment_id` 时回复该评论。
- `xhs_delete_comment` — 删除当前登录账号自己发表的评论。
- `xhs_like_comment` / `xhs_unlike_comment` — 给评论点赞或取消点赞。
- `xhs_follow_user` / `xhs_unfollow_user` — 关注或取消关注用户。
- `xhs_publish_note` — 读取本机 JPG/JPEG/PNG 图片（1–18 张），通过创作者上传授权与 COS PUT 上传、解析可选话题，再经 `/web_api/sns/v2/note` 发布图文笔记；返回创建后的 `noteId` 与笔记链接。
- `xhs_my_notes` — 列出当前登录账号自己发布的笔记；优先调用创作者平台（`/api/galaxy/v2/creator/note/user/posted`，HTTP 404 时尝试旧路径 `/api/galaxy/creator/note/user/posted`），失败后回退网页版个人主页接口（`source: "web"`）。
- `xhs_delete_note` — 通过 `/api/galaxy/creator/note/delete` 删除当前账号自己的笔记；接口拒绝或不可用时明确报错说明删除未确认，不会谎报成功。
- `xhs_captcha_solve` — 注册 redcaptcha 旋转验证码，返回本地图片路径与可选的程序角度估算，再提交顺时针对齐角度。

写操作工具在描述中要求用户明确意图：评论内容必须来自用户本人，删除操作需先确认，发布默认公开、仅在明确要求时传 `private: true`。删除笔记与删除评论不可恢复；发布时会校验标题长度（≤20 字）、正文长度（≤1000 字）、图片数量（1–18 张）、图片格式与话题数量（≤10 个）。读写工具都要求 `enabled=true` 且已登录；`xhs_captcha_solve` 只要求 `enabled=true`，不要求已登录，因此扫码登录轮询遇到 461/471 也可以处理。失败信息使用中文诊断，区分已停用、未登录、登录过期、人机验证（`verifytype`/`verifyuuid`）、请求限流（HTTP 429）、接口不支持（code -1）以及创作者平台授权失败或删除未确认。视频笔记发布、草稿、编辑笔记与私信未实现。

### 人机验证（旋转验证码）

小红书返回 HTTP 461/471 且响应头带 `verifytype`/`verifyuuid` 时，模型先不带角度调用 `xhs_captcha_solve`。连接器调用 `POST /api/redcaptcha/v2/captcha/register` 注册验证码，用 DES-ECB（密钥 `76a2171c`）解密返回的 `captchaInfo`，把 334x222 背景图和 222x222 中心图下载到会话文件同目录的 `captcha/` 下，并返回 `{ rid, backgroundPath, captchaPath, suggestedAngle? }`。可选的 `suggestedAngle` 由纯 TypeScript 的 PNG 解码与圆边颜色连续性匹配估算；非 PNG 或不支持的图片会省略该字段。模型用 `read_image` 等工具查看两张图片（或参考 `suggestedAngle`）后，再次调用 `xhs_captcha_solve` 并传入 `angle`：把中心圆图**顺时针**旋转并与背景圆边对齐的角度（0–360）。连接器把角度换算为服务端固定的 286 单位刻度，合成鼠标轨迹，用协议规定的 DES-ECB 密钥加密 `mouseEnd`/`time`/`track`，再提交到 `/api/redcaptcha/v2/captcha/check`。返回 `result.success` 后删除待处理图片，模型重试刚才触发 461/471 的请求；下一次签名请求携带已通过验证的状态。提交失败会保留服务端错误码与信息，并要求重新获取验证码，而不是连续盲试。

### 会话存储与签名

Host 插件把 `{ cookies, userId, nickname, redId, savedAt }` 以 JSON 保存到会话路径。写入先落到临时文件、`chmod 0600` 后原子重命名；父目录以 0700 权限创建。每个响应的 `Set-Cookie` 都会合并进 Cookie 容器。请求同时携带 `@ikenxuan/xhshow-ts` 生成的签名头（`x-s`、`x-s-common`、`x-t`、`x-b3-traceid`、`x-xray-traceid`、`x-mns`、`xy-direction`，搜索/详情流还带 `x-rap-param`）、显式浏览器请求头、`Cookie`，以及扫码轮询时的 `service-tag: webcn`。用户资料与用户笔记接口使用 XYW 签名格式；搜索与详情流使用 x-rap-param。写操作接口复用同一套签名 POST 到 `edith.xiaohongshu.com`；创作者平台接口向 `creator.xiaohongshu.com` 发送 app id 为 `ugc` 的 XYW_ 签名，上传授权按文档顺序尝试 edith/creator 签名变体，图片上传发往授权返回的 `uploadAddr`（缺省为 `ros-upload.xiaohongshu.com`）并携带 `X-Cos-Security-Token`。HTTP 461/471 会抛出携带 `verifytype` 与 `verifyuuid` 的人机验证错误，响应体 code -100 表示登录过期，code 300012/300015 分别映射为 IP 限制与签名错误。所有请求（包括上传 PUT）都经过 `requestDelayMs` 限速。

### 已知限制

- 小红书网页与创作者接口非官方，可能随时变化或要求额外校验；访客会话无法读取笔记搜索、详情流、评论或用户资料，创作者平台接口也可能需要网页扫码登录未提供的创作者平台 Cookie。
- 发布与删除笔记依赖创作者平台登录态；缺失时会报告明确的授权错误。创作者删除接口来自社区观察而非官方确认，可能返回 HTTP 404；此时工具会报告删除未确认而不会声称成功，用户应在创作者平台网页版手动删除。
- `xhs_my_notes` 在创作者接口拒绝会话时会回退到 `GET /api/sns/web/v1/user_posted`；回退结果可能缺少状态与部分互动计数。
- 视频笔记发布、草稿、编辑笔记与私信未实现；`xhs_publish_note` 只支持图文笔记。
- `xhs_get_note` 与 `xhs_get_comments` 依赖搜索或用户笔记结果返回的 `xsec_token`；不带该参数可能被拒绝或返回空结果。
- 二维码约四分钟后过期；必须在有效期内调用 `xhs_login_qr_poll`。
- 每个配置的 `sessionPath` 只保存一个登录会话；不支持多账号。
- 连接器不为拒绝 API 的端点提供 HTML 回退，也没有自动挂载到任何 profile 版本或 Connectors 目录行；请显式安装 bundle，或由 profile 自行携带。
- 请保持低请求量；内置请求间隔只是最低限制，不代表允许批量抓取、批量点赞或自动化发帖。
- 人机验证辅助依赖非官方 redcaptcha v2 接口、DES 密钥与 286 单位旋转刻度；小红书修改后工具会如实报解密或 HTTP 错误，直到更新适配。程序估算的 `suggestedAngle` 仅支持 8 位非隔行 PNG；其他图片需要模型或用户给出角度，角度错误会被校验接口拒绝，不会自动重试。下载的验证码图片保留在会话文件同目录的 `captcha/` 下，直到下次获取验证码或退出登录。
