# Agent Note: 支持扫码登录、WBI 签名与网页工具的哔哩哔哩连接器

Status: implemented

[English](2026-12-18-bilibili-connector.md) | 中文

## 问题

用户希望 DeepSeek Harness 会话能直接按关键词搜索哔哩哔哩（B站）视频、读取视频详情与评论、查看用户资料与投稿、管理收藏夹，并在用户明确要求时执行互动写操作，不必离开 harness。哔哩哔哩网页接口不是官方公开 API：许多接口要求 WBI 签名（用 `x/web-interface/nav` 暴露的每日 `img_key`/`sub_key`，经 64 项字符重排表与 MD5 计算 `w_rid` 与 `wts`）、浏览器风格的请求头（`Referer: https://www.bilibili.com/`、桌面 Chrome User-Agent，POST 还需 `Origin` 与表单编码），以及至少包含 `buvid3` 指纹 Cookie 的 Cookie 容器（登录后还带 `SESSDATA`、`bili_jct`、`DedeUserID`、`DedeUserID__ckMd5` 与 `sid`）。登录需要在哔哩哔哩 App 中扫描二维码并在手机上确认。工具需要保持隐藏，直到用户提出哔哩哔哩相关需求。

## 决定

`@sparkelf/dsh-bilibili`（downstream/packages/plugins/bilibili）拥有完整连接器能力。Host 插件的 `src/protocol.ts` 定义 `BilibiliClient`：在 `wbiSignedQuery` 中用文档给出的 mixin key 重排表签名（参数按键名排序，参数值过滤 `!'()*` 后用 `encodeURIComponent` 编码，`wts` 为秒级时间戳，排序查询串加上 32 位 mixin key 取 MD5）；从 `x/web-interface/nav` 获取密钥（访客也会返回 `wbi_img`），缓存六小时，并在接口返回 code `-352` 或 `v_voucher` 载荷时刷新一次重试。缺少 `buvid3` 时会尝试一次 `GET x/frontend/finger/spi`，保存 `buvid3`（`b_3`）、`buvid4`（`b_4`）与 `b_nut`。每个请求都经过 `requestDelayMs` 限速，携带浏览器请求头与 Cookie 容器，并把 `Set-Cookie` 响应头合并进容器。

扫码登录调用 `passport.bilibili.com/x/passport-login/web/qrcode/generate`（返回要渲染成二维码的登录链接与 `qrcode_key`），并轮询 `.../qrcode/poll?qrcode_key=`。内部状态码 86101（未扫码）、86090（已扫码未确认）、86038（已失效）与 0（成功）分别映射为 `waiting`、`scanned`、`expired` 与 `confirmed`。确认成功时，客户端合并轮询响应 `Set-Cookie` 响应头与跨域 `data.url` 查询参数中的 Cookie（`SESSDATA`、`bili_jct`、`DedeUserID`、`DedeUserID__ckMd5`、`sid` 以及指纹 Cookie），随后插件通过 `nav` 校验身份，并经 `src/session.ts` 把 `{ cookies, mid, nickname, avatar, savedAt }` 默认保存到 `$DSH_HOME/data/bilibili/session.json`，采用临时文件、0600 权限和原子重命名写入，目录权限为 0700。`logout` 只清除本机会话。

读取面覆盖 `/x/web-interface/wbi/search/type`（关键词搜索，归一化带 `<em>` 高亮的标题、HTML 实体、时钟格式时长与协议相对封面）、`/x/web-interface/view`（视频详情，接受 BV 号、av 号或纯数字 aid）、`/x/v2/reply`（评论及分页与预览子回复；`sort` 的 `time`/`like`/`reply` 映射为 API 0/1/2）、`/x/space/wbi/acc/info` 加 `/x/relation/stat`（用户资料）、`/x/space/wbi/arc/search`（用户投稿）、`/x/v3/fav/folder/created/list-all`（收藏夹列表；`attr` 的 bit 1 区分其他收藏夹与默认收藏夹）与 `/x/v3/fav/resource/list`（收藏夹内容）。公开读取可用指纹 Cookie 在未登录时尝试；收藏夹、`bb_self_info` 与全部写操作需要已登录会话。

