# @sparkelf/dsh-dataops-managed

[English](README.md) | 中文

这是DataOps托管工作区使用的DeepSeek Harness集成插件。它接收当前DataOps会话JWT，并通过credential-backed HTTP MCP提供DataOps工具；DSH Settings显示只读的DataOps身份与权限说明。

本包不发起OAuth，也不提供连接、重新授权或断开按钮。DataOps父页面把现有JWT交给固定Host route；插件把它存入DSH credential，MCP transport在每次请求前读取当前值。DataOps API根据该JWT对应的当前角色和资源授权决定可执行范围。

本包只应安装到DataOps托管profile。独立DSH需要用户授权时使用@sparkelf/dsh-dataops-integration，两者不应同时安装。

### 万相品牌

DataOps设置中的“应用万相品牌”默认开启，并在本机浏览器中持久化。开启时，侧栏、折叠导航、新会话欢迎页、浏览器标题和favicon使用万相数据平台品牌；关闭后立即恢复DSH官方品牌。欢迎页四单元Logo在支持hover且未启用减少动态效果时播放轻微的等距展开动画。

工作区名称跟随`platform/workspace_brand_name`，Logo跟随`platform/brand_logo`；门户自己的`platform/brand_name`只用于门户页面，不决定工作区名称。Host通过`/integrations/dataops/branding`读取并做短缓存；工作区启动时读取，之后定时与重新可见时刷新，门户保存新品牌后无需刷新页面。工作区名缺失或读取失败时回退内置默认「万相AI中台」，不回退门户名；自定义Logo为图片时替代内联魔方，否则继续使用跟随主题的内联魔方。

### 模型体验

本包增加命名空间化DataOps MCP tool schema，但不把JWT写入system prompt、tool参数、结果或session log。认证本身不增加token或改变KV cache。

### 工具按权限披露

工作区的DataOps角色决定模型能看到哪些技能/审核工具：插件在JWT变更、首次连接和审核上下文刷新时读取`/api/ai/review/context`，按`skill:*`能力与审核角色注册或注销工具；没有能力的工具不会出现在模型工具列表中。工具执行时不再重复读取角色，DataOps后端仍对每次API调用做最终授权、参数校验、审批与审计。`dataops_api_docs`只向「超级管理员与管理员」披露，用于只读检索`/api/openapi.json`。后端 MCP 工作流工具`workflow_query`／`workflow_definition`／`workflow_deployment`／`workflow_run_control`同样只向「超级管理员」披露：它们在模型侧的名称是`mcp__<serverName>__<name>`，插件把该名称映射回声明表后参与会话级披露，群聊房间会按发言人身份隐藏非超管不可见的工具。同一份 scope 还会通过`ctx.skills.useViewer`约束技能目录；技能中心的连接器 Tab 读取`/api/dsh-skill-center/connectors`，未授权能力不会出现在目录中。

### 浏览器版本提示

shell overlay 横幅在浏览器低于其引擎阈值时提示升级。`src/client/browser-version.ts` 中的阈值表（由 `BrowserVersionPrompt.tsx` 渲染）是 DataOps 前端权威表（SparkElf/dataops 仓 `frontend/src/modules/account/browserVersion.ts`）的复制件；两仓无共享包，改阈值必须同批落两仓。阈值对标 Chrome 150 stable（2026-06-30）的同期引擎：Chromium ≥150（Chrome/Chromium/Edge/ego lite；ego lite 实读 UA 为纯 Chrome token）、Gecko ≥152（Firefox 152.0 于 2026-06-16 发布；GeckoView 独立周版本 162 ≥ 152，安卓薄壳不弹）、Safari ≥26（Apple 自 2025-09 起按年命名）。识别不出引擎时不渲染。

| 引擎状态 | 横幅 | 动作 |
| --- | --- | --- |
| Chromium 低于 150 | 当前版本 + 阈值 | 离线桥接安装包下载 |
| Firefox/GeckoView 低于 152 | 当前版本 + 阈值 | 自身更新通道升级指引，不给 Chromium 安装包 |
| Safari 低于 26 | 当前版本 + 阈值 | 系统更新指引，不给 Chromium 安装包 |
| 达到阈值或未知引擎 | 无 | — |

横幅只是建议，可「稍后」关闭，不硬拦工作区；其动作仍走工作区桥接安装包路由。DataOps 登录页与浏览器桥接页呈现同一张表，并提供三选一下载弹窗：ego lite（官方在线安装器，Chromium 系默认）、Firefox（官方下载页，Gecko/WebKit 系默认，也是装不了 ego lite 机器的兼容兜底）、内网离线 Chrome 包（Chrome 159，同源直下，始终可见）。跑不动现行引擎的老机走 `docs/design/mobile-p0-webview.md` §3.3 的 chrome60 降级 bundle（特性探测而非 UA 嗅探）。

### 已知限制

- JWT尚未同步或DataOps拒绝当前权限时，MCP client直接呈现对应连接或工具错误。
