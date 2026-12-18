# 哔哩哔哩连接器工具参考

读取本参考后，以下 `bilibili` 工具组的 `bb_*` 模型工具会在下一步解锁并出现在工具列表中。所有工具都要求插件 `enabled=true`（默认开启）。搜索、视频详情、评论、用户资料、用户投稿为公开读取接口（有 `buvid3` 浏览器指纹 Cookie，登录后风控通过率更高）；收藏夹列表/内容、`bb_self_info` 与全部写操作要求已登录。写操作工具只应在用户明确要求并确认目标时调用；遇到风控拦截时立即停止。

## 登录与状态

- `bb_login_status()`：读取连接器登录状态。返回 `enabled`、`loggedIn`、`mid`、`nickname`、`avatar`、`savedAt`、`sessionPath`、`pendingQr`；已保存会话时会实时调用 nav 接口校验，返回 `verified` 与可选 `message`；过期时会清除会话并报告未登录。停用状态下也可调用。
- `bb_login_qr_create()`：创建一次新的扫码登录。返回 `qrUrl`（要展示为二维码或交给用户的哔哩哔哩登录链接）、`qrKey`（轮询密钥，即 `qrcode_key`）、`expiresInSeconds`（约 180 秒）和操作说明 `instructions`。已登录时拒绝，需先退出登录。
- `bb_login_qr_poll(qr_key)`：轮询二维码状态。`status` 为 `waiting`（未扫码）、`scanned`（已扫码，请在手机上确认）、`confirmed`（登录成功并已保存会话，带 `user { mid, nickname, avatar }`）、`expired`（已过期，需要重新调用 `bb_login_qr_create`）。建议每约 2 秒轮询一次，不要在 `confirmed`/`expired` 后继续轮询。
- `bb_logout()`：清除本机会话文件与内存登录态（不调用远端注销），返回最新状态视图。仅在用户明确要求退出登录时调用。

## 搜索与读取

- `bb_search_videos(keyword, page?, order?)`：按关键词搜索哔哩哔哩公开视频。`page` 从 1 开始（默认 1）；`order` 取 `totalrank`（综合，默认）、`click`（最多播放）、`pubdate`（最新发布）、`dm`（最多弹幕）、`stow`（最多收藏）、`scores`（最多评论）。返回 `{ keyword, page, pageSize, total, pages, hasMore, items }`；每条 `items` 含 `bvid`、`aid`、`title`（已去除 `<em>` 高亮标签）、`author`、`mid`、`duration`（秒）、`play`、`danmaku`、`like`、`favorites`、`pubdate`、`cover`、`url`、`description`、`typename`。搜索接口遇到风控会返回明确的错误（HTTP 412 / code -352 等），不会返回空列表冒充没有结果。
- `bb_get_video(video_id)`：读取一个视频的详情。`video_id` 接受 BV 号（如 `BV1xx411c7mD`）、av 号（如 `av170001`）或纯数字 `aid`。返回 `bvid`、`aid`、`title`、`desc`、`cover`、`duration`（秒）、`pubdate`、`ctime`、`owner { mid, name, face }`、`stats { view, danmaku, reply, favorite, coin, share, like }`、`cid`、`videos`（分P 数）、`tname`、`pages [{ cid, page, part, duration }]`、`url`。
- `bb_get_comments(video_id, page?, sort?)`：读取视频的一页评论。`video_id` 同上；`page` 从 1 开始（默认 1）；`sort` 取 `time`（按时间，默认）、`like`（按点赞数）、`reply`（按回复数）。返回 `{ aid, bvid, page, pageSize, total, totalAll, hasMore, comments }`；每条顶层评论含 `rpid`、`author { mid, uname, face }`、`message`、`like`、`ctime`、`replyCount`、`root`、`parent`、`location`（IP 属地）、`subReplies`（预览子回复，含 `rpid`、作者、内容、点赞数、时间）。
- `bb_get_user(mid)`：读取用户公开资料。`mid` 必须是数字 UID。返回 `{ mid, name, sex, face, sign, level, birthday, official { role, title, desc, type }, vip { status, type, label }, following, follower, url }`。
- `bb_get_user_videos(mid, page?)`：读取用户投稿视频的一页列表。`mid` 必须是数字 UID；`page` 从 1 开始（默认 1）。返回 `{ mid, page, pageSize, total, hasMore, items }`；每条投稿含 `bvid`、`aid`、`title`、`desc`、`cover`、`author`、`duration`、`play`、`danmaku`、`comment`、`favorites`、`pubdate`、`url`。
- `bb_self_info()`：读取当前登录账号自己的信息（nav 接口）。返回 `loggedIn: true`、`mid`、`uname`、`face`、`coins`（硬币数）、`bcoinBalance`（B币余额）、`level`、`moral`、`vipStatus`、`vipType`、`vipLabel`。未登录或会话过期时会明确报错并清除过期会话。

## 收藏夹

