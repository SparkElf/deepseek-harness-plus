---
description: "智能体（bot）管理：持久 bot 实体、内置超级助手、每 bot 一个 agent preset、侧边栏智能体页与会话行头像。"
kind: "package-reference"
---

# @sparkelf/dsh-bot-agent

[English](README.md) | 中文

<a id="summary"></a>
## 概述

面向 dsh Web 客户端的智能体（bot）管理：侧边栏「智能体」入口（网格卡片 + 详情表单）、基于 `storage-domain` 的持久 bot 实体、内置超级助手、每 bot 一个 agent preset 提供其组成，以及直接写入会话 header 的 `agentId` 绑定其 bot 身份与头像。

<a id="what-it-does"></a>
## 功能

- **bot 实体**：`{id, name, avatar, preset{identity, duties, workStyle, replyStyle}, selfProfile{address, replyStyle, verbosity, taboos, habits, notes}, retrievalSummary, summary, kbScope, skillPolicy, toolPolicy, memoryPolicy{proactive, taskIds}, createdAt, builtin}`，存于 `agents` 域的 `bots` 表，在持久边界由 zod schema 校验；新增字段带默认值，旧行保持可读。
- **内置超级助手**：仅 seeded 一次，标记 `builtin`，可配置但不可删除。其人设是记忆优先的私人助理：回答前经 `memory_search` 召回用户偏好，按记忆与自身画像调整称呼、语气与详略，并经 `memory_record` 与 `bot_self_profile_update` 沉淀新学到的偏好。仍携带未改动原始种子人设的存量记录在 boot 时升级为该人设；用户配置过的记录绝不覆盖。简介为空或仍逐字等于退役种子值（`通用主助手`、`最懂用户的私人助理`）视同未设置而非用户选择，下种为当前简介，跳过中间版本的部署不会永久保留最旧简介。
- **内置 proactive 常驻 bot**：第二条 `builtin` 记录（`bot-proactive-resident`，头像 `super`），仅 seeded 一次并标记 `hidden`。它的存在是为了让 proactive-agent 常驻会话直接绑定该智能体（其 `agentId` 与 preset 均为 `bot-proactive-resident`）并佩戴超级助手头像；其人设是后台执行器，强化不写记忆规则（记忆工作派发给记忆守护会话），绝不承担超级助手的学习职责。隐藏 bot 不进入管理列表，但保留在共享 bot 存储中，使会话行头像 seat 能解析到它们；其 preset 标记 `availability: 'hidden'`，因此新会话 preset 菜单不列出它们，但注册表仍可按 id 挂载与选择。与超级助手一样不可删除，并被排除在任务→bot 路由之外。
- **专属置顶会话**：boot 时内置助手拥有一个置顶会话，经携带其 `agentId` 与 preset（`bot-super`）以及稳定部署 workspace cwd（持久默认 workspace，其次启动目录上注册的 workspace，再其次注册序中首个非房间 workspace）的 schedule `new_once` 任务创建，由记忆优先的 prompt 恰好问候一次，标记存于 `agents` 域的 global 槽；重启只做置顶维护。登记在群聊房间 workspace 下的标记会话在 setup 时迁移：归档并保留内容，再按稳定 cwd 重建，因为成员归属跟随不可变的创建 cwd。该会话受归档保护：直接归档被拒绝并弹窗提供重新初始化（归档它并创建一个新的问候会话），已归档或已删除的标记在 boot 自愈。自建 bot 永不建会话。
- **自画像工具**：`bot_self_profile_get` 读取、`bot_self_profile_update` 写入当前 bot 沉淀的服务设定（称呼、回复风格、详略、禁忌、习惯、备注）。一次更新提交至少一个结构化字段并必填理由，持久化到 bot 实体并刷新 preset，使新会话组成新画像。两个工具都按调用会话 header 的直接 `agentId` 解析 bot（旧会话回落到组成的 preset），仅在 bot 会话内应答，并与其他继承工具一样受该 bot 的 `toolPolicy` 遮蔽。详情表单以只读卡片展示画像，编辑开关复用同一保存草稿。
- **智能体管理模型工具**：四个工具通过和 HTTP 路由相同的操作管理智能体：`bot_list` 返回每个智能体的完整记录，`bot_create` 校验草稿（`name` 必填，`avatar` 缺省为 `super`）并注册其预设，`bot_update` 遵循 HTTP 的整份更新语义（`name` 和 `avatar` 必填；省略的 `preset`、`kbScope`、`skillPolicy`、`toolPolicy` 回落默认值；省略的 `summary`、`selfProfile`、`memoryPolicy` 保留原值），`bot_delete` 删除自定义智能体并拒绝内置智能体。它们注册时带 `group: 'bot-admin'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:agent-authoring'] }`；`agent-authoring` 技能 frontmatter 的 `sections` 把该工具组绑定到 `references/tools.md`，因此只有读到该参考后才会出现工具 schema。
- **侧边栏智能体页**：通过官方 `sidebar.panellist` slot 与 keyed `main` 页 slot 注册。网格卡片（头像、名字、简介副标题）打开详情表单，编辑名字、头像、简介、四个预设字段与检索摘要；卡片副标题读 `summary || retrievalSummary || 回落`。
- **每 bot 一个 preset**：每个 bot 注册一个 agent preset，其组成为部署的基础 preset 替换 persona prefix 为该 bot 的文本。新建会话同时传入直接的 `agentId` 与其 preset id（等于 bot id）来绑定 bot；持久 `agentId` header 记录绑定，使其跨 resume 保留，preset 则提供组成。
- **记忆任务与记忆策略**：记忆任务存放在 `memory_tasks` 存储域（`id`、`name`、`description` 卡片上的一句话介绍（最多 200 字）、`kind` 主动感知/记忆抽取/整理、`dims` 1–9 或五类记忆 `types`、`prompt`、`enabled`、`builtin`、可选 `installedFrom`、时间戳）；旧记录没有 `description` 时读为空字符串；任务是技能式指令集，没有自己的定时频率或触发方式，存量记录与镜像文件中残留的 `trigger` 字段在读取时被剥离。包内目录含 28 个只读内置任务（25 个 proactive-agent 任务、主动感知心跳、记忆抽取与记忆守护）；把内置任务安装为可编辑本地副本（`memory-task-install`，同一来源幂等，带 `installedFrom` 并复制 `description`），`memory-task-copy` 则生成不继承安装来源的独立副本（同样复制 `description`）；每个内置任务都带一句话介绍 `description`（25 个 proactive 任务取自 proactive-agent 任务参考中的人话说明）。只有本地任务（`builtin: false`）可被智能体绑定。bot 的 `memoryPolicy` 携带每智能体主动开关（`proactive`）与绑定任务列表（`taskIds`）；默认 `proactive: true` 且 `[memory-guardian, proactive-heartbeat, proactive-14, proactive-a1, proactive-a2, proactive-b1]`，未存策略的旧记录也读这一默认。挂载 proactive-agent 时，每个可见智能体只有一条由 proactive-agent 管理的合并主动任务（标题 `proactive:agent:<agentId>`），其 prompt 合并该智能体绑定的全部启用主动感知任务；绑定任务不创建每任务自动化，boot 与策略同步会暂停旧的 `记忆任务:<taskId> · <智能体名>` 自动化，记忆守护会话的每日 dream 任务仍保持独立。编辑用户记忆任务只更新任务记录；取消绑定只解除引用；删除任务会从所有智能体解绑并清理旧的每任务派生自动化。隐藏 bot 跳过，缺少 schedule 服务时 bot CRUD 仍正常。knowledge-base 从记忆守护自动化任务解析每智能体守护会话，并在个人版启动时把旧用户记忆树迁入内置超级助手（`bot-super`）。
- **本地安装持久目录**：可选插件配置 `memoryTasksDir` 让 `memory-task-service` 把每条本地任务镜像写入该目录的 `<taskId>.json`，并在 boot 时补回存储域缺少的本地任务（存储域是权威；损坏文件告警并跳过）。团队 profile 把 `plus-bot-agent.config.memoryTasksDir` 设为 `dshHomePath('memory-tasks')`，即持久工作区卷内的 `$DSH_HOME/memory-tasks`，因此容器重建与 profile 模板替换后本地安装仍能恢复；个人部署可不配置，仅使用存储域。
- **记忆任务库与策略界面**：管理页第三个「记忆任务」页签按技能中心风格重做：两个页签（内置 / 个人）、搜索框、类型筛选 pills、技能中心式行（机器人图标、标题与徽标 + 一行取自 `description` 的一句话介绍（为空时回落提示词第一句）、启用开关、「…」菜单；类型与维度/记忆类型留在卡片悬停提示与编辑器），以及带可选「一句话介绍」输入框的「新建记忆任务」弹窗。内置页签展示内置推荐任务，卡片「…」菜单可安装或复制为个人本地副本；个人页签编辑、启停、复制、删除本地任务；内置任务保持只读。智能体详情页新增主动能力开关与可搜索的多选 tag 下拉框「记忆策略」：候选只列出已安装到本地的任务，已选项以可移除 chip 展示并显示已选数量，随保存草稿提交 `memoryPolicy`。
- **随包技能与隐藏的工具组**：包通过 `ctx.skills.registerProvider` 注册两个随包技能：`agent-authoring`（四份参考）与 `memory-task`（三份参考），各自带图标与中文翻译。`agent-authoring` 技能 frontmatter 的 `sections` 把工具组 `bot-admin` 绑定到 `references/tools.md`；`memory-task` 技能的 `sections` 把 `memory-task` 工具组绑定到它的参考文件（`tasks.md`、`install.md`、`binding.md`）。`src/skills.ts` 解析这些声明并在目录候选与加载定义上都暴露 `metadata.sections`，与披露协调器读取的文件系统 provider 形状一致。七个模型工具（`memory_task_list/create/update/delete/copy/install/bind`）与 HTTP 路由共用同一服务，注册时带 `group: 'memory-task'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:memory-task'] }`；四个 bot-admin 工具按同样方式注册，只有会话读到绑定参考后才解锁。
- **会话行头像**：客户端注册 `ui-workspace` 声明的 `sidebar.session.row.avatar` seat。直接 `agentId`（旧会话回落到记录的 preset）命名了某 bot 的会话在 leading cell 绘制该 bot 头像；每个活动状态都以叠加在头像上的右下角 badge 呈现，ongoing 活动在该 badge 内旋转一个小环，均不替换头像。
- **子代理目录头像**：同一 occupant 也服务 `ui-subagent` 声明的 `subagent.catalog.row.avatar` seat。工具 spawn 的子代理（其 catalog 条目携带 source tool call）若绑定某 bot（直接 `agentId`，旧会话回落 preset），会在会话面板子代理列表中于活动 badge 旁绘制该 bot 头像。
- **preset 菜单头像**：`PresetSeatAvatar` 占据 `ui-agent-preset` 声明的 `agentPreset.seat.item.avatar` child slot，当 hero 菜单条目的 preset id 命名本插件拥有的 bot 时，在条目名称左侧绘制与名称行对齐的 bot 头像；普通 preset 不渲染标记。
- **任务→bot 路由**：host 半应答 `dsh-tool-subagent` 对未命名 preset 的派单所发出的 `subagent/preset-proposal` waterfall。它以任务文本匹配每个自定义 bot 的 `summary || retrievalSummary`（ASCII 词与 CJK 二元组的 token 覆盖率），提议覆盖率最高且 preset 已注册的 bot。内置 bot 被排除；无匹配则继承父级组成。
- **策略生效**：bot 的 `toolPolicy` 对每个绑定该 bot 的 agent（直接 `agentId`，旧会话回落到组成的 preset）遮蔽继承工具面（`tools.restrict`），被拒工具既不可见也不可调，allow 名单仅保留其命名工具。`kbScope` 在执行期守卫知识库文件工具的 path（`tools.guard`）。`skillPolicy` 承载于组成的 `tool-skill` 行（deny 用 `excludedSkills`，allow 用 `includedSkills`）。生效发生在 agent 创建时，运行中的会话保留其组成时的策略。
- **范围编辑器**：详情页的范围卡编辑三项策略。工具与技能在部署全集（composition 路由的空读取，携带每个名称的路由描述）上提供共享 `CatalogPicker` 原语：搜索框、语义 icon + 名 + 描述 + 勾选行、已选 chips 与清空；全集读取失败提供重试。知识库范围提供可勾选文件树，经 knowledge-base 插件自身的 list API 读取，并沿用知识树的显示口径：个人版顶格只显示属主子级，团队版保留受众桶。勾选文件夹即选择其前缀；被所选上级覆盖的行显示为勾选且拒绝编辑；chips 可移除单项或清空。
- **`@bot` 派单**：客户端在共享 bot 列表上注册一个 `@` trigger source。选中某 bot——或输入 `@名字` 并提交——会 claim 该 token，并经 host `dispatch` 路由在当前会话内派一个绑定该 bot（其 preset 与直接 `agentId`）的子代理；子代理进入本会话的子代理目录，其结果回流本会话，会话保持打开。内置超级助手与其他 bot 一样可被选择。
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

