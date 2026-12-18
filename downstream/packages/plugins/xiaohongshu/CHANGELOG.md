# Changelog

## [Unreleased]

### 新增

- 新增写操作模型工具：`xhs_like_note` / `xhs_unlike_note`、`xhs_collect_note` / `xhs_uncollect_note`、`xhs_comment_note`、`xhs_delete_comment`、`xhs_like_comment` / `xhs_unlike_comment`、`xhs_follow_user` / `xhs_unfollow_user`，均以同一套签名请求发送到小红书网页接口，返回明确的笔记、评论或用户 ID。
- 新增图文笔记发布 `xhs_publish_note`：读取本机 JPG/JPEG/PNG 图片（1–18 张），通过创作者上传授权与 COS PUT 上传图片，解析可选话题，再经 `/web_api/sns/v2/note` 发布；支持 `private` 私密发布，返回笔记 ID 与链接。视频发布暂不支持。
- 新增 `xhs_my_notes`（优先创作者平台 `/api/galaxy/v2/creator/note/user/posted`，404 时尝试旧路径，失败回退网页版 `user_posted`）与 `xhs_delete_note`（创作者平台 `/api/galaxy/creator/note/delete`，接口不可用或删除未确认时明确报错）。
- `XhsClient` 支持创作者平台域名与 XYW 签名（app id `ugc`）、上传授权多路径回退、COS 图片上传与创作者笔记归一化器。
- 风控：HTTP 461/471 人机验证错误消息包含 `verifytype` 与 `verifyuuid`；所有读写工具及上传 PUT 都经过 `requestDelayMs` 限速，遇到人机验证立即停止且不自动重试或绕过。
- 更新随包 `xiaohongshu` 技能、`references/tools.md`、中英文 README 与连接器页风险提示：移除只读声明，补充写操作的用户确认语义、创作者平台权限与已知限制说明。