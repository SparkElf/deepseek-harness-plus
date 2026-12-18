# Agent Note: 小红书写操作、图文发布与自己的笔记管理

Status: implemented

[English](2026-12-18-xiaohongshu-write-tools.md) | 中文

## 问题

小红书连接器最初只提供登录和读取工具。用户还需要模型能在 DeepSeek Harness 内执行其明确要求的账号操作——给笔记点赞或取消收藏、评论或回复、关注用户、从本机图片发布图文笔记、列出自己的笔记，以及删除自己的笔记或评论。小红书没有这些操作的官方公开 API：写接口与网页接口共用带签名的 `edith.xiaohongshu.com`，创作者平台接口使用独立域名与 app id 为 `ugc` 的 XYW 签名，发布需要“上传授权 → 对象存储 PUT → 创建笔记”的流程，且创作者平台调用可能拒绝仅面向网页的扫码会话。连接器还需要明确的用户意图与确认规则，避免模型静默点赞、评论、发布或删除内容；风控上，所有操作遇到 HTTP 461/471 人机验证响应必须立即停止，不得尝试绕过验证。

## 决定

`@sparkelf/dsh-xiaohongshu` 保留现有 `XhsClient` 的签名与 Cookie 容器架构，并把请求描述扩展出 `host`（`edith` 或 `creator`）与 `appId`。网页写操作以同一签名辅助函数 POST 到 `edith.xiaohongshu.com`：`/api/sns/web/v1/note/like`（`note_oid`）、`/api/sns/web/v1/note/dislike`（`note_oid`）、`/api/sns/web/v1/note/collect`（`note_id`）、`/api/sns/web/v1/note/uncollect`（`note_ids`）、`/api/sns/web/v1/comment/post`（`note_id`、`content`、`at_users: []`，可选 `target_comment_id`）、`/api/sns/web/v1/comment/delete`（`note_id`、`comment_id`）、`/api/sns/web/v1/comment/like` 与 `/api/sns/web/v1/comment/dislike`（`note_id`、`comment_id`）、`/api/sns/web/v1/user/follow` 与 `/api/sns/web/v1/user/unfollow`（`target_user_id`）。创作者平台请求发往 `creator.xiaohongshu.com`，使用 XYW 签名（`signFormat: 'xyw'`、app id `ugc`）与创作者 `Origin`/`Referer` 请求头。

`XhsClient.publishImageNote` 实现图文笔记流程：请求上传授权 `GET /api/media/v1/upload/web/permit?biz_name=spectrum&scene=image&file_count=N&version=1&source=web`（按顺序尝试 edith/creator 域名与 XYW/XYS 签名变体，再展开 `uploadTempPermits[].fileIds` 及其 token、`uploadAddr`），把每张图片 PUT 到 `https://{uploadAddr}/{fileId}`（缺省 `ros-upload.xiaohongshu.com`）并携带 `X-Cos-Security-Token` 与图片 content type，通过 `POST /web_api/sns/v1/search/topic` 解析可选话题，最后经 `POST /web_api/sns/v2/note` 创建笔记，请求体包含创作者 `Origin`/`Referer`、`common`（`type: 'normal'`、标题、正文、source、`business_binds` JSON、空 `ats`、解析后的 `hash_tag`、`post_loc: {}`、`privacy_info`）以及 `image_info.images` 条目（`file_id`、metadata、stickers、带 MIME 类型的 `extra_info_json`）。工具读取本机 JPG/JPEG/PNG 文件，并校验标题长度（≤20 字）、正文长度（≤1000 字）、图片数量（1–18 张）、图片格式与话题数量（≤10 个）。笔记创建不是幂等操作，因此发布不自动重试；响应缺少笔记 ID 时返回警告，要求模型先调用 `xhs_my_notes` 核对再决定是否重试。视频发布未实现。

