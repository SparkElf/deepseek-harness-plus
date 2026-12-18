# @sparkelf/dsh-bilibili

[English](README.md) | 中文

DeepSeek Harness 的哔哩哔哩（B站）连接器，提供扫码登录、读取工具与经用户明确授权的写操作。Host 插件不依赖浏览器，直接访问哔哩哔哩网页接口：对 WBI 请求签名（用 `x/web-interface/nav` 返回的密钥生成 `w_rid`/`wts`），维护浏览器风格的 Cookie（`x/frontend/finger/spi` 返回的 `buvid3`/`buvid4`/`b_nut`，以及 `SESSDATA`、`bili_jct`、`DedeUserID`、`DedeUserID__ckMd5`、`sid`）与 Referer/User-Agent 请求头，并把登录态保存到 `$DSH_HOME/data/bilibili/session.json`（权限 0600）。用户在插件连接器页或通过 `bb_login_qr_create` / `bb_login_qr_poll` 模型工具，用哔哩哔哩 App 扫码并确认登录。登录后，隐藏的模型工具通过随包 `bilibili` 技能解锁，用于搜索视频、读取视频详情、评论、用户资料、用户投稿、收藏夹，以及执行用户明确要求的写操作。**网页接口为非官方接口：端点与风控规则可能随时变化，高频自动化访问可能触发 HTTP 412 / code -352 或账号限制。写操作仅在用户明确要求时执行。**

### 安装

```sh
dsh plugin --profile web add @sparkelf/dsh-bilibili@0.1.0
```

包的 `dsh.bundle` 挂载 Host 插件，`dsh.client` 加载连接器页区块。安装 bundle 会一并注册 `/api/bilibili/*` 路由、`bilibili` 技能提供者和 19 个隐藏模型工具（4 个登录/状态工具、8 个读取/收藏夹工具、7 个写操作工具）；停用或移除 bundle 会一并收回工具、路由与技能提供者。

### 配置

| 字段 | 含义 |
|---|---|
| `enabled` | 总开关；关闭后模型工具与扫码登录路由拒绝请求，已保存的登录态保留。默认 true。 |
| `sessionPath` | 会话文件路径；留空使用 `$DSH_HOME/data/bilibili/session.json`。在插件启动时读取。 |
| `requestDelayMs` | 两次哔哩哔哩接口请求之间的最小间隔（毫秒）；默认 1200。 |
| `requestTimeoutMs` | 单次请求超时（毫秒）；默认 20000。 |

### 扫码登录

1. `bb_login_qr_create`（或 `POST /api/bilibili/login/qr`）调用 `passport.bilibili.com/x/passport-login/web/qrcode/generate`，返回要渲染成二维码或作为链接打开的 `qrUrl`、轮询密钥 `qrKey`（`qrcode_key`）、`expiresInSeconds`（180）与操作说明。已登录时拒绝创建新二维码，需先退出登录。
2. 用哔哩哔哩 App 扫描二维码，并在手机上确认登录。
3. 通过 `bb_login_qr_poll(qr_key)`（或 `POST /api/bilibili/login/qr/poll`）约每两秒轮询一次。`status` 会从 `waiting`（86101 未扫码）变成 `scanned`（86090 已扫码待确认），再到 `confirmed`（0 成功）或 `expired`（86038 过期，需要重新生成二维码）。`confirmed` 时连接器合并 `Set-Cookie` 响应头与跨域 `data.url` 查询参数中的 Cookie（`SESSDATA`、`bili_jct`、`DedeUserID`、`DedeUserID__ckMd5`、`sid` 以及指纹 Cookie），调用 `x/web-interface/nav` 校验账号身份，并以 0600 权限保存 `{ cookies, mid, nickname, avatar, savedAt }`。
4. `bb_logout` 或 `POST /api/bilibili/logout` 清除已保存的本机会话（不调用远端注销）。

