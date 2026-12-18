# 小红书连接器工具参考

读取本参考后，以下 `xiaohongshu` 工具组的 `xhs_*` 模型工具会在下一步解锁并出现在工具列表中。所有工具都需要插件 `enabled=true`（默认开启）；除登录状态、二维码创建与轮询、人机验证外，其余工具都要求已登录小红书。写操作工具只应在用户明确要求并确认目标时调用；遇到人机验证按下方「人机验证」流程处理，遇到 429 时立即停止。

## 登录

- `xhs_login_status()`：读取连接器登录状态。已保存会话时会实时调用小红书接口校验；返回 `loggedIn`、`userId`、`nickname`、`redId`、`enabled`、`sessionPath`、`verified`，过期时会清除会话并给出提示。未登录时也能调用。
- `xhs_login_qr_create()`：创建一次新的扫码登录。返回 `qrUrl`（要展示为二维码或交给用户的小红书登录链接）、`qrId`、`code`、`expiresInSeconds` 和操作说明 `instructions`。首次调用会生成全新的访客身份与会话；已登录时拒绝，需先退出登录。
- `xhs_login_qr_poll(qr_id, code)`：轮询二维码状态。`status` 为 `waiting`（等待扫码）、`scanned`（已扫码，请在手机上确认）、`confirmed`（登录成功并已保存会话，带 `user`）、`expired`（已过期，需要重新调用 `xhs_login_qr_create`）。建议每约 2 秒轮询一次，不要在 `confirmed`/`expired` 后继续轮询。

## 搜索与读取

- `xhs_search_notes(keyword, page?, page_size?, sort?, note_type?)`：按关键词搜索笔记。`page` 从 1 开始（默认 1）；`page_size` 1–50（默认 20）；`sort` 取 `general`（默认）、`time_descending` 或 `popularity_descending`；`note_type` 取 `0` 全部（默认）、`1` 视频、`2` 图文。返回 `{ keyword, page, items, hasMore }`，其中每条 `items` 含 `id`、`title`、`desc`、`type`、`author { userId, nickname }`、`likedCount`、`collectedCount`、`commentCount`、`shareCount`、`cover`、`xsecToken`。
- `xhs_get_note(note_id, xsec_token?, xsec_source?)`：读取一篇笔记的详情。强烈建议传入搜索/用户笔记结果里的 `xsec_token`；`xsec_source` 默认 `pc_feed`（来自搜索可传 `pc_search`，来自用户主页可传 `pc_user`）。返回 `id`、`title`、`desc`、`type`、作者与互动计数、`tags`、`images`、`videoUrl`、`cover`、`xsecToken`。返回空结果时会报错并提示检查 `note_id` 与 `xsec_token`。
- `xhs_get_comments(note_id, xsec_token?, cursor?)`：读取笔记的一页评论。`xsec_token` 通常必填（服务端会校验）；`cursor` 传上一页返回的 `cursor` 取下一页，首页留空。返回 `{ comments, cursor, hasMore, total }`；每条评论含 `id`、`content`、`likeCount`、`subCommentCount`、`createTime`、`ipLocation`、`author` 以及预览 `subComments`。
- `xhs_get_user(user_id)`：读取用户公开资料。返回 `{ userId, nickname, redId, desc, ipLocation, stats }`；`stats` 是互动统计（类型到数值的映射）。
- `xhs_list_user_notes(user_id, cursor?, num?)`：读取用户主页的一页笔记。`num` 1–30（默认 30），`cursor` 传上一页返回值翻页。返回 `{ notes, cursor, hasMore }`；每条笔记含 `id`、`title`、`type`、`likedCount`、`cover`、`xsecToken`（可传给 `xhs_get_note`/`xhs_get_comments`）。
- `xhs_self_info()`：读取当前登录账号自己的资料（`userId`、`nickname`、`redId`、`guest`、`loggedIn: true`）。未登录或会话已过期时会明确报错并清除过期会话。

## 互动写操作（仅在用户明确要求时调用）

- `xhs_like_note(note_id)`：给笔记点赞。返回 `{ ok: true, action: "like_note", noteId, message }`。
- `xhs_unlike_note(note_id)`：取消点赞。返回 `{ ok: true, action: "unlike_note", noteId, message }`。
- `xhs_collect_note(note_id)`：收藏笔记。返回 `{ ok: true, action: "collect_note", noteId, message }`。
- `xhs_uncollect_note(note_id)`：取消收藏。返回 `{ ok: true, action: "uncollect_note", noteId, message }`。
- `xhs_comment_note(note_id, content, target_comment_id?)`：发表评论；传入 `target_comment_id` 时回复该评论。`content` 不能为空，必须来自用户本人或经用户确认。返回 `{ ok: true, action: "comment_note", noteId, commentId, targetCommentId, message }`；`commentId` 以接口返回为准（可能为空字符串）。
- `xhs_delete_comment(note_id, comment_id)`：删除当前账号自己发表的某条评论。不可恢复；执行前向用户确认 `comment_id`。返回 `{ ok: true, action: "delete_comment", noteId, commentId, message }`。
- `xhs_like_comment(note_id, comment_id)` / `xhs_unlike_comment(note_id, comment_id)`：给评论点赞或取消点赞。返回 `{ ok: true, action, noteId, commentId, message }`。
- `xhs_follow_user(user_id)` / `xhs_unfollow_user(user_id)`：关注或取消关注用户。返回 `{ ok: true, action, userId, following, message }`。

