---
description: "智能体（bot）管理：持久 bot 实体、内置超级助手、每 bot 一个 agent preset、侧边栏智能体页与会话行头像。"
kind: "package-reference"
---

# @sparkelf/dsh-bot-agent

[English](README.md) | 中文

<a id="summary"></a>
## 概述

面向 dsh Web 客户端的智能体（bot）管理：侧边栏「智能体」入口（网格卡片 + 详情表单）、基于 `storage-domain` 的持久 bot 实体、内置超级助手，以及每 bot 一个 agent preset，用于绑定会话的组成与头像。

<a id="what-it-does"></a>
## 功能

- **bot 实体**：`{id, name, avatar, preset{identity, duties, workStyle, replyStyle}, retrievalSummary, kbScope, skillPolicy, toolPolicy, createdAt, builtin}`，存于 `agents` 域的 `bots` 表，在持久边界由 zod schema 校验。
- **内置超级助手**：仅 seeded 一次，标记 `builtin`，可配置但不可删除。
- **侧边栏智能体页**：通过官方 `sidebar.panellist` slot 与 keyed `main` 页 slot 注册。网格卡片（头像、名字、职责摘要）打开详情表单，编辑名字、头像、四个预设字段与检索摘要。
- **每 bot 一个 preset**：每个 bot 注册一个 agent preset，其组成为部署的基础 preset 替换 persona prefix 为该 bot 的文本。新建会话通过运行其 preset 绑定 bot；持久 `agentPreset` header 记录 bot id，绑定因此跨 resume 保留，无需改动会话格式。
- **会话行头像**：客户端注册 `ui-workspace` 声明的 `sidebar.session.row.avatar` seat。preset 命名了某 bot 的会话在 leading cell 绘制该 bot 头像；运行态以右下角 badge 叠加在头像上，而非替换头像。
- **子代理目录头像**：同一 occupant 也服务 `ui-subagent` 声明的 `subagent.catalog.row.avatar` seat。工具 spawn 的子代理（其 catalog 条目携带 source tool call）若运行某 bot preset，会在会话面板子代理列表中于活动 badge 旁绘制该 bot 头像。
- **任务→bot 路由**：host 半应答 `dsh-tool-subagent` 对未命名 preset 的派单所发出的 `subagent/preset-proposal` waterfall。它以任务文本匹配每个自定义 bot 的 `retrievalSummary`（ASCII 词与 CJK 二元组的 token 覆盖率），提议覆盖率最高且 preset 已注册的 bot。内置 bot 被排除；无匹配则继承父级组成。
- **策略生效**：bot 的 `toolPolicy` 对每个运行其 preset 的 agent 遮蔽继承工具面（`tools.restrict`），被拒工具既不可见也不可调，allow 名单仅保留其命名工具。`kbScope` 在执行期守卫知识库文件工具的 path（`tools.guard`）。`skillPolicy` 承载于组成的 `tool-skill` 行（deny 用 `excludedSkills`，allow 用 `includedSkills`）。生效发生在 agent 创建时，运行中的会话保留其组成时的策略。
- **范围编辑器**：详情页的范围卡编辑三项策略。工具与技能在部署全集（composition 路由的空读取，携带每个名称的路由描述）上提供共享 `CatalogPicker` 原语：搜索框、语义 icon + 名 + 描述 + 勾选行、已选 chips 与清空；全集读取失败提供重试。知识库范围提供可勾选文件树，经 knowledge-base 插件自身的 list API 读取，并沿用知识树的显示口径：个人版顶格只显示属主子级，团队版保留受众桶。勾选文件夹即选择其前缀；被所选上级覆盖的行显示为勾选且拒绝编辑；chips 可移除单项或清空。
- **`@bot` 派单**：客户端在共享 bot 列表上注册一个 `@` trigger source。选中某 bot——或输入 `@名字` 并提交——会 claim 该 token，并把消息路由到运行该 bot preset 的会话（该工作区在此 preset 下可复用的空白会话，或新建一个），随后打开它。内置超级助手与其他 bot 一样可被选择。
- **头像**：自写 SVG 目录（每 key 一个形状 + 调色板色），绘为暗色 tile 上的彩色形状加双眼，离线安全，无外部图片依赖；未知 key 取稳定的形状与颜色种子。

<a id="table-of-contents"></a>
## 目录