- `bb_list_my_favorites()`：列出当前登录账号创建的收藏夹。返回 `{ mid, count, folders }`；每个收藏夹含 `mediaId`（完整 media_id）、`fid`、`mid`、`title`、`mediaCount`、`attr`、`isDefault`（是否默认收藏夹）、`isPrivate`（是否私密）。
- `bb_get_favorites(media_id, page?)`：读取一个收藏夹的一页视频明细。`media_id` 来自 `bb_list_my_favorites` 的 `mediaId`；`page` 从 1 开始（默认 1）。返回 `{ mediaId, title, page, pageSize, total, hasMore, items }`；每条内容含 `aid`、`bvid`、`title`、`desc`、`cover`、`author`、`authorMid`、`duration`、`play`、`danmaku`、`favorites`、`pubdate`、`favTime`、`available`（是否有效）、`url`。

## 互动写操作（仅在用户明确要求时调用，均需已登录）

- `bb_like_video(video_id, like?)`：给视频点赞（`like=true`，默认）或取消点赞（`like=false`）。返回 `{ ok: true, action: "like_video" | "unlike_video", aid, bvid, liked, message }`。
- `bb_coin_video(video_id, count?, like?)`：给视频投币，`count` 只能为 1 或 2（默认 1）；`like=true` 会同时点赞（默认 `false`）。返回 `{ ok: true, action: "coin_video", multiply, selectLike, likeResult, message }`。
- `bb_favorite_video(video_id, add?, media_id?)`：收藏（`add=true`，默认）或取消收藏（`add=false`）视频。省略 `media_id` 时：收藏使用账号默认收藏夹；取消收藏会在账号的所有收藏夹中查找包含该视频的收藏夹（不在任何收藏夹中时会报错）。返回 `{ ok: true, action: "favorite_video" | "unfavorite_video", aid, bvid, mediaId, mediaTitle, added, prompt, message }`。
- `bb_follow_user(mid, follow?)`：关注（`follow=true`，默认）或取消关注（`follow=false`）用户。返回 `{ ok: true, action: "follow_user" | "unfollow_user", mid, following, message }`。
- `bb_comment_video(video_id, message, root?, parent?)`：在视频下发表评论；传入 `root`/`parent` 时回复某条评论（只传 `parent` 视为回复该顶层评论）。`message` 非空且最多 1000 个字符，必须来自用户本人或经用户确认。返回 `{ ok: true, action: "comment_video", aid, bvid, rpid, root, parent, message }`；`rpid` 以接口返回为准（可能为空字符串，此时不要重复发送，先调用 `bb_get_comments` 核对）。
- `bb_delete_comment(video_id, rpid)`：删除当前账号自己发表的某条评论（或自己管理的评论区下的评论）。不可恢复；执行前向用户确认 `video_id` 与 `rpid`。返回 `{ ok: true, action: "delete_comment", aid, bvid, rpid, message }`。
- `bb_like_comment(video_id, rpid, like?)`：给评论点赞（`like=true`，默认）或取消点赞（`like=false`）。返回 `{ ok: true, action: "like_comment" | "unlike_comment", aid, bvid, rpid, liked, message }`。

## 错误与风控

- 连接器已停用：错误信息提示在「连接器 → 哔哩哔哩」设置中开启 `enabled`。
- 未登录/登录过期（code -101）：错误信息提示先在「连接器 → 哔哩哔哩」页面扫码登录，或调用 `bb_login_qr_create`。先引导用户登录，不要重复调用需要登录的工具。
- CSRF 校验失败（code -111）：登录会话中的 `bili_jct` 缺失、不匹配或已过期；提示用户退出登录（`bb_logout`）后重新扫码登录。
- 风控拦截（HTTP 412、code -412、HTTP 429、code -509）：请求被拒绝或过于频繁；立即停止本轮请求，如实告知用户稍后再试，不要换参数绕过或高频重试。连接器在启动时会通过 `x/frontend/finger/spi` 获取 `buvid3`/`buvid4` 并带上 `b_nut` Cookie，以提高通过率。
- WBI 签名校验未通过（code -352 或响应返回 `v_voucher`）：连接器会自动刷新 WBI 密钥重试一次；若仍失败会明确报错，此时停止请求并告知用户稍后再试。
- 写操作业务错误码会翻译为中文说明，例如：`-104` 硬币不足、`34002` 不能给自己投币、`34004` 投币间隔太短、`11201` 已经收藏过了、`11202` 已经取消收藏了、`11203` 达到收藏上限、`22001` 不能关注自己、`22002` 已经关注该用户、`12002` 评论区已关闭、`12015` 需要评论验证码、`12016` 评论内容包含敏感信息、`12022` 评论已经被删除了、`12051` 重复评论、`65004` 取消点赞失败、`65006` 重复点赞。遇到需要验证码（12015）时如实告知用户当前连接器不能自动完成验证码，请稍后再试或到网页端操作。
- 所有结果都来自哔哩哔哩接口的快照，可能随时间变化；引用时如实说明来源视频/用户/收藏夹，不要编造未返回的字段或数据。
- 写操作需遵守用户明确授权边界：不要主动点赞、投币、收藏、关注、评论或删除，不要批量刷量，不要在回复中输出 Cookie、SESSDATA、bili_jct 或会话凭据。