Client 半在管理页与每个头像行之间共享一个 bot store，因此新建或编辑的 bot 无需二次 fetch 即可到达会话列表。新建会话复用现有会话导航（`uiWorkspace.startSession` 携带 `agentPreset` 与 `agentId`），bot preset 也出现在官方新建会话 preset chip 中。

范围选择器经 knowledge-base 插件的同源 API（`config`、`status`、`list`）读取知识树，而非第二套文件 API：`client/kbTree.ts` 一次性加载整棵可见树使搜索覆盖每一层，跳过知识树隐藏的内部名称，路径保持视图相对——与 `policy.ts` 守卫的拼写一致。选择语义位于 `paths.ts`，由 host 守卫与浏览器树共享：所选前缀覆盖其子孙，勾选文件夹会丢弃因此冗余的选择。

路由位于 `routing.ts`：`matchBotPreset` 以每个候选 bot 的 `retrievalSummary` token 出现在任务中的比例打分；host 监听器仅提议 preset 注册成功的非内置 bot，因此提议总是命名一个可挂载的 preset。最低覆盖率由 `routingMinCoverage` 配置字段决定（默认 `0.3`）。

策略生效位于 `policy.ts`，复用 harness 的作用域工具 seam 而非新造机制。在 `agent/created` 时，host 半读取会话 header 的直接 `agentId`（旧会话回落到组成的 preset）、查得该 bot，并在 agent 自身作用域上施加 `tools.restrict`（`toolPolicy` 遮蔽）与 `tools.guard`（`kbScope` path 检查）；二者随 agent 释放而 lifted。`skillPolicy` 由 `buildBotPreset` 组合进 `tool-skill` 行。`@bot` source（`client/mention.ts`）claim 所选 bot 的 token 并调 host `dispatch` 路由：路由取精确活父代理，以该 bot preset、直接 `agentId` 与 parent delivery 调 `ctx.subagents.startActivation`——与 subagent 工具同一种派单，跑在 `dispatchProvider` 后端（默认 `spawn`）。子代理服务按可选读取（`ctx.get`），故 CRUD 不依赖它；缺它时 dispatch 应答 503，无活代理的会话 409，未知 bot 404。见 [会话内派单 Agent Note](../../../.agents/notes/implemented/architecture/2026-12-05-bot-mention-in-session-dispatch.zh.md)。