- [功能](#what-it-does)
- [设计](#design)
- [安装](#install)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="design"></a>
## 设计

Host 半通过 `ctx.storageDomain` 打开 `agents` 域，seed 内置 bot，通过 `ctx.agentPresets.register` 为每个 bot 注册 preset，并通过 `ctx.webServer` 提供 `/bot-agent/api` CRUD 路由族。preset 组成从基础 preset 的文档（`readDocument`）读取，并以 Loader 自身的 YAML 方言（`parseEntryYaml`）解析，因此 `!!js` 行与 group 无损往返；仅替换 persona 行的 prefix。这是 registry 的「复制后编辑」authoring 路径。preset 注册以轮询等待基础声明，而非 await Loader，因此不会与本插件的激活互相死锁。

Client 半在管理页与每个头像行之间共享一个 bot store，因此新建或编辑的 bot 无需二次 fetch 即可到达会话列表。新建会话复用现有 preset 导航（`uiWorkspace.startSession` 携带 `agentPreset`），bot preset 也出现在官方新建会话 preset chip 中。

范围选择器经 knowledge-base 插件的同源 API（`config`、`status`、`list`）读取知识树，而非第二套文件 API：`client/kbTree.ts` 一次性加载整棵可见树使搜索覆盖每一层，跳过知识树隐藏的内部名称，路径保持视图相对——与 `policy.ts` 守卫的拼写一致。选择语义位于 `paths.ts`，由 host 守卫与浏览器树共享：所选前缀覆盖其子孙，勾选文件夹会丢弃因此冗余的选择。

路由位于 `routing.ts`：`matchBotPreset` 以每个候选 bot 的 `retrievalSummary` token 出现在任务中的比例打分；host 监听器仅提议 preset 注册成功的非内置 bot，因此提议总是命名一个可挂载的 preset。最低覆盖率由 `routingMinCoverage` 配置字段决定（默认 `0.3`）。

策略生效位于 `policy.ts`，复用 harness 的作用域工具 seam 而非新造机制。在 `agent/created` 时，host 半读取 agent 组成的 preset、查得该 bot，并在 agent 自身作用域上施加 `tools.restrict`（`toolPolicy` 遮蔽）与 `tools.guard`（`kbScope` path 检查）；二者随 agent 释放而 lifted。`skillPolicy` 由 `buildBotPreset` 组合进 `tool-skill` 行。`@bot` source（`client/mention.ts`）claim 所选 bot 的 token，经 `uiWorkspace.connectWorkspace`（该 bot preset 下）派单，再 `session.prompt` 与 `openSession`。

所有颜色、边框与字重均来自共享 alias token（`--dsw-alias-*`）。头像 tile 遵循市场参考：暗底、hairline 与四分之一圆角。页容器采用官方插件页的几何：响应式左右内边距 `clamp(24px, 4vw, 48px)`（≤767px 时 20px）、居中 960px 列、28px 顶部内边距、32px 块间距、48px 底部内边距。市场保留 flat 8px padding 行、列距 16px、分类组以 hairline 分隔。

<a id="install"></a>
## 安装

Host 半通过 Plus bundle 的 `plus-bot-agent` 行挂载；client 半由 `dsh.client` 声明并由 Web shell 加载。会话行头像 seat 由 `ui-workspace` 声明，因此向基于已发布 base 产物构建的 release 交付头像，需要相应的 base-client patch。

<a id="model-experience"></a>
## 模型体验

bot 的 preset 贡献 `deployment:persona-prefix` 系统段：bot 的 identity，随后是非空字段的 `Duties`、`Work style`、`Reply style` 标签段。identity 为空时保留基础组成自身的 prefix。preset 不变地携带基础组成的 prompt 段；收窄的 `toolPolicy` 或 `skillPolicy` 会从模型面移除被遮蔽的工具或技能，`kbScope` 则在执行期拒绝范围外的知识文件调用。

<a id="model-experience/kv-cache-effect"></a>
#### KV Cache 影响

persona prefix 是系统提示可缓存前缀的一部分。编辑 bot 会重新注册其 preset；运行中的会话保留其组成时的 revision，仅编辑后创建的会话看到新 prefix，因此编辑绝不会使运行中会话的缓存失效。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

不发布 runtime invariant companion：本包的持久状态即 `agents` 域，storage、route 与 real-composition 测试直接观察每次读写。

- **知识范围仅守卫显式 path**：`kbScope` 拒绝 path 落在范围外的知识库文件工具（`kb_file_write`/`move`/`delete`/`mkdir`/`extract`），并在收窄范围下拒绝全树 extract。基于查询的读取（`kb_search`、`kb_chunk_get`、`kb_outline`）此处无 path 可收窄，scope 别名归一化仍属 knowledge-base 插件；命中级过滤需要该插件提供一个按 agent 的 scope 消费点。
- **内置 bot 已从路由排除**：检索摘要路由绝不提议超级助手；显式 `@bot` 派单则与其他 bot 一样提供它。
- **绑定承载于 `agentPreset`**：没有单独的 `agentId` header 字段；bot id 即 preset id，头像由其派生。
- **头像是目录 key**：尚未提供自定义图片上传。
- **头像 seat 需要 base client 改动**：`ui-workspace` 声明 `sidebar.session.row.avatar`、`ui-subagent` 声明 `subagent.catalog.row.avatar`，各带 badge 布局；消费已发布 base 产物的 release 需要这些 patch 才能渲染头像。
