# Agent Note: MCP tool exclusion by configured glob, with the Cua Driver's browser tools banned by default

Status: implemented

[English](2026-12-05-mcp-tool-exclusion.md) | 中文

## 问题

已安装的 Cua Driver MCP 服务器在同一份工具列表里同时声明桌面 GUI 工具和 `browser_*` 网页工具。部署的自动化约定把网页交给专用浏览器载体，Cua Driver 只用于非浏览器 GUI，但提示词和技能里的约定不是强制：两个工具家族同处一份工具列表时，模型仍然可以调用 `browser_*` 工具。更一般地，`dsh-mcp-client` 此前没有办法扣下已连接服务器的特定工具——运维方要么接受全部声明的目录，要么干脆不挂载该服务器。

## 决策

`dsh-mcp-client` 在两种传输 schema 上接受 `excludeTools: string[]`（默认 `[]`）：picomatch 语法的 glob 模式，匹配服务器的**原始**工具名。连接监督器在加载时一次性编译模式，无效模式会在任何副作用注册之前拒绝该实例；匹配使用 `dot: true`，因为工具名不是文件路径，开头的点是普通名称字符。

唯一的强制点是 `syncTools` 的抓取阶段——每一代生成都在此构建：原始名称匹配的工具在其定义、加载器 offer 和恢复 send 构建之前就被跳过。因此这一处跳过同时覆盖 eager 注册、按需目录与 `load_tools` 校验（被排除的名称不在 offer 中，加载会被拒绝），以及会话过期恢复的 send 映射。之后的每次同步——重连、工具列表通知、凭据替换——都经过同一点重建，加载器已有的 publish 逻辑会撤回新一代不再提供的已加载工具。

`experimental-computer-use-cua-driver-mcp` 把自己的 `excludeTools` 配置透传给 MCP 客户端，默认 `['browser_*']`：驱动的网页工具不会到达模型，非浏览器 GUI 工具保持可用。profile 在条目的 `config` 中覆写模式；`excludeTools: []` 提供驱动列出的全部工具。

## 考虑过的替代方案

**只在提示词或目录里隐藏工具。** 过滤按需目录或添加引导文本不会触及 eager 注册和直接调用方；在构建生成的操作之外强制的决策可以被绕过。排除落在定义、offer 和 send 被构建的地方。

**用 `tools.restrict()` 或执行守卫拒绝名称。** 限制掩码是作用域局部的，不过滤 agent 加载进自身作用域的工具（按需加载的既有文档限制），守卫则逐次执行判断，工具在其他地方仍然可见可调。配置级排除把工具从实例的所有表面移除。

**匹配公开名 `mcp__<serverName>__<rawName>`。** 模式按服务器自己文档化的词汇书写（`browser_*`）；公开形式附加本地命名空间和有损规范化哈希，模式会依赖配置和命名内部细节。原始名也是唯一上线发送的名称。

**手写 glob 匹配器。** picomatch 已是本仓库的受维护依赖（`boot/hmr` 的忽略模式）；复用它删掉自有的匹配代码及其测试。

## 后果

被排除的工具不贡献 schema token，也不贡献目录行；已连接的 `toolCount` 反映过滤后的生成。一次性 probe 仍列出服务器声明的全部工具，因为它回答配置界面的「测试此服务器」而不注册任何东西——运维方可以看到一个模式会排除什么。MCP 管理器的条目 schema 不暴露 `excludeTools`；管理器挂载的服务器经客户端 schema 解析，得到默认的不过滤行为。Cua Driver 的默认值是策略默认而非线路常量：想要驱动浏览器工具的部署显式设置 `excludeTools: []`。

## 测试

`packages/mcp/mcp-client/tests/exclude-tools.spec.ts` 钉住两种传输的 schema 默认值、带近似未命中负对照的 eager 排除、多模式与精确名匹配、不过滤的默认、按需目录缺失与经执行器的 `load_tools` 拒绝、跨代的已加载工具撤回及被排除的替代工具，以及经真实 stdio 连接的配置模式。`packages/experimental/computer-use-cua-driver-mcp/tests/composition.spec.ts` 用声明 `browser_*` 工具的脚本化驱动启动真实 Loader 组合：默认使它们不进入注册表和模型工具列表，`excludeTools: []` 恢复并调用其一，自定义模式改为排除 `screenshot`。`lifecycle.spec.ts` 钉住解析后的透传（默认 `['browser_*']`，配置后 `[]`）并拒绝非数组值。

## 相关

- [MCP 客户端包参考](../../../../packages/mcp/mcp-client/README.zh.md#excluding-tools)
- [Cua Driver 提供者参考](../../../../packages/experimental/computer-use-cua-driver-mcp/README.zh.md)