自画像工具位于 `self-profile.ts`：注册在插件作用域上，因此 bot 的 `toolPolicy` 遮蔽对其生效；它们按调用会话 header 的直接 `agentId`（旧会话回落到组成的 preset）解析 bot，并拒绝 bot 会话之外的调用者。一次写入经 `bots` 表持久化并重跑 `syncPreset`——与 CRUD 编辑相同的刷新路径；persona prefix 经 `presets.ts` 的 `selfProfileSection` 获得画像段。

智能体管理操作位于 `bot-crud.ts`，由 `/bot-agent/api` 的 CRUD 路由与 `bot-admin-tools.ts` 共享。每个操作经 `botSchema` 校验、写入 `bots` 表，并运行相同的 `syncPreset`、`reconcileBot`、`disposePreset` 与 `pauseBotAutomations` 钩子；`BotAdminError` 携带路由应答的 HTTP 状态（400 校验或缺少字段、403 删除内置智能体、404 未知智能体）。四个模型工具在插件作用域上用 `bot-admin` 工具组与 hidden 披露注册，因此 bot 的 `toolPolicy` 与其他继承工具一样对其遮蔽。

专属会话位于 `super-session.ts`：preset 注册后的延迟、有限重试 setup 创建一个 schedule `new_once` 任务（`agentPreset: bot-super`、`agentId: bot-super`，cwd 由 `selectSessionCreationCwd` 解析：注册表持久的 `defaultWorkspace`，其次 `process.cwd()` 上注册的 workspace——与无 workspace 新建会话同一锚点——再其次注册序中首个非房间 workspace，最后 `process.cwd()`），运行一次以创建并问候会话，把 `{sessionId, greetedAt}` 标记写入 `agents` 域的 global 槽，删除任务，并经 `workspaceRegistry.pinSession` 带有限重试置顶。群聊房间 workspace（路径含 `group-chat/rooms/` 或标题前缀 `群聊·`，与 ui-workspace 浏览器同一识别规则）永不作为创建 cwd：浏览器隐藏这些分组，登记其中的会话没有顶层侧栏行。存活且未归档的标记只做置顶维护，除非房间 workspace 拥有它：setup 随即以 `stopActivity` 归档（内容保留在归档中）并按稳定 cwd 重建，因为 workspace 成员归属按不可变的创建 cwd 校验，无法就地迁移。标记丢失按绑定到该 bot 认领残留任务（首次交付前看创建规格 `agentId`，交付后看 Session header `agentId`）；已删除或已归档的会话重建。`workspace/session-archive-admission` 守护以 `super-session/archive-protected` Remote 码拒绝标记的每种直接归档；顺序写者许可超级会话自身的受准归档（重新初始化与房间 workspace 迁移），`super-reinit` 路由是被许可的替换（强制归档旧会话，再在同一条顺序写者上执行普通的创建/问候/置顶/标记 setup），浏览器半把拒绝变成「重新初始化 / 取消」弹窗。见 [置顶会话 Agent Note](../../../.agents/notes/implemented/feature/2026-12-06-bot-super-pinned-session.zh.md) 与 [归档保护 Agent Note](../../../.agents/notes/implemented/feature/2026-12-06-bot-super-archive-guard.zh.md)。

