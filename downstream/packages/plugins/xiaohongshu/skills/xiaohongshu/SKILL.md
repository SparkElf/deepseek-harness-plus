---
name: xiaohongshu
summary: 小红书连接器：扫码登录、笔记搜索与详情、评论、用户主页
description: "使用小红书连接器模型工具：查看扫码登录状态、生成登录二维码并轮询扫码结果、按关键词搜索小红书笔记、读取笔记详情与评论、查看用户资料与用户笔记。Use when the user asks to search Xiaohongshu notes, read a Xiaohongshu note or its comments, or look up a Xiaohongshu user profile. Read-only: never publishes, likes, comments, or follows."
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
- 用户要检查小红书连接器的登录状态，或让你引导其扫码登录。

## 登录

1. 先调用 `xhs_login_status` 查看是否已登录（该工具会实时校验登录态，过期会如实报告）。
2. 未登录时调用 `xhs_login_qr_create`，把返回的 `qr_url` 以二维码或可点击链接的形式交给用户，请用户用小红书 App 扫码并在手机上确认。也可以提示用户打开 DSH 的「连接器 → 小红书」页面点击「扫码登录」，页面会直接显示二维码。
3. 用户扫码后每约 2 秒调用一次 `xhs_login_qr_poll(qr_id, code)`，直到 `status` 为 `confirmed`（登录成功并已保存会话）或 `expired`（二维码过期，需要重新生成）。`scanned` 表示已扫码待手机确认，应继续轮询。

## 查询流程

1. 用 `xhs_search_notes` 搜索关键词；结果里的每个笔记都带 `id` 和 `xsec_token`。
2. 用同一个 `xsec_token` 调用 `xhs_get_note` 读取笔记详情、`xhs_get_comments` 读取评论。也可以从 `xhs_list_user_notes` 拿到用户笔记及其 `xsec_token`。缺少 `xsec_token` 时接口可能拒绝或返回空结果，不要编造 token。
3. 从笔记作者里拿到 `user_id` 后，用 `xhs_get_user` 读取资料、`xhs_list_user_notes` 列出其笔记；自己的资料用 `xhs_self_info`。

## 纪律与风控

1. 先读 `references/tools.md` 解锁工具。
2. 连接器是**只读**的：不提供发布、点赞、收藏、评论、关注、私信等写操作。用户要求这些操作时明确说明当前不支持。
3. 连接器内置请求最小间隔（默认约 1.2 秒）。不要为凑数据高频、批量、循环地翻页或抓取；按用户需求做有限次查询。
4. 遇到人机验证（错误信息含 `verifytype=`）或 HTTP 429 时立即停止请求，如实告知用户稍后再试，不要换参数绕过。
5. 不要猜测笔记 ID、用户 ID 或 xsec_token；不确定时先用搜索或已知链接确认。
6. 只返回与用户请求相关的信息；登录会话保存在本机，不要在回复里输出 cookie、session 或任何凭据。