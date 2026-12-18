# @sparkelf/dsh-douyin

[English](README.md) | 中文

DeepSeek Harness 的抖音连接器。Host 插件不依赖浏览器，直接调用抖音网页接口：使用 `abogus` 生成 `a_bogus` 与浏览器网页参数的签名，维护 Cookie 容器，并把登录会话保存在 `$DSH_HOME/data/douyin/session.json`（权限 0600）。运营者从浏览器中登录 douyin.com 后导出 Cookie，在连接器页面导入即可；随包技能 `douyin` 的参考被读取后，模型工具才会解锁。**抖音网页接口是非官方接口：端点、签名与风控可能随时变化；高频自动化访问可能触发验证或账号限制。**

### 安装

```sh
dsh plugin --profile web add @sparkelf/dsh-douyin@0.1.0
```

包的 `dsh.bundle` 挂载 Host 插件，`dsh.client` 加载连接器页面区块。安装 bundle 后会注册 `/api/douyin/*` 路由、`douyin` 技能提供器以及 4 个隐藏模型工具。停用或移除 bundle 时会一并撤销工具、路由与技能提供器。

### 配置

| 字段 | 含义 |
|---|---|
| `enabled` | 总开关；为 false 时模型工具、状态校验和 Cookie 导入都拒绝请求，但保留已保存的会话。默认开启。 |
| `sessionPath` | 会话文件路径；留空使用 `$DSH_HOME/data/douyin/session.json`。在插件启动时读取。 |
| `requestDelayMs` | 抖音接口请求之间的最小间隔（毫秒），默认 1500。 |
| `requestTimeoutMs` | 单次请求超时（毫秒），默认 20000。 |
| `searchCommand` | 可选的浏览器辅助搜索回退命令；留空表示关闭回退。命令从 stdin 读取 JSON 搜索请求，并向 stdout 输出 `/aweme/v1/web/search/item/` 的原始 JSON 响应。见「浏览器辅助搜索回退」。 |

### Cookie 登录

1. 在浏览器中登录抖音网页版（`https://www.douyin.com`）。
2. 导出 `douyin.com` 的 Cookie：JSON 数组（`[{ "name": "...", "value": "..." }]`）或 `name=value; ...` 请求头文本。容器至少需要 `ttwid`；已登录账号还需要 `sessionid`（`UIFID`、`s_v_web_id` 会作为请求参数/请求头使用）。
3. 打开「连接器 → 抖音」设置区块，把 Cookie 文本粘贴进「导入 Cookie」输入框并点击「导入 Cookie」。Host 解析 Cookie、以 0600 权限写入会话，并通过 `/aweme/v1/web/user/profile/self/` 实时校验身份；校验成功时把昵称和用户 ID 写回会话。
4. 「清除会话」会删除已保存的会话。也可以把会话 JSON（`{ cookies, userId, nickname, savedAt }`）手动写入会话路径。

Cookie 不会通过模型工具参数传递；模型工具 `dy_login_status` 只报告状态和登录提示。

### 工具与技能

4 个工具统一以 `group: 'douyin'` 和 `disclosure: { default: 'hidden', unlockBy: ['skill:douyin'] }` 注册；读取随包技能的 `references/tools.md` 后才会出现（技能 frontmatter 的 `sections` 把该参考绑定到 `douyin` 工具组）：

