---
name: xiaohongshu
summary: 小红书连接器：扫码登录、搜索与读取笔记、点赞收藏评论关注、发布图文与个人笔记管理、旋转人机验证
description: "使用小红书连接器模型工具：查看扫码登录状态、生成登录二维码并轮询扫码结果、搜索与读取小红书笔记/评论/用户资料，在遇到 HTTP 461/471 人机验证时获取旋转验证码图片并提交角度，并在用户明确要求时点赞、取消点赞、收藏、评论、删除评论、关注用户、发布图文笔记以及查看/删除自己的笔记。Use when the user asks to search or read Xiaohongshu notes, comments, or user profiles, solve a Xiaohongshu captcha, or explicitly asks to like, collect, comment, follow, publish, list, or delete their own Xiaohongshu content."
sections:
  - ref: references/tools.md
    tools: [xiaohongshu]
---

# 小红书连接器

本技能提供 `@sparkelf/dsh-xiaohongshu` 的模型工具用法。`xhs_*` 工具默认隐藏，只在本技能绑定的参考被读取后解锁。

**先解锁工具**：调用 `skill({ name: "xiaohongshu", ref: "references/tools.md" })` 读取 [references/tools.md](references/tools.md)。读取成功后，`xhs_*` 工具会在下一步出现在工具列表中。

## 何时用

- 用户想按关键词搜索小红书笔记、话题或内容；
- 用户给出笔记或用户信息，要读取笔记正文、互动数据、标签、图片/视频链接或评论；
- 用户想查看某个小红书用户的资料或主页笔记列表；
- 用户要检查小红书连接器的登录状态，或让你引导其扫码登录；
- 用户**明确要求**执行写操作：给笔记点赞/取消点赞、收藏/取消收藏、评论或回复、删除自己发表的评论、关注/取消关注用户、发布图文笔记、查看或删除自己发布的笔记；
- 调用小红书工具时遇到 HTTP 461/471 人机验证（`verifytype`/`verifyuuid`），需要按提示完成旋转验证码。

## 登录

1. 先调用 `xhs_login_status` 查看是否已登录（该工具会实时校验登录态，过期会如实报告）。
2. 未登录时调用 `xhs_login_qr_create`，把返回的 `qr_url` 以二维码或可点击链接的形式交给用户，请用户用小红书 App 扫码并在手机上确认。也可以提示用户打开 DSH 的「连接器 → 小红书」页面点击「扫码登录」，页面会直接显示二维码。
3. 用户扫码后每约 2 秒调用一次 `xhs_login_qr_poll(qr_id, code)`，直到 `status` 为 `confirmed`（登录成功并已保存会话）或 `expired`（二维码过期，需要重新生成）。`scanned` 表示已扫码待手机确认，应继续轮询。

## 查询流程

1. 用 `xhs_search_notes` 搜索关键词；结果里的每个笔记都带 `id` 和 `xsec_token`。
2. 用同一个 `xsec_token` 调用 `xhs_get_note` 读取笔记详情、`xhs_get_comments` 读取评论。也可以从 `xhs_list_user_notes` 拿到用户笔记及其 `xsec_token`。缺少 `xsec_token` 时接口可能拒绝或返回空结果，不要编造 token。
3. 从笔记作者里拿到 `user_id` 后，用 `xhs_get_user` 读取资料、`xhs_list_user_notes` 列出其笔记；自己的资料用 `xhs_self_info`。

## 写操作与确认

1. 先读 `references/tools.md` 解锁工具。
2. 写操作必须基于用户明确意图：用户没有明确要求时，不要主动点赞、收藏、评论、关注、发布或删除；不要批量、循环或重复执行写操作。
3. 评论和回复内容必须来自用户本人或经用户确认的文案；删除评论、删除笔记不可恢复，执行前先向用户确认目标 ID（删除笔记先调用 `xhs_my_notes` 核对归属）。
4. 发布笔记前向用户复述标题、正文、图片路径、话题和公开/私密范围并取得确认；默认公开发布，只有用户明确要求时才传 `private=true`。发布只支持图文笔记（JPG/JPEG/PNG，1–18 张），视频发布暂不支持。
5. 写操作结果以工具返回的 `noteId` / `commentId` 为准；若接口未返回笔记 ID，不要声称发布成功，应先调用 `xhs_my_notes` 核对，避免重复发布。

## 我的笔记

- `xhs_my_notes` 优先调用小红书创作者平台接口；若当前登录态没有创作者平台权限，会回退到网页版个人主页接口（`source: "web"`），此时部分统计数据可能缺失。
- `xhs_delete_note` 不可恢复；接口返回错误时会明确说明删除未确认或接口不可用，不要将其描述为已删除成功。失败时建议用户在小红书创作者平台网页版手动删除。
- 发布、删除和创作者平台列表依赖当前扫码登录态；若缺少创作者平台权限，请用户先在网页版创作者平台登录或重新扫码，不要尝试绕过登录或验证。

## 人机验证（旋转验证码）

小红书返回 HTTP 461/471 时，工具错误信息会包含「人机验证（verifytype=...）」。按以下流程用模型看图完成旋转验证码，不要直接放弃或高频重试：

1. 不带参数调用 `xhs_captcha_solve()`：连接器会用最近一次 461/471 的 `verifytype`/`verifyuuid` 注册 redcaptcha 验证码，下载两张图片并在结果中返回 `rid`、`backgroundPath`、`captchaPath` 以及可选的 `suggestedAngle`。
2. 如果 `read_image` 工具可用，分别查看 `backgroundPath`（背景图，中心圆形区域缺失）与 `captchaPath`（中心的圆形验证图，当前已被旋转）。判断把中心圆图**顺时针**旋转多少度（0–360，0 表示已对齐）才能与背景画面在圆边处无缝衔接。`suggestedAngle` 是程序根据边缘颜色连续性估算的参考值（仅 PNG 可提供），不可靠时以肉眼判断为准；也可以把两张图片路径和说明交给用户，请用户判断角度。
3. 确认角度后调用 `xhs_captcha_solve({ angle })` 提交。返回 `success: true` 表示验证通过，随后**重新执行刚才触发人机验证的那次操作一次**（如搜索、读笔记或轮询二维码）。若提交失败或提示验证码过期，重新不带参数调用 `xhs_captcha_solve()` 获取新验证码，不要连续盲试。
4. 验证码图片保存在当前会话文件同目录的 `captcha/` 下，成功后自动清理。

## 纪律与风控

1. 先读 `references/tools.md` 解锁工具。
2. 连接器内置请求最小间隔（默认约 1.2 秒）。不要为凑数据高频、批量、循环地翻页、抓取或执行写操作；按用户需求做有限次请求。
3. 遇到人机验证（错误信息含「人机验证」以及 `verifytype`/`verifyuuid` 或 HTTP 461/471）时，先按「人机验证（旋转验证码）」流程调用 `xhs_captcha_solve`；若无法获取或提交验证码，立即停止请求并如实告知用户稍后再试，不要换参数绕过。遇到 HTTP 429 时降低频率并停止本轮请求。
4. 不要猜测笔记 ID、用户 ID、评论 ID 或 xsec_token；不确定时先用搜索、评论列表或 `xhs_my_notes` 确认。
5. 只返回与用户请求相关的信息；登录会话保存在本机，不要在回复里输出 cookie、session 或任何凭据。