自己的笔记列表（`xhs_my_notes`）先尝试创作者接口 `GET /api/galaxy/v2/creator/note/user/posted?tab=0&page=0`，在 HTTP 404/405 时重试旧路径 `/api/galaxy/creator/note/user/posted`，否则回退到以当前登录用户 ID 调用 `GET /api/sns/web/v1/user_posted`，并在结果中标明 `source: 'creator' | 'web'`。删除笔记（`xhs_delete_note`）在创作者域名 POST `/api/galaxy/creator/note/delete`，请求体 `{ note_id }`；由于该接口来自社区观察而非官方确认，HTTP 401/403/404/405、信封错误及其他错误都会被包装成明确说明“删除未确认”的错误，并提示用户到创作者平台网页版手动删除，绝不谎报成功。创作者列表、发布与删除调用复用现有 Cookie 容器；若扫码会话缺少创作者平台 Cookie，列表回退到网页接口，发布/删除报告授权错误。

新增 13 个模型工具，均以 `group: 'xiaohongshu'`、`disclosure: { default: 'hidden', unlockBy: ['skill:xiaohongshu'] }` 与要求用户明确意图的中文描述注册：`xhs_like_note`、`xhs_unlike_note`、`xhs_collect_note`、`xhs_uncollect_note`、`xhs_comment_note`、`xhs_delete_comment`、`xhs_like_comment`、`xhs_unlike_comment`、`xhs_follow_user`、`xhs_unfollow_user`、`xhs_publish_note`、`xhs_my_notes`、`xhs_delete_note`。写操作结果包含明确的 ID（`noteId`、`commentId`、`userId`）与中文消息；删除工具描述要求先确认；发布工具描述要求确认内容与可见范围。所有 API 请求与上传 PUT 都经过现有 `requestDelayMs` 限速。HTTP 461/471 仍抛出携带 `verifytype` 与 `verifyuuid` 的 `XhsVerifyError`，错误消息直接展示人机验证字段；任何工具都不会重试或绕过验证。

## 曾考虑的替代

**导入独立的创作者平台浏览器 Cookie 或增加第二套登录流程。** 本次否决：当前没有 Cookie 导入界面，且现有会话可能满足部分创作者接口。实现会先尝试创作者接口、在文档中说明可能的登录态缺口，并在列表场景回退，而不新增登录机制。

**笔记创建超时或缺少笔记 ID 时自动重试。** 否决：创建笔记不是幂等操作，重试可能发布重复笔记。工具返回缺少 ID 的警告，依赖 `xhs_my_notes` 核对结果。

**通过创作者中心浏览器自动化删除笔记。** 否决：连接器按无浏览器架构设计。实现会尝试 HTTP 接口并明确失败语义；接口不可用时用户可在创作者平台网页版手动删除。

**在同一次改动中实现视频发布。** 延后：视频发布需要转码、首帧、封面等处理，当前无法真机验证；`xhs_publish_note` 只支持图文，并在文档中说明限制。

**把点赞/取消点赞等合并为带布尔参数的单一家族工具（例如 `xhs_note_action`）。** 否决：独立的 like/unlike、collect/uncollect、comment/delete、follow/unfollow 工具让用户意图在工具名中更明确，也与连接器现有按动作拆分的读取工具一致。

## 后果

连接器现在可以代表用户执行明确请求的互动、图文发布与自己的笔记管理；工具描述、中文诊断与确认措辞让不可恢复操作保持可见。如果模型误用，写操作会提高账号风险；现有请求间隔、人机验证停止机制与 `enabled`/登录门禁保持不变，且不存在自动绕过验证码。由于当前没有可用登录会话，创作者平台流程（上传授权、发布创建、创作者列表、创作者删除）未能真机验证；单元测试覆盖了其请求路径、请求体、签名请求头、归一化器、回退顺序、参数校验与错误映射。拿到有效登录会话后仍需真机验证，尤其是网页扫码 Cookie 容器是否满足创作者平台接口，以及 `/api/galaxy/creator/note/delete` 是否仍被接受。连接器现在注册 22 个模型工具，随包技能与 README 不再描述为只读。

本记录取代 [小红书连接器：扫码登录](2026-12-18-xiaohongshu-connector.zh.md) 中的只读限制；该记录描述的登录与读取能力仍然有效。