记忆任务由 `memory-tasks.ts`（模型、校验、内置目录）和 `memory-task-schedule.ts`（旧 `记忆任务:` 自动化清理：同步时暂停旧每任务自动化、删除任务时清理对应旧自动化；不碰守护任务与 `proactive:` 调度）实现。`memory-guardian.ts` 保留 `ensureMemoryGuardianTask` 与守护标题常量供旧 `记忆守护会话` 复用路径使用。全部记忆任务变更与 boot 同步走同一条串行链；失败只记警告，不阻塞 bot CRUD。宿主提供 `botAgent.memoryPolicyFor(agentId)` 供其他插件读取每智能体主动开关。

记忆任务操作位于 `memory-task-service.ts`，由 `/bot-agent/api` 路由与 `memory-task-tools.ts` 共享。配置 `config.memoryTasksDir` 时，服务把每条本地任务写成 `<taskId>.json`（先写临时文件再 rename，权限 0600），boot 时补回存储域缺少的文件，删除任务时删除对应文件。模型工具在插件作用域上用 `memory-task` 工具组与 hidden 披露注册，因此 bot 的 `toolPolicy` 与其他继承工具一样对其遮蔽。`skills.ts` 从每个随包技能的 frontmatter 读取 `description`、`summary` 与顶层 `sections`，并在 `list()` 候选与 `get()` 定义上都暴露 `metadata.sections`。

