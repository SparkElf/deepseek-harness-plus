# bot 范围 Playwright 系统验收

[English](README.md) | 中文

本 runner 通过真实 Plus Web UI 验证 bot 范围编辑器及其「保存 → bot 实体 → 新会话生效」链路。它驱动已部署 Plus release 的隔离 dev 实例（release 自身的 CLI，跑在全新 `DSH_HOME` 上，其 profile 符号链接已部署的包，知识根为私有 fixture 树）；生产端口 3080 绝不被复用、重启或停止。每个业务步骤与断言都经页面完成——无 `page.route`、mock、直连 API/SQL 或后端 SDK。

## 前置

已部署 release 须已携带被测 bot-agent 构建（定向客户端部署）。runner 从 `DSH_BOT_SCOPE_RELEASE`（默认 `/root/.dsh/releases/plus/plus-128`）读 release 路径，从 `DSH_BOT_SCOPE_PROD_HOME`（默认 `/root/.dsh`）复制凭据与模型配置。stale-host 变体从 `DSH_BOT_SCOPE_STALE_LIB`（默认 `bot-btn-bg-20261204-235838` 部署备份）读部署前的 host bundle，复现统一重启前显示「加载失败」的 host/client 错配。

```bash
pnpm run test:bot-scope-web
```

global setup 采纳已记录的运行中实例，或在 `http://127.0.0.1:3085`（`DSH_BOT_SCOPE_PORT`）拉起新实例，seed fixture 知识树并创建隔离工作区目录。stale-host 用例在 `http://127.0.0.1:3086`（`DSH_BOT_SCOPE_STALE_PORT`）拉起自己的实例并在 fixture teardown 停止。runtime 仅拥有其记录的进程组；teardown 停止自己拉起的实例，保留采纳的实例。证据截图、trace、视频与 HTML 报告留在 `.cache/bot-scope-web`。

## 用例

- **范围卡加载**：工具/技能全集渲染为可搜索勾选名单，知识库范围渲染个人版文件树（属主子级顶格、内部图谱文件夹隐藏）。
- **知识树交互**：勾选文件夹覆盖子孙（被覆盖行显示勾选且禁用），chips 移除与清空，搜索保留命中及其祖先链。
- **持久化**：保存的白名单/黑名单/知识范围在重开与整页刷新后保留，随后干净删除。
- **技能生效**：被拒技能从新会话斜杠目录消失，允许技能仍在。
- **工具 + 知识生效**：新会话执行范围内知识写入、经知识守卫拒绝范围外写入、从模型面遮蔽非白名单工具，并经允许的删除工具清理。
- **stale-host 错误恢复**：部署前 host bundle 下，收窄策略块显示加载失败与重试控件。

每个用例经共享 Plus Web 诊断记录带堆栈的页面错误、console 错误、失败请求与 HTTP 失败；失败保留截图/视频/trace 证据。
## 运行范围（CI-only）

本套件为 Playwright 载体，**仅远端 CI 门禁运行**；本地浏览器/UI 验收一律 ego-browser（ego-lite），禁本地跑本套件（AGENTS 最小测试范围+ego 强制）。
