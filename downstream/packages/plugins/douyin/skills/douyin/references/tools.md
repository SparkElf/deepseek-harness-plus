# 抖音连接器工具参考

读取本参考后，以下 `douyin` 工具组的 `dy_*` 模型工具会在下一步解锁并出现在工具列表中。所有工具都要求插件 `enabled=true`（默认开启）；除 `dy_login_status` 外的工具都要求已导入可用的抖音网页 Cookie 会话。遇到 `verify_check`、`ArgusSecurityPlugin` 签名拦截或 HTTP 429 时立即停止并如实告知用户。

## 登录与状态

- `dy_login_status()`：读取连接器登录状态。返回 `enabled`、`hasSession`（是否导入了 Cookie 会话）、`loggedIn`（会话是否带登录 Cookie，实时校验后以接口结果为准）、`userId`、`nickname`、`savedAt`、`sessionPath`、`verified`，以及可选提示 `message`。已导入了 Cookie 时会实时调用抖音「当前账号资料」接口校验，并把昵称/用户 ID 写回状态；校验失败（如风控拦截）时会给出 `message`，不会误报已登录。未导入 Cookie 时也能调用。
  - 如何登录：在浏览器登录抖音网页版后，导出 `douyin.com` 的 Cookie（浏览器扩展导出的 JSON 数组 `[{ "name": "...", "value": "..." }]`，或 `name=value; ...` 文本），粘贴到 DSH 的「连接器 → 抖音」页面「导入 Cookie」输入框并点击「导入」；也可以把会话 JSON 手动写到 `sessionPath` 指向的文件（权限 0600）。工具参数不接收 Cookie 原文。

## 搜索与读取

- `dy_search_videos(keyword, count?, offset?, sort?, publish_time?)`：按关键词搜索抖音公开视频。
  - `keyword`：必填，搜索关键词（例如「宠物」「猫 搞笑」）。
  - `count`：每页条数，1–20，默认 16。
  - `offset`：结果偏移量，从 0 开始，默认 0；取下一页时传上次返回的 `cursor`。
  - `sort`：排序，`general`（默认，综合）、`most_liked`（最多点赞）、`latest`（最新发布）。
  - `publish_time`：发布时间过滤，`all`（默认）、`day`（一天内）、`week`（一周内）、`half_year`（半年内）。
  - 返回 `{ keyword, offset, source, items, cursor, hasMore }`；每条 `items` 含 `id`、`desc`、`createTime`（Unix 秒）、`durationMs`、`author { uid, secUid, nickname, avatar }`、`stats { diggCount, commentCount, collectCount, shareCount, playCount }`、`cover`、`videoUrl`、`shareUrl`。`source` 为 `protocol`（直连综合搜索接口，不带 `a_bogus`）或 `browser-fallback`（连接器配置了 `searchCommand` 且在 `verify_check` 时改走浏览器辅助搜索）。
  - 风控提示：同一会话与 IP 连续约两次成功后，综合搜索接口可能返回 `search_nil_info.search_nil_type` 为 `verify_check` 的冷却响应；未配置 `searchCommand` 时工具会抛出错误说明搜索触发了风控校验或处于冷却期（非空结果），不会返回空列表冒充“没有结果”。配置了 `searchCommand` 时工具会自动改走浏览器辅助回退（前提是 ego-browser 中有已登录的抖音页面），并在之后 10 分钟内跳过直连尝试直接走回退。
- `dy_get_video(aweme_id)`：读取一条视频的详情（描述、作者、互动数据、封面、播放地址、时长、分享链接）。需要传入 `dy_search_videos` 返回的 `id`。若抖音详情接口返回 `ArgusSecurityPlugin` 签名拦截或空响应，工具会报错并说明该接口当前不可用；此时应改用搜索结果行里已包含的详情字段。
- `dy_get_comments(aweme_id, cursor?, count?)`：读取一条视频的一页评论。`cursor` 传上一页返回的 `cursor` 取下一页（首页 0），`count` 1–50（默认 20）。返回 `{ awemeId, comments, cursor, hasMore, total }`；每条评论含 `id`、`text`、`createTime`、`diggCount`、`replyCount`、`ipLabel`、`author { uid, secUid, nickname, avatar }`。

## 错误与风控

- 连接器已停用：错误信息提示在「连接器 → 抖音」设置中开启 `enabled`。
- 未导入 Cookie 或会话不可用：错误信息提示先在「连接器 → 抖音」页面导入登录 Cookie。
- `verify_check`（人机校验）：表明搜索接口触发了风控校验或处于冷却期；立即停止请求，如实告知用户，不要高频重试或尝试绕过。
- `browser-fallback`：`dy_search_videos` 返回的 `source: "browser-fallback"` 表示结果来自配置的浏览器辅助回退命令（通常是已登录抖音页面的 ego-browser 搜索），不是直连协议签名；结果字段与直连路径一致。
- `ArgusSecurityPlugin Signature Not Found`：抖音风控拦截，通常表示该接口需要浏览器 secsdk 签名；停止请求并告知用户该接口当前不可用。
- HTTP 429：请求过于频繁，停止本轮操作，稍后再试。
- 所有结果都来自抖音网页接口的快照，可能随时间变化；引用时如实说明来源，不要编造未返回的字段或数据；不要在回复中输出 Cookie、session 或其他凭据。
