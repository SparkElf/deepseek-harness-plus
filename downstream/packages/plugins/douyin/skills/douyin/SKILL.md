---
name: douyin
summary: 抖音连接器：查看登录状态、按关键词搜索公开视频、读取视频评论
description: "使用抖音连接器模型工具：查看抖音登录状态（含实时校验）、按关键词搜索抖音公开视频（作者、点赞/评论/收藏/分享数、封面与播放地址）、读取视频详情与评论。Use when the user asks to search Douyin videos by keyword, find a pet/funny/trending video on Douyin, list a Douyin video's comments, or check the Douyin connector login status."
sections:
  - ref: references/tools.md
    tools: [douyin]
---

# 抖音连接器

本技能提供 `@sparkelf/dsh-douyin` 的模型工具用法。`dy_*` 工具默认隐藏，只在本技能绑定的参考被读取后解锁。

**先解锁工具**：调用 `skill({ name: "douyin", ref: "references/tools.md" })` 读取 [references/tools.md](references/tools.md)。读取成功后，`dy_*` 工具会在下一步出现在工具列表中。

## 何时用

- 用户想按关键词找抖音视频（例如「给我找个宠物视频」「搜一下最近很火的 AI 视频」）；
- 用户给出抖音视频 ID，要读取视频详情或评论；
- 用户要检查抖音连接器的登录状态，或询问如何导入抖音登录 Cookie。

## 登录（网页 Cookie）

1. 先调用 `dy_login_status` 查看是否已导入登录 Cookie；已导入时会实时调用抖音接口校验登录态。
2. 连接器使用浏览器登录后的网页 Cookie 容器（至少需要 `ttwid`，登录账号还需要 `sessionid`）。在「连接器 → 抖音」设置页面的「导入 Cookie」输入框粘贴浏览器导出的 Cookie JSON（`[{ "name": "...", "value": "..." }]`，或 `name=value; ...` 文本）后点击「导入」。
3. 工具不会也不应该接收 Cookie 原文；不要在回复里输出任何 Cookie 值。Cookie 会保存在本机 DSH 数据目录的会话文件中（权限 0600）。

## 查询流程

1. 用 `dy_search_videos` 按关键词搜索公开视频，可指定 `count`、`offset`、`sort`（`general` / `most_liked` / `latest`）和 `publish_time`（`all` / `day` / `week` / `half_year`）。
2. 搜索结果每行包含视频 `id`、`desc`、作者、点赞/评论/收藏/分享数、封面 `cover`、播放地址 `videoUrl`、分享链接 `shareUrl` 与发布时间 `createTime`。挑选符合用户需求的视频并把关键信息告诉用户。
3. 用户想进一步了解某条视频时，用同一 `id` 调用 `dy_get_comments` 读取评论，或用 `dy_get_video` 读取详情（该接口可能受抖音风控签名限制，失败时如实说明）。
4. 搜索结果行里已经带有封面与播放地址；需要给用户看封面时直接引用 `cover` 字段。

## 搜索回退（浏览器辅助）

- 直连协议搜索调用综合搜索接口 `/aweme/v1/web/general/search/single/`（使用浏览器网页参数、不带 `a_bogus`）；同一会话与 IP 连续约两次成功后，抖音会返回 `verify_check` 进入冷却期。如果连接器配置了 `searchCommand`，`dy_search_videos` 会自动改走浏览器辅助回退：通过已登录的抖音页面在 ego-browser 中发起搜索，返回结果里的 `source` 会是 `browser-fallback`；此后 10 分钟内的搜索会直接走回退，不再重复尝试直连（会话或配置变更、到期或直连成功后恢复）。未配置 `searchCommand` 时工具会如实报 `verify_check` 错误，不要编造结果。
- 浏览器辅助回退返回结果时，向用户说明结果来自浏览器辅助搜索即可；评论与用户资料仍走直连接口，不受回退影响。

## 纪律与风控

1. 先读 `references/tools.md` 解锁工具。
2. 连接器内置请求最小间隔（默认约 1.5 秒）。不要为凑数据高频、批量、循环地翻页或抓取；按用户需求做有限次请求。
3. 遇到 `verify_check`（人机校验）、`ArgusSecurityPlugin` 或 HTTP 429 时立即停止请求，如实告知用户该类请求被抖音风控拦截或稍后再试；不要重试、换参数或尝试自动绕过验证码（`searchCommand` 回退由连接器自动执行，不需要也不允许模型自行绕过）。
4. 不要猜测视频 ID；不确定时先用 `dy_search_videos` 确认。所有结果来自抖音网页接口的快照，可能随时间变化；引用时如实说明来源，不要编造未返回的字段。
5. 不要在回复中输出 Cookie、session 或其他凭据。

## 已知限制

- 抖音网页接口是非官方接口，签名与风控可能随时变化；直连综合搜索在工作约两次后会进入 `verify_check` 冷却期，未配置 `searchCommand` 时 `dy_search_videos` 会明确报错而无法拉到结果，`dy_get_video` 可能返回 `ArgusSecurityPlugin` 签名拦截。配置 `searchCommand`（例如随包的 `scripts/ego-search.mjs`）后，搜索会在 `verify_check` 时自动回退到浏览器辅助搜索（结果 `source: "browser-fallback"`），并在 10 分钟内直接走回退。
- 仅支持公开视频的搜索、详情与评论读取；不支持发布、点赞、评论、关注、私信等写操作。
- 不包含抖音开放平台（`douyin-open-cli`）的本人作品/收藏查询；那需要单独的开放平台授权，与网页 Cookie 登录不是同一套凭据。