写操作面是带 `csrf`（Cookie `bili_jct`）的表单 POST：`/x/web-interface/archive/like`（`like` 1 点赞 / 2 取消）、`/x/web-interface/coin/add`（`multiply` 1-2、`select_like` 0/1）、`/x/v3/fav/resource/deal`（`rid`、`type=2`、`add_media_ids`/`del_media_ids`；省略 `media_id` 时收藏使用由 `attr` 判定的默认收藏夹，取消收藏通过 `/x/v3/fav/resource/ids` 扫描账号的全部收藏夹）、`/x/relation/modify`（`fid`、`act` 1 关注 / 2 取消关注、`re_src=11`）、`/x/v2/reply/add`（`type=1`、`oid`、`message`，可选 `root`/`parent` 并按顶层回复补默认值）、`/x/v2/reply/del`（`type=1`、`oid`、`rpid`）与 `/x/v2/reply/action`（`type=1`、`oid`、`rpid`、`action` 1 点赞 / 0 取消点赞）。错误映射把 `-101`（未登录）映射为 `BilibiliSessionExpiredError`，`-111`（CSRF）映射为 `BilibiliCsrfError`，`-352`/`v_voucher` 映射为 `BilibiliSignatureError`，HTTP 412、`-412`、HTTP 429 与 `-509` 映射为 `BilibiliRiskError`，并用中文解释常见业务错误码（投币、收藏、关注、评论、点赞）。

19 个模型工具以 `group: 'bilibili'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:bilibili'] }` 注册：`bb_login_status`、`bb_login_qr_create`、`bb_login_qr_poll`、`bb_logout`、`bb_search_videos`、`bb_get_video`、`bb_get_comments`、`bb_get_user`、`bb_get_user_videos`、`bb_self_info`、`bb_list_my_favorites`、`bb_get_favorites`、`bb_like_video`、`bb_coin_video`、`bb_favorite_video`、`bb_follow_user`、`bb_comment_video`、`bb_delete_comment` 与 `bb_like_comment`。读取随包技能载体 `src/skill.ts` 提供的 `skills/bilibili/SKILL.md`（其 frontmatter `sections` 把 `references/tools.md` 绑定到 `bilibili` 工具组）后解锁。浏览器端在 `plugins.bundle.config` 槽位注册区块，显示登录状态、启用开关、会话路径、「扫码登录」按钮（二维码渲染与约 2 秒轮询）与「退出登录」按钮。Host 在 `/api/bilibili/*` 下提供状态、配置（`enabled`、`requestDelayMs`、`requestTimeoutMs`）、二维码创建/轮询与退出登录路由。配置总开关默认开启；停用时 `bb_login_status` 与 `bb_logout` 仍可用，二维码登录与其余工具拒绝请求。写操作工具描述中写明用户明确授权与限制：评论内容必须来自用户本人或经用户确认，删除不可恢复且需先确认，投币数量为 1–2 枚，且 `bb_coin_video` 默认 `like=false`。

## 曾考虑的替代

**使用 npm 包 `@seiuna/bilibili-api`。** 否决：连接器只需少量端点，WBI 算法与二维码 Cookie 提取足够紧凑且确定；用 `node:crypto` 自行实现可以让包像小红书与抖音连接器一样自包含，避免新增运行时依赖、lockfile 变更与 THIRD_PARTY_NOTICES 条目，同时把错误映射与限速保留在本插件控制之下。

**浏览器辅助或 Cookie 导入登录。** 否决：哔哩哔哩二维码登录可以用纯 HTTP 客户端完成（`qrcode/generate` 与 `qrcode/poll`），不像抖音那样必须依赖浏览器或手工导出 Cookie。连接器页会把返回的登录链接渲染为二维码图片。

**把 HTTP 412 或 `-352` 当成空结果。** 否决：这样会让模型误报没有视频/评论；风控拦截必须是明确的中文错误，让模型告知用户停止并稍后再试。

**加入视频投稿/发布与动态发布。** 本次范围外：这些流程需要分片上传、创作者权限与更重的校验；连接器覆盖读取与上述互动写操作。

## 后果

harness 获得一个带持久且仅当前用户可读会话文件、隐藏工具与明确风控处理的扫码登录哔哩哔哩连接器，不引入运行时依赖或浏览器要求。代价是依赖非官方接口，其 WBI 密钥每日轮换、风控规则（HTTP 412、`-352`、`v_voucher`、429）可能变化；连接器会刷新 WBI 密钥一次，仍失败则明确报错而不会循环重试。每个 `sessionPath` 只保存一个会话，不支持多账号。评论验证码要求（12015）无法由连接器自动完成，会明确报错。单元测试覆盖公开文档中的 WBI 向量、归一化、用模拟 fetch 验证的搜索/视频/评论/用户/用户投稿/收藏夹流程、二维码状态与 Cookie 提取、会话权限/校验、工具注册/披露、参数校验、写请求表单与错误码、停用/未登录拒绝、客户端路由调用以及技能载体。本次改动未执行真实扫码登录的接口验证；真实登录冒烟测试与 profile 版本集成由发布负责人完成。
