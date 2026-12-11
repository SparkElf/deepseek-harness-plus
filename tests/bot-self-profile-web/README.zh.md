# Bot 自画像 Playwright 系统验收

[English](README.md) | 中文

本 runner 通过真实 Plus Web UI 验证超级助手的自画像：详情卡片的编辑/保存/持久化链路、会话工具的读写链路，以及画像注入新会话后对真实模型回复的影响。它驱动部署 Plus release 的隔离 dev 实例，其 profile 在部署包之上物化仓库构建的 bot-agent lib（`packages/plus/bot-agent/lib`）；生产端口 3080 绝不被复用、重启或停止。每个业务步骤与断言都经页面完成——无 `page.route`、mock、直接 API/SQL 或后端 SDK。

## 前置条件

先构建包（在 `packages/plus/bot-agent` 内 `npx tsc -b packages/plus/bot-agent && npx tsdown`）；global setup 对 `lib/index.js` 取指纹，构建变化即重新拉起实例。runner 从 `DSH_BOT_SCOPE_RELEASE` 读取 release 路径（默认 `/root/.dsh/releases/plus/plus-128`），从 `DSH_BOT_SCOPE_PROD_HOME`（默认 `/root/.dsh`）复制凭证与模型配置，因此会话用例运行真实模型回合。

```bash
pnpm run test:bot-self-profile-web
```

Global setup 仅在构建 lib 未变时收养已记录的运行实例，否则在 `http://127.0.0.1:3087`（`DSH_BOT_SELF_PROFILE_PORT`）拉起新实例。取证截图、trace、视频与 HTML 报告保留在 `.cache/bot-self-profile-web` 下。

## 用例

- **卡片编辑与持久化**：内置详情展示自画像卡片；经编辑开关修改称呼与详略并通过表单保存，数值在整页刷新后保留；用例结束后清空画像。
- **会话读写与注入**：超级助手会话经 `bot_self_profile_update`（结构化字段加理由）写入画像，经 `bot_self_profile_get` 读回，详情卡片显示工具写入值，且新会话在用户未重复设定的情况下依据注入画像回答称呼问题；用例结束后清空画像。

每个用例经共享 Plus Web diagnostics 记录带堆栈的 page error、console error、失败请求与 HTTP 失败；失败保留截图/视频/trace 证据。

## 运行范围（CI-only）

本套件为 Playwright 载体，**仅远端 CI 门禁运行**；本地浏览器/UI 验收一律 ego-browser（ego-lite），禁本地跑本套件（AGENTS 最小测试范围+ego 强制）。