所有颜色、边框与字重均来自共享 alias token（`--dsw-alias-*`）。头像 tile 遵循市场参考：暗底、hairline 与四分之一圆角。页容器采用官方插件页的几何：响应式左右内边距 `clamp(24px, 4vw, 48px)`（≤767px 时 20px）、居中 960px 列、28px 顶部内边距、32px 块间距、48px 底部内边距。市场保留 flat 8px padding 行、列距 16px、分类组以 hairline 分隔。

<a id="install"></a>
## 安装

Host 半通过 Plus bundle 的 `plus-bot-agent` 行挂载；client 半由 `dsh.client` 声明并由 Web shell 加载。会话行头像 seat 由 `ui-workspace` 声明，因此向基于已发布 base 产物构建的 release 交付头像，需要相应的 base-client patch。

<a id="model-experience"></a>
## 模型体验

### 人设前缀与自画像注入

#### 模型看到什么

bot 的 preset 贡献 `deployment:persona-prefix` 系统段：bot 的 identity（identity 为空时取基础组成自身的 prefix），随后是非空文本字段的 `Duties`、`Work style`、`Reply style` 标签段，再后是仅列出已设置字段的自画像段，例如：

##### 自画像段

```markdown
自身画像（selfProfile）：
- 称呼用户：老板
- 详略：结论先行，默认三句以内
```

