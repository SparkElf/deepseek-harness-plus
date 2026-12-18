# Agent Note: 抖音连接器：Cookie 会话登录与网页工具

Status: implemented

[English](2026-12-18-douyin-connector.md) | 中文

## 问题

用户希望 DeepSeek Harness 会话能直接按关键词搜索抖音公开视频、读取视频评论、检查连接器登录状态，不必离开 harness。抖音网页接口不是官方公开 API：请求需要基于浏览器网页参数集（`aid=6383`、`device_platform=webapp`、`channel=channel_pc_web`、浏览器指纹字段、`webid`、`uifid`、`msToken`、`verifyFp`/`fp`）计算的 `a_bogus` 签名、匹配的浏览器请求头（`cookie`、`uifid`、`referer`、`user-agent`），以及至少包含 `ttwid` 的 Cookie 容器（已登录账号还需 `sessionid`）。抖音没有适用于纯 HTTP 客户端的网页扫码登录流程，因此登录会话由运营者从浏览器导出 Cookie 后导入。工具需要保持隐藏，直到用户提出抖音相关需求。

## 决定

`@sparkelf/dsh-douyin`（downstream/packages/plugins/douyin）拥有完整连接器能力。Host 插件的 `src/protocol.ts` 定义 `DouyinClient`：使用 `abogus` 的 `signParams`（传入与请求头一致的浏览器 User-Agent）生成签名，显式发送浏览器请求头与 `Cookie` 头，把 `Set-Cookie` 合并进 Cookie 容器，按 `requestDelayMs` 限速，并处理响应信封。端点覆盖 `/aweme/v1/web/search/item/`（关键词视频搜索，解析 `data[].aweme_info` 与 `data[].aweme_list`，并兼容顶层 `aweme_list`）、`/aweme/v1/web/aweme/detail/`、`/aweme/v1/web/comment/list/` 与 `/aweme/v1/web/user/profile/self/`（实时登录校验）。`search_nil_info.search_nil_type === 'verify_check'` 信封会抛出带明确消息的 `DouyinVerifyError`，不会返回空列表；HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found` 或空 HTTP 200 响应体抛出 `DouyinVerifyError`/`DouyinApiError`；HTTP 429 映射为限流错误；信封 `status_code` 为 8 或消息含登录时映射为登录过期错误。

Host 通过 `src/session.ts` 把 `{ cookies, userId, nickname, savedAt }` 默认保存到 `$DSH_HOME/data/douyin/session.json`，采用临时文件、0600 权限和原子重命名写入，目录权限为 0700。`parseCookieInput` 接受浏览器扩展导出的 JSON 数组、普通 name/value JSON 对象或 `name=value; ...` 请求头文本；会话必须带 `ttwid` 或登录 Cookie（`sessionid`/`sid_tt`）。浏览器端在 `plugins.bundle.config` 槽位注册区块，显示登录状态、启用开关、会话路径、「导入 Cookie」文本框和「清除会话」按钮。Host 在 `/api/douyin/*` 下提供状态、配置（`enabled`、`requestDelayMs`、`requestTimeoutMs`）、Cookie 导入与退出登录路由。导入时先写入会话，再调用当前账号资料接口，校验成功时把昵称和用户 ID 写回会话。

四个模型工具（`dy_login_status`、`dy_search_videos`、`dy_get_video`、`dy_get_comments`）以 `group: 'douyin'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:douyin'] }` 注册。随包技能载体 `src/skill.ts` 提供 `skills/douyin/SKILL.md`，其 frontmatter 的 `sections` 把 `references/tools.md` 绑定到 `douyin` 工具组，读取该参考后工具解锁。配置总开关默认开启，关闭时所有请求（含状态校验与 Cookie 导入）都拒绝。归一化函数（`normalizeAweme`、`parseSearchResponse`、`parseCommentsResponse`、`parseSelfResponse`）生成紧凑的模型可读行，包含作者、互动统计、封面、视频链接、分享链接、时长与评论字段。

由于搜索接口以 `verify_check` 拒绝 `abogus` 签名，配置新增可选的 `searchCommand`（默认空）。`dy_search_videos` 先尝试协议搜索；当它以 `DouyinVerifyError` 失败（或未导入 Cookie 会话但配置了 `searchCommand`）时，Host 通过 `src/browser-search.ts` 执行配置的命令：把 `{ keyword, count, offset, sort, publishTime }` 以 JSON 写入 stdin，并解析 stdout 上的原始搜索响应信封。结果带 `source: "protocol" | "browser-fallback"`。配置了 `searchCommand` 时，一次 `verify_check` 之后会用内存标记（`SEARCH_VERIFY_CHECK_TTL_MS`，10 分钟）让后续搜索直接走浏览器回退、不再重试直连接口；会话导入/退出登录、`searchCommand` 变更、TTL 到期或直连搜索成功都会清除该标记。包内随附 `scripts/ego-search.mjs`：它在 ego-browser 中找到一个已打开的 `douyin.com` 标签页，在该页面内发起 fetch（由页面自身的安全 SDK 为 `a_bogus` 签名），再把信封输出到 stdout；它被定位为可选回退，不影响评论与用户资料的直连读取。在 WSL 中，脚本在 Windows ego-browser 可执行文件的 `/mnt/<drive>/...` 路径存在时直接启动它（该路径不存在时仍回退到 `powershell.exe`）；`EGO_BROWSER_BIN` 同时支持 `C:\...` 与 `/mnt/c/...` 两种写法。

## 曾考虑的替代

**通过 ego-browser 或无头浏览器辅助搜索作为主路径。** 否决作为主路径：已发布的连接器不能依赖运营者机器上已登录的浏览器，浏览器回退还会带来庞大运行时与更重的反自动化对抗面。协议路径仍是主路径；在下方深挖确认搜索签名无法在页面运行时之外复现后，新增了可选的 `searchCommand` 回退与随包的 `scripts/ego-search.mjs` ego-browser 辅助脚本。

**复用 `douyin-open-cli` 的开放平台登录。** 本包否决。`douyin-open-cli` 通过抖音开放平台授权，用于查询本人作品、收藏与文本解析；它与用于公开搜索和评论的网页 Cookie 容器是两套凭据模型。包装它会引入子进程边界并混淆两种登录概念；如有需要可另做独立插件。

**改用抖音搜索 HTML 页面而不是 JSON 端点。** 实测后否决：`/search/<keyword>?type=video` 返回约 387 KB 的应用外壳 HTML，其 `__pace_f` flight 载荷不含搜索 result 行。浏览器中的结果来自带签名的 `/aweme/v1/web/search/item/` XHR（`data` 中有 16 条 `aweme_info`）。

**把 `verify_check` 当作空结果。** 否决：空结果会诱导模型声称没有视频。`verify_check` / Argus / 空响应体必须抛出明确错误，让模型如实报告验证拦截。

## 后果

harness 获得一个带持久且仅当前用户可读会话文件的 Cookie 容器抖音连接器，工具隐藏且风控处理明确，不引入浏览器依赖。代价是硬依赖非官方网页接口与 `abogus` v2.1.1 签名库；抖音修改端点或签名格式后，连接器需更新才能恢复。

2026-12-18 用从真实浏览器会话导出的已登录 Cookie 容器实测：

- `selfInfo()` 可用：带签名的 `/aweme/v1/web/user/profile/self/` 请求返回 `loggedIn: true` 以及 `uid`、`nickname`、`uniqueId`。
- `getComments('7693908395836919049')` 可用：带签名的 `/aweme/v1/web/comment/list/` 请求返回 20 条评论以及 `total`、`has_more`。
- `searchVideos('宠物')` 目前以 `DouyinVerifyError`（`search_nil_type: verify_check`）失败。浏览器自身发往 `/aweme/v1/web/search/item/` 的请求在 `data[].aweme_info` 中返回 16 条结果，从 Node 重放这条捕获到的完整 URL 与请求头同样返回 1.46 MB、16 条结果的响应；用 `abogus` `signParams` 以相同参数、Cookie、请求头和 User-Agent 新签名的请求得到 HTTP 200、`aweme_list: null`、`data: []` 和 `search_nil_info.search_nil_type: "verify_check"`。同一签名器对 `comment/list` 与 `user/profile/self` 有效，说明搜索接口目前执行的校验是 `abogus` v2.1.1 无法满足的；捕获到的 `a_bogus` 约 184 字符，而 `abogus` 输出约 188–192 字符。
- `getVideo('7693908395836919049')` 目前失败：`/aweme/v1/web/aweme/detail/` 在普通签名请求下返回 HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found`，追加 `x-secsdk-web-signature` 时返回 HTTP 200 但响应体为空。搜索结果行已包含相同详情字段。

对搜索签名的进一步排查（2026-12-18）：搜索页通过 `_SdkGlueInit({ self: { aid: 6383, pageId: 11881 }, bdms: { aid: 6383, pageId: 11881, paths: ['^/aweme/v1/', ...], boe: false, ddrt: 8.5, ic: 8.5 } })` 加载 `bdms 1.0.1.19-fix.01` 与 `webmssdk.es5.js 1.0.0.53`。`bdms.init` 会 hook `XMLHttpRequest`/`fetch` 并注入 `a_bogus`；在已登录页面内用最小 web 参数发起 fetch 可以成功并返回 16 条 `data[].aweme_info`。把同一套 SDK（webmssdk + bdms）放进 jsdom，并配置匹配的 Chrome User-Agent、屏幕与视口，生成的 `a_bogus` 即使立即从 Node 带上完整浏览器请求头重放也仍是 `verify_check`，说明被接受的签名依赖页面运行时环境值（canvas/DOM 探测、计时与 SDK glue 状态），而不仅是查询串；给 `abogus` 传 `pageId: 11881` 或其他环境覆盖同样无效。随包回退已端到端验证：`scripts/ego-search.mjs` 返回含 10 条 `aweme_info` 的搜索响应，Host 侧归一化为视频行（首条 `7709448346464816422`，作者 郝好做宠物，2024 赞，`hasMore: true`，`cursor: 10`）。

单测覆盖响应归一化、签名请求参数与请求头、限速、错误映射、会话存储权限/校验、Cookie 输入解析、工具隐藏披露注册、Host 路由、停用/需要会话时的拒绝、`searchCommand` 回退（verify_check 后重试、无会话回退、辅助脚本失败）、verify_check 跳过窗口（TTL 到期、直连成功复位、会话与配置变更复位）、WSL 下 ego-browser 的启动路径、客户端路由调用以及技能载体 sections。在本机 WSL 上配合已安装的 ego-browser 实测，更新后的辅助脚本直接对已登录的 `douyin` 任务空间运行，每次搜索耗时 1.4–1.9 秒并返回合法响应（10 条结果、约 0.9 MB），替代了约 2.4 秒的 `powershell.exe` 路径。插件不自行挂载到任何 profile 版本或 Connectors 目录行；该集成面由发布负责人处理。
