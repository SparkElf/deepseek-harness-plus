# Changelog

## [Unreleased]

### 新增

- 新增 `@sparkelf/dsh-bilibili` 哔哩哔哩（B站）连接器：支持用哔哩哔哩 App 扫码登录（`passport.bilibili.com` 的 `qrcode/generate` 与 `qrcode/poll` 86101/86090/86038/0 状态），会话保存到 `$DSH_HOME/data/bilibili/session.json`（0600 原子写入、目录 0700）。
- 自包含的哔哩哔哩网页客户端：WBI 签名（`w_rid`/`wts`，mixin key 重排表，密钥来自 `x/web-interface/nav` 并缓存）、`x/frontend/finger/spi` 指纹 Cookie（`buvid3`/`buvid4`/`b_nut`）、浏览器请求头、Cookie 容器、`Set-Cookie` 合并与 `requestDelayMs` 限速。
- 19 个隐藏模型工具（`group: 'bilibili'`，`unlockBy: ['skill:bilibili']`）：`bb_login_status`、`bb_login_qr_create`、`bb_login_qr_poll`、`bb_logout`、`bb_search_videos`、`bb_get_video`、`bb_get_comments`、`bb_get_user`、`bb_get_user_videos`、`bb_self_info`、`bb_list_my_favorites`、`bb_get_favorites`，以及仅在用户明确要求时执行的写操作 `bb_like_video`、`bb_coin_video`、`bb_favorite_video`、`bb_follow_user`、`bb_comment_video`、`bb_delete_comment`、`bb_like_comment`。
- 明确的中文错误：已停用、未登录/登录过期（`-101`）、CSRF 失败（`-111`）、风控拦截（HTTP 412 / `-412` / `-352` / HTTP 429 / `-509`）、WBI 签名被拒（`v_voucher` 刷新密钥重试一次）与写操作业务错误码。
- 连接器设置页区块（状态、启用开关、扫码登录二维码约 2 秒轮询、退出登录）与 `/api/bilibili/{status,config,login/qr,login/qr/poll,logout}` 路由；中英文 locale、随包 `bilibili` 技能与 `references/tools.md`、中英文 README 与 Agent Note。
