# Agent Note: Bot 自画像——记忆优先的超级助手及其读写工具

Status: implemented

[English](2026-12-05-bot-self-profile.md) | 中文

## 问题

内置超级助手此前携带部署的裸 coding-agent identity，职责、工作方式与回复风格均为空，绑定它的会话表现得与默认 agent 无异，对用户一无所知。产品方向是最懂用户的私人助理：从学到的东西持续调整自身行为——称呼、回复风格、详略、禁忌——并给这些设定一个持久的存放处，以及一条到达每个新会话的提示注入路径。

## 决定

内置人设改为记忆优先的私人助理（`builtin.ts`）：回答前经 `memory_search` 召回，按召回到的偏好与 bot 自身画像调整称呼/语气/详略，经 `memory_record` 与 `bot_self_profile_update` 沉淀新学到的偏好，不确定先问。回复风格规则固定优先级：记忆偏好为默认，自身画像的明确设定覆盖之，用户最新的明确纠正优先于两者并须立即更新两者。仍携带精确原始种子人设的存量内置记录在 boot 时升级（`upgradeLegacyBuiltin`）；任何配置过的记录原样保留。

自画像是 bot 实体上的新 `selfProfile` 字段（`storage.ts`）：六个自由文本字符串——称呼、回复风格、详略、禁忌、习惯、备注——各以空串为默认，旧行保持可读，无需提升域版本。两个 host 工具（`self-profile.ts`，`defineTool`）拥有面向模型的读写：`bot_self_profile_get` 返回当前 bot 的画像；`bot_self_profile_update` 接受至少一个结构化字段加必填理由，在存量画像上合并（空字符串清除字段），经 `bots` 表持久化并重跑 `syncPreset`。两者都把调用 agent 组成的 preset 解析为 bot，并以 `ToolContextUnavailableError` 拒绝 bot 会话之外的调用者。它们注册在插件作用域上，因此现有 `toolPolicy` 遮蔽对其与任何继承工具完全一致地生效——注册在 agent 自身作用域会使其豁免于遮蔽。

注入复用现有 persona 路径：`botPersonaPrefix` 追加仅列出非空字段的 `自身画像（selfProfile）` 标签段，画像写入刷新 preset 注册，因此之后创建的会话组成新画像，运行中的会话保留其组成时的 revision——与文本编辑相同的 KV-cache 安全合同。详情表单以只读卡片展示画像，编辑开关的字段复用现有保存草稿；省略 `selfProfile` 的 CRUD 更新保留存量画像。

## 曾考虑的替代方案

**在 `agent/created` 时按 agent 注册工具。** 拒绝：注册在 agent 自身作用域的工具是 own contribution，`tools.restrict` 不遮蔽它们，bot 的 toolPolicy 将无法禁用；插件作用域注册保持唯一生效路径。

**请求期读取的动态 prompt 段。** 拒绝：preset 文档是 bot 架构已在使用的持久、已记录注入权威；请求期读取会在组成 preset 之外增加第二条模型可见路径，且无消费者需求。

**把画像存进记忆插件。** 拒绝：记忆条目是有自身治理的召回材料；画像是 bot 承诺的自我设定，属于 bot 实体，确定性注入而非受召回排序支配。

## 影响

包级 spec 覆盖工具读写/合并/清除路径、理由与字段要求、preset 文档刷新、toolPolicy 遮蔽、非 bot 拒绝、旧行默认值，以及在预置介质上的 legacy boot 升级；客户端 spec 覆盖卡片与编辑保存草稿。画像是 bot 全局的：运行某 bot 的每个会话共享同一份画像，多用户部署需要用户作用域存储才能按用户个性化。Playwright 系统用例在 release 的隔离 dev 实例上运行（物化仓库构建的 bot lib），绝不触碰生产 3080。