## 发布与我的笔记

- `xhs_publish_note(title, desc?, image_paths, topics?, private?)`：发布一篇小红书**图文**笔记（视频暂不支持）。
  - `title`：必填，最多 20 个字；`desc`：可选，最多 1000 个字。
  - `image_paths`：必填，本机图片文件路径数组，1–18 张，仅支持 JPG/JPEG/PNG；工具会读取本地文件并上传。
  - `topics`：可选，话题名称数组，最多 10 个；每个话题会先搜索解析为小红书话题条目，解析不到时以无 ID 的话题名提交。
  - `private`：可选，默认 `false`（公开）；`true` 表示私密发布。
  - 返回 `{ ok: true, action: "publish_note", noteId, noteUrl, title, private, imageCount, fileIds, topics, message }`。若发布成功但接口未返回 `noteId`，`message` 会提示先调用 `xhs_my_notes` 核对，不要重复发布。
  - 调用前必须向用户确认标题、正文、图片、话题与可见范围；需要账号具有发布权限。
- `xhs_my_notes(page?, tab?)`：列出当前登录账号自己发布的笔记。`page` 从 0 开始（默认 0），`tab` 默认 0。优先调用小红书创作者平台接口；若当前登录态没有创作者平台权限或接口变更，会自动回退到网页版个人主页接口并使用 `source: "web"`。返回 `{ notes, page, hasMore, source, message }`；每条笔记含 `id`、`title`、`type`、`status`、`likedCount`、`collectedCount`、`commentCount`、`shareCount`、`viewCount`、`cover`、`xsecToken`、`createTime`（回退时部分统计字段可能缺失）。
- `xhs_delete_note(note_id)`：删除当前账号的一篇笔记，**不可恢复**。仅在用户明确指定笔记并再次确认后调用；先用 `xhs_my_notes` 核对归属。返回 `{ ok: true, action: "delete_note", noteId, deleted: true, message }`。若小红书创作者平台删除接口不可用、返回 401/403/404 或网络失败，工具会明确报错说明“笔记未被确认删除”，不会谎报成功；此时请用户到小红书创作者平台网页版手动删除。

## 人机验证

- `xhs_captcha_solve()`：不带 `angle` 调用时，用最近一次 HTTP 461/471 响应里的 `verifytype`/`verifyuuid` 注册 redcaptcha 旋转验证码，下载背景图和中心圆图到本地，返回 `{ rid, backgroundPath, captchaPath, suggestedAngle?, instructions }`。用 `read_image` 查看两张图片，判断把中心圆图顺时针旋转多少度（0–360）能与背景圆边对齐；`suggestedAngle` 是程序根据边缘颜色连续性估算的参考值（仅 PNG 可提供），不确定时以肉眼判断为准。
- `xhs_captcha_solve(angle)`：提交顺时针旋转角度（0–360）。成功返回 `{ success: true, rid, angle, mouseEnd, timeMs, message }`，随后重试刚才触发 461/471 的操作一次；失败会报错并提示重新获取验证码。不传 `angle` 永远是获取新验证码，提交失败后请重新不带参数获取，不要连续盲试。
- 该工具只要求连接器 `enabled=true`，不要求已登录，因此扫码登录轮询遇到 461/471 也能使用。

## 错误与风控

- 未登录/登录过期：错误信息会提示先在「连接器 → 小红书」页面扫码登录，或调用 `xhs_login_qr_create`。先引导用户登录，不要重复调用需要登录的工具。
- 人机验证（HTTP 461/471，错误信息含「人机验证」以及 `verifytype`/`verifyuuid`）：先按上方「人机验证」流程调用 `xhs_captcha_solve` 看图并提交角度，成功后重试原操作一次；若拿不到验证码或提交失败，立即停止请求并如实告知用户稍后再试，不要换参数绕过或高频重试。
- HTTP 429/请求过于频繁：降低请求频率并停止本轮操作，稍后再试。
- 发布/删除/创作者平台接口错误：错误信息会说明是否缺少创作者平台权限、接口是否不可用以及删除是否未确认；据实告知用户，不要声称操作成功。发布接口未返回笔记 ID 时先调用 `xhs_my_notes` 核对，避免重复发布。
- 接口暂不支持（code -1）：诚实告知用户该操作当前不可用，不要用其他工具伪造结果。
- 所有结果都来自小红书接口的快照，可能随时间变化；引用时如实说明来源笔记/用户，不要编造未返回的字段或数据。
- 写操作需遵守用户明确授权边界：不要主动点赞、收藏、评论、关注、发布或删除，不要批量刷量，不要在回复中输出 cookie 或会话凭据。