连接器页显示当前登录状态（昵称与 UID 或「未登录」）、启用开关、会话文件路径、「扫码登录」按钮（用 `qrcode` 渲染二维码图片并约每 2 秒轮询，显示「已扫码，请在手机上确认登录」/「登录成功」反馈）、二维码链接以及「退出登录」按钮。

### 工具与技能

全部 19 个工具都以 `group: 'bilibili'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:bilibili'] }` 注册；读取随包技能中的 `references/tools.md` 后才会出现在工具列表中（frontmatter 的 `sections` 把该参考绑定到 `bilibili` 工具组）：

- `bb_login_status` — 读取登录状态；已有会话时会实时调用 nav 校验，过期则清除，停用状态下也可调用。
- `bb_login_qr_create` / `bb_login_qr_poll` — 创建并轮询扫码登录。
- `bb_logout` — 清除本机会话文件与登录状态。
- `bb_search_videos` — 按关键词搜索公开视频，支持 `page` 与 `order`（`totalrank` / `click` / `pubdate` / `dm` / `stow` / `scores`）；每条结果包含 `bvid`、`aid`、标题（已去除 HTML 高亮标签）、作者、时长（秒）、播放、弹幕、点赞、收藏、发布时间、封面、链接、简介与分区名。
- `bb_get_video` — 读取一个视频的完整详情（标题、简介、UP 主、互动数据、时长、发布时间、cid、分P、封面、链接）；`video_id` 接受 BV 号、av 号或纯数字 aid。
- `bb_get_comments` — 读取一页评论（`page`、`sort`：`time` / `like` / `reply`），包含作者、内容、点赞数、回复数、发布时间、IP 属地、预览子回复、`total` 与 `hasMore`。
- `bb_get_user` — 读取用户公开资料、认证信息、会员标签与关注/粉丝数。
- `bb_get_user_videos` — 通过 WBI 签名的空间接口读取用户投稿视频的一页列表。
- `bb_self_info` — 读取当前登录账号的 nav 资料（UID、昵称、头像、硬币数、B币余额、等级、节操值、会员状态）。
- `bb_list_my_favorites` — 列出当前登录账号创建的收藏夹（`mediaId`、标题、数量、默认/私密标记）。
- `bb_get_favorites` — 读取一个收藏夹内的一页视频（`media_id`、`page`）。
- `bb_like_video` — 给视频点赞（`like=true`，API `like=1`）或取消点赞（`like=false`，API `like=2`）。
- `bb_coin_video` — 投 1 或 2 枚硬币（`count`，默认 1），可选同时点赞（`like`，默认 false；API `select_like`）。
- `bb_favorite_video` — 收藏（`add=true`）或取消收藏（`add=false`）视频到指定收藏夹（`media_id` 可选）；省略 `media_id` 时，收藏使用账号默认收藏夹，取消收藏会在账号的所有收藏夹中查找包含该视频的收藏夹。
- `bb_follow_user` — 关注（`follow=true`，API `act=1`）或取消关注（`follow=false`，API `act=2`）用户。
- `bb_comment_video` — 在视频下发表评论，或传入 `root` / `parent` 回复评论（只传 `parent` 时视为回复该顶层评论）。
- `bb_delete_comment` — 删除当前登录账号自己发表的某条评论（不可恢复）。
- `bb_like_comment` — 给评论点赞（`like=true`，API `action=1`）或取消点赞（`like=false`，API `action=0`）。

写操作工具在描述中要求用户明确意图：评论内容必须来自用户本人或经用户确认，删除操作需先确认，投币数量限制为 1–2 枚。全部写操作都要求 `enabled=true`、已登录会话与 `bili_jct` Cookie；读取工具与登录工具无需会话即可使用（公开读取依赖 `buvid3`/`buvid4` 指纹 Cookie，收藏夹列表/内容与 `bb_self_info` 需要登录）。失败信息使用明确的中文诊断，区分已停用、未登录/登录过期（`-101`）、CSRF 校验失败（`-111`）、风控拦截（HTTP 412 / `-412` / `-352` / HTTP 429 / `-509`）、WBI 签名被拒（`v_voucher`，自动刷新密钥重试一次）以及业务错误码（例如 `-104` 硬币不足、`34002` 不能给自己投币、`11201` 已经收藏过了、`22001` 不能关注自己、`12002` 评论区已关闭、`12015` 需要评论验证码、`65006` 重复点赞）。

