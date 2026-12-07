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

### 已知限制

- JWT尚未同步或DataOps拒绝当前权限时，MCP client直接呈现对应连接或工具错误。