#### Token 影响

每请求一份前缀成本：bot 的文本加已设置的画像字段；空字段与未设置的画像不增加任何内容。preset 不变地携带基础组成的 prompt 段。

#### KV Cache 影响

persona prefix 是系统提示可缓存前缀的一部分。编辑 bot 或写入其自画像会重新注册 preset；运行中的会话保留其组成时的 revision，仅之后创建的会话看到新 prefix，因此编辑绝不会使运行中会话的缓存失效。

### 自画像工具

#### 模型看到什么

`bot_self_profile_get` 无参数，返回当前 bot 的画像；`bot_self_profile_update` 接受六个可选画像字段加必填 `reason`，其描述写明合并、清除与优先级规则。两者在 bot 的策略遮蔽下加入工具面：收窄的 `toolPolicy` 或 `skillPolicy` 移除被遮蔽的工具或技能，`kbScope` 在执行期拒绝范围外的知识文件调用，bot 会话之外的自画像调用以 context-unavailable 错误失败。

#### Token 影响

可见期间为两份固定工具 schema；遮蔽隐藏它们即为该 agent 移除全部 schema 成本。调用结果依赖数据，在压缩前随请求重发。

#### KV Cache 影响

只要可见定义及其顺序不变，前缀就保持稳定；调用结果追加在可复用请求前缀之后。

### 问候 prompt

#### 模型看到什么

专属会话的首条消息是 schedule 投递的问候指令：先用 `memory_search` 召回用户称呼与偏好（自身画像已设称呼时优先），问候一次且包含称呼，无记忆时用默认友好问候，之后绝不重复问候。

#### Token 影响

一份指令消息加 agent 的一次问候回复，仅在会话创建时投递；重启不增加任何内容。

#### KV Cache 影响

指令与回复一次性追加在可复用请求前缀之后；后续回合把它们作为普通历史复用。

