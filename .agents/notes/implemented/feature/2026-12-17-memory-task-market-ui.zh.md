# Agent Note：记忆任务界面、本地安装持久化与按技能披露的记忆任务工具

状态：已实现

[English](2026-12-17-memory-task-market-ui.md) | 中文

## 问题

记忆任务库原先是内置任务与用户任务混在一起的扁平列表，每行一个「复制」按钮；用户分不清内置推荐与本地任务、无法把内置任务安装成本地可编辑副本，智能体的「记忆策略」还要在很长的内置任务 checkbox 列表里勾选。本地任务也没有团队版可配置的持久目录，模型侧则没有管理记忆任务或绑定的工具与技能。

## 决策

**按技能中心风格重做记忆任务库。** 「记忆任务」页签分两栏（内置 / 个人）、带搜索框、类型筛选 pills、技能中心式行（机器人图标、一行摘要、启用开关与「…」菜单），以及新建/编辑本地任务的弹窗。内置任务保持只读；内置页签列出 28 个内置推荐任务，卡片「…」菜单可把它们安装或复制为本地副本。原先的「记忆任务市场」页签已在 [两页签记忆任务库与机器人图标](../simplification/2026-12-20-memory-task-two-tabs-robot-icon.zh.md) 中移除。

**安装内置任务只生成一条本地副本。** `memory-task-install` 路由与 `MemoryTaskService.install` 把内置任务克隆为 `builtin: false` 且 `installedFrom` 指向来源 id，同一来源幂等。`memory-task-copy` 清空 `installedFrom`，生成独立副本。智能体记忆策略的候选列表只显示本地任务（`builtin: false`）；已绑定的旧内置 id 仍以可移除 chip 展示，保证既有默认策略不变。

**可搜索的多选记忆策略。** `BotDetail` 用 `MemoryTaskPicker` 替换 checkbox 网格：已选项是可移除 chip，搜索框过滤本地候选，点击选项切换多选不关闭列表，显示已选数量，没有本地任务时提示去「内置」页签安装。

**本地安装持久目录。** 插件新增 `config.memoryTasksDir`。配置后，本地任务镜像写入 `<taskId>.json`（临时文件 + rename，权限 0600），boot 时把存储域缺少的文件补回，损坏文件告警并跳过，删除任务时删除对应文件。团队 profile 把 `plus-bot-agent.config.memoryTasksDir` 设为 `dshHomePath('memory-tasks')`，落在持久工作区卷内的 `$DSH_HOME` 下。

**随包记忆任务技能与隐藏的模型工具。** `skills/memory-task`（SKILL.md + references/tasks.md、install.md、binding.md + 图标 + 中文翻译）由 bot-agent 技能载波与 `agent-authoring` 一起注册。`src/skills.ts` 把 frontmatter 的 `sections` 解析为目录候选与加载定义上的 `metadata.sections`。七个模型工具（`memory_task_list/create/update/delete/copy/install/bind`）与 HTTP 路由共用 `MemoryTaskService`，注册时带 `group: 'memory-task'` 与 `disclosure: { default: 'hidden', unlockBy: ['skill:memory-task'] }`；技能的 `sections` 把该工具组绑定到三份参考，因此只有读到绑定参考后工具才出现。`memory_task_bind` 在安装到本地前拒绝内置 id。

## 考虑过的替代方案

**允许直接绑定内置 id。** 拒绝：内置任务由包拥有且只读，显式的本地安装步骤让智能体引用的是可编辑副本。

**只把本地任务存成独立 JSON 文件。** 拒绝：`memory_tasks` 存储域已经负责校验、排序与路由读取；目录是持久镜像，只补回缺失行，而不是第二个事实来源。

**给每份记忆任务参考单独分组。** 拒绝：七个操作共享同一领域，技能 sections 已能整体门控；再拆分组只增加参考，不改变 token 暴露。

## 影响

- 内置任务在「内置」页签只读展示；未安装条目不出现在「个人」与策略候选里。
- 旧 bot 的 `memoryPolicy.taskIds` 若指向内置 id，绑定保留并显示为可移除 chip；新选择必须先有本地任务。
- 磁盘镜像写入失败不回滚存储域写入但会记录告警；团队版要让本地安装跨 profile 重建存活，配置的目录必须可写。
- 记忆任务工具 schema 在读到绑定参考前保持隐藏，解锁后在该会话内保持可见。

## 测试

`packages/plus/bot-agent/tests/memory-tasks-panel.client.spec.tsx` 覆盖两页签、搜索/分类过滤、编辑器校验、复制/启停/编辑/删除菜单与内置页签行菜单安装；`bot-detail.client.spec.tsx` 覆盖可搜索 tag 选择器、只列本地候选、chip 移除与已选数量；`memory-task-install.spec.ts` 覆盖安装幂等、复制清空来源、`memoryTasksDir` 镜像/恢复/删除路径，以及工具组/披露注册与绑定约束；`skill-carrier.spec.ts` 覆盖两个随包技能、`metadata.sections` 透传、参考、图标与发布白名单；`memory-tasks.spec.ts` 与 `memory-task-routes.spec.ts` 保持目录、校验、同步与 CRUD 通过。
