# Agent Note: 小红书连接器：扫码登录与模型工具

Status: implemented

[English](2026-12-18-xiaohongshu-connector.md) | 中文

## 问题

用户希望 DeepSeek Harness 会话能直接搜索和读取小红书笔记、评论与用户资料，不必离开 harness。小红书网页接口不是官方公开 API：每个请求都需要浏览器风格的请求头、有效的 Cookie 容器（`a1`、`webId`、`web_session`），以及签名头（`x-s`、`x-s-common`、`x-t`、trace id，搜索/详情流还要 `x-rap-param`）。登录需要小红书 App 扫描二维码，并让 Cookie 会话跨重启保留。该能力还需要一种方式，让模型只在用户提出小红书相关需求时发现这些工具，同时保持最初严格只读的风险姿态。

## 决定

`@sparkelf/dsh-xiaohongshu`（downstream/packages/plugins/xiaohongshu）拥有完整连接器能力。Host 插件的 `src/protocol.ts` 定义 `XhsClient`：使用 `@ikenxuan/xhshow-ts`（`CryptoConfig.forUserAgent`、`Xhshow`、`SessionManager`）生成签名，显式发送浏览器请求头与 `Cookie` 头，把 `Set-Cookie` 合并进 Cookie 容器，并处理 `{code, success, data, msg}` 响应信封。读取端点覆盖 `search/notes`（带 `x-rap-param`）、`feed`（笔记详情）、`comment/page`、`user/otherinfo` 与 `user_posted`（XYW 签名格式），以及 `v2/user/me`（本人信息与访客识别）。HTTP 461/471 抛出携带 `verifytype`/`verifyuuid` 的人机验证错误，code `-100` 表示登录过期，code 300012/300015 分别映射为 IP 限制与签名错误，HTTP 429 映射为限流提示。`requestDelayMs` 对连续请求限速。

扫码登录先以生成的 `a1`/`webId` 调用 `login/activate`，再调用 `login/qrcode/create`（`qr_type: 1`）、带 `service-tag: webcn` 的 `qrcode/userinfo`（codeStatus 0/1/2/3），以及 `login/qrcode/status` 换取 Cookie。`completeLogin` 会重试状态交换，并通过 `v2/user/me` 校验登录用户，直到与已确认的 `userId` 一致，因为第一次完成响应可能仍携带访客会话。`login/qrcode/create` 返回手机 App 扫描的 URL；客户端 UI 用 `qrcode` 渲染成二维码图片，并约每两秒轮询。Host 通过 `src/session.ts` 把 `{cookies, userId, nickname, redId, savedAt}` 默认保存到 `$DSH_HOME/data/xiaohongshu/session.json`，采用临时文件、0600 权限和原子重命名写入，目录权限为 0700。

登录与读取面注册九个模型工具（`xhs_login_status`、`xhs_login_qr_create`、`xhs_login_qr_poll`、`xhs_search_notes`、`xhs_get_note`、`xhs_get_comments`、`xhs_get_user`、`xhs_list_user_notes`、`xhs_self_info`）；后来的[写操作记录](2026-12-18-xiaohongshu-write-tools.zh.md)新增十三个写操作/管理工具并解除只读限制，[旋转人机验证辅助记录](2026-12-18-xiaohongshu-captcha-assist.zh.md)新增用于 HTTP 461/471 挑战的 `xhs_captcha_solve`。全部 23 个工具以 `group: 'xiaohongshu'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:xiaohongshu'] }` 注册。随包技能载体 `src/skill.ts` 提供 `skills/xiaohongshu/SKILL.md`，其 frontmatter 的 `sections` 把 `references/tools.md` 绑定到 `xiaohongshu` 工具组，读取该参考后工具解锁。浏览器端在 `plugins.bundle.config` 槽位注册区块，显示登录状态、启用开关、会话路径、「扫码登录」按钮（含二维码渲染与状态轮询）以及「退出登录」按钮。Host 在 `/api/xiaohongshu/*` 下提供状态、配置（`enabled`、`requestDelayMs`、`requestTimeoutMs`）、二维码创建/轮询与退出登录路由。配置总开关默认开启，关闭时所有工具与扫码路由都拒绝请求。私信仍未实现。

插件读取接口返回的笔记/用户标识与 `xsec_token`，不自行猜测；`normalizeSearchResult`/`normalizeComments`/`normalizeUserInfo`/`normalizeUserNotes`/`normalizeNoteDetail`/`normalizeSelfInfo` 生成紧凑的模型可读行。`src/protocol.ts` 不使用已过时的 `v1/user/selfinfo` 端点：验证时它返回 HTTP 200 但 code 为 `-104`。

## 曾考虑的替代

**驱动真实浏览器或从无头 Chrome 提取 Cookie。** 否决：连接器的目标是不依赖浏览器运行，浏览器依赖（Camoufox/Playwright/ego）会带来庞大运行时、Cookie 提取脆弱性以及更重的反自动化对抗面。带签名的 HTTP 客户端已在本机用全新扫码登录与访客会话验证。

**把 Python 小红书 CLI 包装成子进程。** 否决：参考 CLI 确认了端点契约与响应结构，但为了少量端点引入 Python 运行时与进程边界不划算。用 TypeScript 和 `xhshow-ts` 重写客户端让包保持自包含。

**增加发布/点赞/评论工具或浏览器回退写操作。** 原始只读变更否决：当时用户要求只读工具，写操作涉及账号安全与用户授权风险，需要单独审批与设计。该限制后来由 [小红书写操作、图文发布与自己的笔记管理](2026-12-18-xiaohongshu-write-tools.zh.md) 以带签名的网页接口写工具取代，浏览器回退仍被否决。

**在同一次改动中注册 Connectors 目录行与 profile 版本默认挂载。** 延后：这些是发布/版本负责人拥有的集成面。包通过现有 `plugins.bundle.config` 槽位注册连接器页区块，安装 bundle 后即可使用，不依赖目录行。

**用 `v1/user/selfinfo` 端点做登录校验。** 实测后否决：即使 Cookie 容器有效，它也返回 `code: -104`；`v2/user/me` 则返回用户 id 与 `guest: true/false`。连接器使用 `v2/user/me` 并把 `guest` 视为未登录。

## 后果

harness 获得一个不依赖浏览器的小红书读取器，带持久且仅当前用户可读的会话文件与明确的风险处理；只读限制后来已由写操作记录解除。代价是硬依赖非官方接口与 `@ikenxuan/xhshow-ts` 签名库；小红书修改端点或签名格式后，连接器需更新才能恢复。会话文件以 0600 权限明文保存有效 Cookie，其安全性取决于本机账号；退出登录会清除它。`get_note` 与 `get_comments` 依赖搜索/用户笔记行返回的 `xsec_token`；人机验证响应以带 `verifytype`/`verifyuuid` 的错误提示模型调用 `xhs_captcha_solve`，由该工具注册 redcaptcha 挑战、下载两张图片供模型查看并提交解出的旋转角度，随后重试原请求（见[旋转人机验证辅助说明](2026-12-18-xiaohongshu-captcha-assist.zh.md)）。每个 `sessionPath` 只保存一个会话，不支持多账号。

验证覆盖协议单测（mock fetch：签名头、Cookie 头、信封/人机验证错误、带重试的录得扫码登录响应结构）、会话存储权限与校验、工具隐藏披露注册、插件路由、停用/过期拒绝、客户端路由调用，以及技能载体 sections。本机真实冒烟通过连接器客户端创建二维码并断言返回的手机登录 URL；完成登录仍需用户用小红书 App 扫码。