### 智能体管理工具

#### 模型看到什么

四个工具注册时带 `disclosure: { default: 'hidden', unlockBy: ['skill:agent-authoring'] }` 与 `group: 'bot-admin'`：`bot_list` 返回每个智能体的完整记录（`id`、名字、头像、人设、自画像、简介、知识库/工具/技能范围、记忆策略与内置/隐藏标记），`bot_create` 接受新建草稿（`name` 必填；`avatar` 缺省 `super`），`bot_update` 接受 `id`、`name`、`avatar` 与可编辑草稿字段并遵循 HTTP 整份更新规则，`bot_delete` 接受 `id` 且拒绝内置记录。在会话读取 `agent-authoring` 技能 `sections` 绑定的 `references/tools.md` 之前，协调器遮蔽全部工具；读到该参考后为该会话解锁工具组。

#### Token 影响

在 `agent-authoring` 工具参考被读到解锁工具组之前为 0 个 schema token；解锁后出现四个简洁 JSON schema 并在该会话内保持可见。工具结果是 JSON 载荷，携带完整智能体记录或已删除的 id。

#### KV Cache 影响

遮罩在 agent 创建时应用，只在持久 skill 参考读取事实追加后更新，因此每个解锁状态下可见工具列表保持稳定。

### 记忆任务工具

#### 模型看到什么

七个 `memory_task_*` 工具注册时带 `disclosure: { default: 'hidden', unlockBy: ['skill:memory-task'] }` 与 `group: 'memory-task'`。在会话读取 `memory-task` 技能 `sections` 绑定的任一参考（`references/tasks.md`、`references/install.md`、`references/binding.md`）之前，协调器遮蔽全部工具；读到绑定参考后为该会话解锁该工具组。`memory_task_install` 拒绝非内置 id，`memory_task_bind` 拒绝未安装到本地的内置 id。

#### Token 影响

在记忆任务技能参考被读到解锁工具组之前为 0 个 schema token；解锁后出现七个简洁 JSON schema 并在该会话内保持可见。工具结果是 JSON 载荷，渲染文本概括任务或绑定变化。

#### KV Cache 影响

遮罩在 agent 创建时应用，只在持久 skill 参考读取事实追加后更新，因此每个解锁状态下可见工具列表保持稳定。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

不发布 runtime invariant companion：本包的持久状态即 `agents` 域，storage、route 与 real-composition 测试直接观察每次读写。

- **知识范围仅守卫显式 path**：`kbScope` 拒绝 path 落在范围外的知识库文件工具（`kb_file_write`/`move`/`delete`/`mkdir`/`extract`），并在收窄范围下拒绝全树 extract。基于查询的读取（`kb_search`、`kb_chunk_get`、`kb_outline`）此处无 path 可收窄，scope 别名归一化仍属 knowledge-base 插件；命中级过滤需要该插件提供一个按 agent 的 scope 消费点。
- **内置 bot 已从路由排除**：检索摘要路由绝不提议超级助手；显式 `@bot` 派单则与其他 bot 一样提供它。
- **自画像是 bot 全局的**：它存于 bot 实体，运行该 bot 的每个会话共享同一份画像；按用户区分的画像需要一个用户作用域的存储。
- **专属会话是部署全局的**：每部署一个置顶会话，而非按用户；多用户部署需要用户作用域的标记与会话。
- **旧会话按 preset 解析**：直接 `agentId` 绑定出现之前创建的会话没有 `agentId` header；bot-agent 回落到组成的 preset id，使这些会话的头像、策略与自画像仍能解析。新会话直接传入 `agentId`。
- **头像是目录 key**：尚未提供自定义图片上传。
- **头像 seat 需要 base client 改动**：`ui-workspace` 声明 `sidebar.session.row.avatar`、`ui-subagent` 声明 `subagent.catalog.row.avatar`，各带 badge 布局；消费已发布 base 产物的 release 需要这些 patch 才能渲染头像。
