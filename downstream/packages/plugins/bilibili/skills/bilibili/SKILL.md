---
name: bilibili
summary: 哔哩哔哩连接器：扫码登录、搜索与读取视频/评论/用户/收藏夹，按用户明确要求点赞投币收藏关注评论
description: "使用哔哩哔哩（B站）连接器模型工具：查看扫码登录状态、生成登录二维码并轮询扫码结果，按关键词搜索公开视频、读取视频详情/评论/用户资料/投稿列表/收藏夹，并在用户明确要求时点赞、取消点赞、投币、收藏、取消收藏、关注、取消关注、发表评论、删除自己评论、给评论点赞。Use when the user asks to search Bilibili videos, read Bilibili video details or comments, inspect Bilibili users or favorites, or explicitly asks to like, coin, favorite, follow, comment on, or delete a Bilibili video/comment."
sections:
  - ref: references/tools.md
    tools: [bilibili]
---

# 哔哩哔哩连接器

本技能提供 `@sparkelf/dsh-bilibili` 的模型工具用法。`bb_*` 工具默认隐藏，只在本技能绑定的参考被读取后解锁。

**先解锁工具**：调用 `skill({ name: "bilibili", ref: "references/tools.md" })` 读取 [references/tools.md](references/tools.md)。读取成功后，`bb_*` 工具会在下一步出现在工具列表中。

## 何时用

- 用户想按关键词搜索哔哩哔哩（B站）视频，或查看热门/最新/最多播放等排序结果；
- 用户给出 BV 号、av 号或视频链接，要读取视频详情（标题、UP 主、数据、分P、简介）或评论；
- 用户想查看某个 UP 主的资料或投稿视频列表；
- 用户要检查哔哩哔哩连接器的登录状态，或让你引导其扫码登录；
- 用户想查看自己创建的收藏夹或某个收藏夹的内容；
- 用户**明确要求**执行写操作：给视频点赞/取消点赞、投币、收藏/取消收藏、关注/取消关注用户、发表评论或回复、删除自己发表的评论、给评论点赞/取消点赞。

## 登录

1. 先调用 `bb_login_status` 查看是否已登录（该工具会实时调用 nav 接口校验登录态，过期会如实报告并清除过期会话）。
2. 未登录时调用 `bb_login_qr_create`，把返回的 `qrUrl` 以二维码或可点击链接的形式交给用户，请用户用哔哩哔哩 App 扫码并在手机上确认。也可以提示用户打开 DSH 的「连接器 → 哔哩哔哩」页面点击「扫码登录」，页面会直接显示二维码。
3. 用户扫码后每约 2 秒调用一次 `bb_login_qr_poll(qr_key)`，直到 `status` 为 `confirmed`（登录成功并已保存会话）或 `expired`（二维码过期，需要重新生成）。`scanned` 表示已扫码待手机确认，应继续轮询。二维码约 3 分钟内有效。
4. 需要退出登录时调用 `bb_logout`（仅清除本机会话文件与内存登录态）。

## 查询流程

1. 用 `bb_search_videos` 按关键词搜索视频；每条结果带 `bvid`、`aid`、标题、作者、时长、播放、弹幕、点赞、收藏、封面与链接。`order` 支持 `totalrank`（综合）、`click`（最多播放）、`pubdate`（最新发布）、`dm`（最多弹幕）、`stow`（最多收藏）、`scores`（最多评论）。
2. 用返回的 `bvid`/`aid` 调用 `bb_get_video` 读取详情、`bb_get_comments` 读取评论。评论结果里的顶层评论 `rpid` 可用于 `bb_comment_video` 的 `root`/`parent`、`bb_delete_comment` 与 `bb_like_comment`。
3. 从视频作者或评论作者拿到 `mid` 后，用 `bb_get_user` 读取资料、`bb_get_user_videos` 列出投稿；自己的资料用 `bb_self_info`。
4. 查看收藏夹：`bb_list_my_favorites` 获取收藏夹的 `mediaId`，再用 `bb_get_favorites(media_id)` 翻页读取内容。

## 写操作与确认

1. 先读 `references/tools.md` 解锁工具。
2. 写操作必须基于用户明确意图：用户没有明确要求时，不要主动点赞、投币、收藏、关注、评论、删除或取消收藏；不要批量、循环或重复执行写操作。
3. 评论和回复内容必须来自用户本人或经用户确认的文案；删除评论不可恢复，执行前先向用户确认目标视频与 `rpid`。
4. 投币前确认数量（只能 1 或 2 枚）；`like=true` 会同时点赞，仅在用户明确要求时传入，默认不点赞。收藏/取消收藏省略 `media_id` 时：收藏使用默认收藏夹，取消收藏会在账号的所有收藏夹中查找包含该视频的收藏夹。
5. 写操作结果以工具返回的字段为准（点赞/投币/收藏/关注标志、评论 `rpid`）；若评论接口未返回 `rpid`，不要重复发送，应先调用 `bb_get_comments` 核对。

## 纪律与风控

1. 先读 `references/tools.md` 解锁工具。
2. 连接器内置请求最小间隔（默认约 1.2 秒）。不要为凑数据高频、批量、循环地翻页、抓取或执行写操作；按用户需求做有限次请求。
3. 遇到风控拦截（错误信息含「风控」/HTTP 412/code -412/code -352/HTTP 429/code -509）或 WBI 签名校验未通过（`v_voucher`）时，立即停止请求，如实告知用户被风控拦截、稍后再试，不要换参数绕过或高频重试。
4. 遇到未登录或登录过期（code -101）时，先用 `bb_login_status` 确认状态并引导用户重新扫码登录；不要反复调用需要登录的工具。遇到 CSRF 校验失败（code -111）时，提示用户退出后重新扫码登录。
5. 不要猜测 BV 号、`aid`、`mid`、`rpid` 或 `media_id`；不确定时先用搜索、投稿列表、评论列表或收藏夹列表确认。
6. 只返回与用户请求相关的信息；登录会话保存在本机，不要在回复里输出 cookie、SESSID、bili_jct 或任何凭据。

## 已知限制

- 网页接口为非官方接口，端点与风控要求可能随时变化；部分接口（如搜索、用户空间、评论）会校验 WBI 签名与 `buvid3` Cookie，遇到风控时会明确报错而不是返回空结果。
- 不支持视频投稿/发布、动态发布、发送弹幕、私信、修改资料等操作；仅覆盖搜索/读取与上述互动写操作。
- 公开读取（搜索、视频详情、评论、用户资料、投稿列表）无需登录即可尝试，但登录后风控通过率更高；收藏夹列表/内容、`bb_self_info` 与全部写操作需要已登录会话。