### 会话存储与签名

Host 插件把 `{ cookies, mid, nickname, avatar, savedAt }` 以 JSON 保存到会话路径。写入先落到临时文件、`chmod 0600` 后原子重命名；父目录以 0700 权限创建。每个响应的 `Set-Cookie` 都会合并进 Cookie 容器；缺少 `buvid3` 时会尝试一次 `GET x/frontend/finger/spi`，保存 `buvid3`（`b_3`）、`buvid4`（`b_4`）与 `b_nut`（登录时间戳）。WBI 请求使用文档给出的 mixin key 重排表签名（加入 `wts`，按键名排序、用 `encodeURIComponent` 编码并过滤参数值中的 `!'()*`，再把查询串与 mixin key 拼接后取 MD5 作为 `w_rid`）；`img_key`/`sub_key` 从 `x/web-interface/nav` 的 `wbi_img` URL 中截取，缓存六小时，并在服务端返回 `-352` 或 `v_voucher` 时刷新一次重试。请求携带浏览器请求头（`referer: https://www.bilibili.com/`，POST 额外带 `origin` 与 `content-type: application/x-www-form-urlencoded`，桌面 Chrome `user-agent`）、Cookie 容器，并经过 `requestDelayMs` 限速。写请求是带 `csrf`（Cookie `bili_jct`）的表单 POST：`/x/web-interface/archive/like`（`like` 为 1/2）、`/x/web-interface/coin/add`（`multiply`、`select_like`）、`/x/v3/fav/resource/deal`（`rid`、`type=2`、`add_media_ids`/`del_media_ids`）、`/x/relation/modify`（`fid`、`act` 为 1/2、`re_src=11`）、`/x/v2/reply/add`（`type=1`、`oid`、`message`、可选 `root`/`parent`）、`/x/v2/reply/del`（`type=1`、`oid`、`rpid`）与 `/x/v2/reply/action`（`type=1`、`oid`、`rpid`、`action` 为 1/0）。

### 已知限制

- 哔哩哔哩网页接口非官方，可能随时变化或增加 WBI/风控校验；HTTP 412、`-352`、`v_voucher` 与 429/-509 都会以明确的中文风控错误报告，连接器会停止而不会循环重试。
- 二维码约三分钟后过期；每个配置的 `sessionPath` 只保存一个登录会话；不支持多账号。
- 视频投稿/发布、发布动态、发送弹幕、私信、修改资料与编辑稿件未实现。
- 发表评论可能需要验证码（`12015`）；连接器会报告无法自动完成验证码，请用户稍后再试或到网页端操作。
- 公开读取（搜索/详情/评论/用户/用户投稿）可以用指纹 Cookie 在未登录时尝试，但登录后风控通过率更高；收藏夹与全部写操作需要已登录会话。
- `bb_coin_video` 默认 `like=false`，只有用户明确传入 `like=true` 时才会同时点赞。
- 本次包改动没有自动挂载到任何 profile 版本或 Connectors 目录行；版本集成与真实扫码登录验收由发布负责人完成。

### 验证

单元测试覆盖公开文档中的 WBI mixin key 与签名向量、HTML/时长/视频标识归一化、用模拟 fetch 验证的搜索/详情/评论/用户/用户投稿/收藏夹流程、二维码创建/轮询状态与 Cookie 提取、会话存储权限与校验、工具注册/披露、参数校验、写请求表单与错误码、停用/未登录拒绝、客户端路由调用以及技能载体 sections。本次改动未在本机执行真实接口验证（真实扫码登录与冒烟测试由发布负责人完成）。