- `dy_login_status`：读取连接器与登录状态；对已保存会话实时调用当前账号资料接口校验，失败原因放在 `message`。停用时也可调用。
- `dy_search_videos`：按关键词搜索公开视频，支持 `count`、`offset`、`sort`（`general` / `most_liked` / `latest`）和 `publish_time`（`all` / `day` / `week` / `half_year`）。每行包含 `id`、`desc`、`createTime`、`durationMs`、`author { uid, secUid, nickname, avatar }`、`stats { diggCount, commentCount, collectCount, shareCount, playCount }`、`cover`、`videoUrl`、`shareUrl`，以及 `cursor`、`hasMore`、`source`（`protocol` 或 `browser-fallback`）。收到 `verify_check` 信封时会抛出明确错误，而不是返回空列表；配置了 `searchCommand` 时会改用浏览器辅助回退重试。
- `dy_get_video`：通过 `/aweme/v1/web/aweme/detail/` 读取一条视频详情。该接口目前返回 HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found`；工具会明确报告错误，搜索结果行里已经带有同样的详情字段。
- `dy_get_comments`：读取一条视频的一页评论（作者、正文、点赞数、回复数、时间、IP 属地、`cursor`、`hasMore`、`total`）。

技能载体位于 `src/skill.ts`；技能位于 `skills/douyin/SKILL.md`，参考位于 `skills/douyin/references/tools.md`。

### 会话存储与签名

Host 插件把 `{ cookies, userId, nickname, savedAt }` 以 JSON 保存在会话路径。写入先写临时文件、`chmod 0600`、再原子重命名；父目录以 0700 创建。每个响应的 `Set-Cookie` 都会合并进 Cookie 容器。请求使用 `abogus` 的 `signParams` 为完整的浏览器网页参数集与匹配的 User-Agent 指纹生成 `a_bogus`，再附带 `cookie`、`uifid`、`referer`、`accept-language`、`user-agent` 请求头调用 `search/item`、`aweme/detail`、`comment/list` 或 `user/profile/self`。`msToken` 取自会话/客户端，首次使用时通过 `abogus` 的 `getMsToken` 生成。所有请求都经过 `requestDelayMs` 限速。

### 浏览器辅助搜索回退

搜索接口目前会以 `verify_check` 拒绝 `abogus` v2.1.1 生成的签名（见「已知限制」）。作为可选回退，可以把 `searchCommand` 配置为随包提供的辅助脚本：

```yaml
searchCommand: node /path/to/@sparkelf/dsh-douyin/scripts/ego-search.mjs
```

该脚本驱动 [ego-browser](https://github.com/citro-labs/ego) 中已登录的抖音页面：找到一个已打开的 `douyin.com` 标签页，在该页面内发起搜索请求（由页面自身的安全 SDK 为 `a_bogus` 签名），并把原始搜索响应输出到 stdout。前提是已安装 ego-browser 且某个任务空间里有已登录的 www.douyin.com 标签页。在 WSL 中，如果 Windows 侧 ego-lite 可执行文件的 `/mnt/<drive>/...` 路径存在，脚本会直接启动该可执行文件（不经过 `powershell.exe`），否则回退到 `powershell.exe`；可用 `EGO_BROWSER_BIN` 环境变量覆盖可执行文件路径（`C:\...` 与 `/mnt/c/...` 两种写法都支持）。当协议搜索因 `verify_check` 失败（或未导入 Cookie 会话但配置了 `searchCommand`）时，`dy_search_videos` 会把 `{ keyword, count, offset, sort, publishTime }` 作为 JSON 写入命令的 stdin，并把归一化后的结果以 `source: "browser-fallback"` 返回。配置了 `searchCommand` 时，一次 `verify_check` 之后的 10 分钟内，后续搜索会跳过直连协议尝试并直接走浏览器辅助回退；会话变更（导入或退出登录）、`searchCommand` 变更、TTL 到期或直连搜索成功都会清除该标记。评论与用户资料读取仍走直连签名 HTTP 路径，不受影响。

### 已知限制

- **网页搜索的直连协议路径会被抖音的 `verify_check` 响应拦截。** 2026-12-18 用已登录的 Cookie 容器实测：浏览器自身发往 `/aweme/v1/web/search/item/` 的签名请求在 `data[].aweme_info` 中返回 16 条结果，从 Node 立即重放这条完全相同的请求 URL 与请求头同样能拿到结果；但用 `abogus` v2.1.1 以相同参数、Cookie 和请求头重新签名的请求返回 HTTP 200 `{"aweme_list":null,"data":[],"search_nil_info":{"search_nil_type":"verify_check"}}`。搜索页加载了更新的安全 SDK（`bdms 1.0.1.19-fix.01` + `webmssdk.es5.js 1.0.0.53`，初始化参数为 `aid=6383, pageId=11881, ddrt=8.5, ic=8.5`），它会 hook `fetch`/`XMLHttpRequest` 并注入自己的 `a_bogus`；从已登录页面内发起的 fetch 可以成功。把同一套 SDK 放进 jsdom 并配上匹配的 Chrome User-Agent、屏幕与视口后依然得到 `verify_check`，说明该签名依赖浏览器运行时环境值（canvas/DOM 探测与计时等），无法在浏览器外复现。给 `abogus` 传入 `pageId: 11881` 或其他环境覆盖同样无效。同一个 `abogus` 签名器对 `/aweme/v1/web/comment/list/` 与 `/aweme/v1/web/user/profile/self/` 有效。未配置 `searchCommand` 时，`dy_search_videos` 会以 `DouyinVerifyError` 报告 `verify_check` 错误，不会伪造空结果；配置了 `searchCommand` 时则使用浏览器辅助回退。
- **视频详情被 Argus 签名校验拦截。** `/aweme/v1/web/aweme/detail/` 在普通签名请求下返回 HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found`，附加 `x-secsdk-web-signature` 时返回 HTTP 200 但响应体为空。搜索结果行已包含 desc、作者、统计数据、封面和视频链接。
- 抖音网页接口是非官方接口；端点与签名要求可能随时变化，高频使用可能触发验证或限制。
- 只实现了公开视频搜索、详情与评论读取；不包含发布、点赞、评论、关注和私信。
- 连接器不包装 `douyin-open-cli`（抖音开放平台登录、本人作品、收藏）；那需要单独的授权面，未包含在内。

### 验证

单测覆盖响应归一化、签名请求参数与请求头、限速、错误映射、会话存储/权限与 Cookie 输入解析、工具隐藏披露注册、Host 路由、停用/需要会话时的拒绝、`searchCommand` 回退（verify_check 后重试、无会话回退、命令失败）、verify_check 跳过窗口（TTL 到期、直连成功复位、会话与配置变更复位）、WSL 下 ego-browser 的启动路径、客户端路由调用以及技能载体 sections。本机用导出的已登录 Cookie 容器做了真实冒烟：当前账号资料校验返回账号信息（`uid`、`nickname`、`uniqueId`），评论列表返回真实评论，搜索与详情以明确错误失败。把随包的 `ego-search.mjs` 配置为 `searchCommand` 后，Host 回退命令返回了含 10 条 `aweme_info` 的真实搜索响应，并归一化为视频行（首条结果 `7709448346464816422`，作者 郝好做宠物，2024 赞）。完成新的登录仍需运营者从浏览器导出 Cookie，浏览器回退需要 ego-browser 中已登录的抖音页面。
