# 小红书连接器工具参考

读取本参考后，以下 `xiaohongshu` 工具组的 `xhs_*` 模型工具会在下一步解锁并出现在工具列表中。所有工具都需要插件 `enabled=true`（默认开启）；除登录状态、二维码创建与轮询外，其余工具都要求已登录小红书。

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

## 错误与风控

- 未登录/登录过期：错误信息会提示先在「连接器 → 小红书」页面扫码登录，或调用 `xhs_login_qr_create`。先引导用户登录，不要重复调用需要登录的工具。
- 人机验证：错误信息含「人机验证（verifytype=...）」；此时立即停止请求，告诉用户需要稍后再试，不要继续轮询或重试。
- HTTP 429/请求过于频繁：降低请求频率并停止本轮查询，稍后再试。
- 接口暂不支持（code -1）：诚实告知用户该查询当前不可用，不要用其他工具伪造结果。
- 所有结果都来自小红书公开接口的快照，可能随时间变化；引用时如实说明来源笔记/用户，不要编造未返回的字段或数据。
- 连接器不提供任何写操作（发布、点赞、收藏、评论、关注、私信），用户提出这类请求时直接说明当前不支持。