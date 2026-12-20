# Agent Note：记忆任务一句话介绍

状态：已实现

[English](2026-12-19-memory-task-description.md) | 中文

## 问题

记忆任务卡片第二行原先显示类型与维度/记忆类型的摘要（如「整理 · 记忆类型 偏好 / 教训 / 事实 / 情景 / SOP」「主动感知观察 · 维度 1, 2, 3…」），而不是一句话介绍。用户期望记忆任务库像技能中心一样，每行展示标题和说明这个条目做什么的一句话；摘要行只是重复了卡片图标和筛选 pills，没有说明任务用途。

## 决策

**记忆任务携带可选的 `description`。** `MemoryTaskWire.description` 为必填字符串（未设置时为空字符串），`MemoryTaskDraftWire.description` 为可选字段。校验会去掉首尾空白、把空白与换行折叠成一行，长度超过 200 字时拒绝（常量 `MEMORY_TASK_DESCRIPTION_MAX_LENGTH` 位于 `src/api.ts`）。持久化的 `memory_tasks` schema 以空字符串作为默认值保存该字段，使缺少它的存量记录与镜像 JSON 文件仍可读取；新建、更新、复制、安装、模型工具与 HTTP 路由都携带该字段，安装会复制内置目录任务的 `description`。

**内置任务的介绍取自任务参考。** 25 个 proactive-agent 任务的介绍原样取自 `downstream/packages/plugins/proactive-agent/skills/proactive-agent/references/tasks/` 下每份任务文档的 `**人话说明**` 句子；记忆守护、记忆抽取与主动感知心跳由提示词概括为简短的中文一句话。

**卡片第二行展示介绍。** `memoryTaskSummary` 优先使用 `description`，为空时回落到提示词第一句（最多 60 字），两者皆空时才回落到类型与维度摘要。类型/维度/记忆类型的摘要行移到卡片悬停提示；编辑器新增可选的「一句话介绍」单行输入框，智能体记忆策略的选择器展示同一摘要并在搜索中匹配 `description`。内置、已安装、已停用徽标，开关、菜单、页签、搜索与类型筛选保持不变。

本变更调整 [记忆任务去掉触发频率](2026-12-18-memory-task-no-trigger.zh.md) 中的卡片摘要选择。

## 考虑过的替代方案

**保留摘要行并追加一句话介绍。** 拒绝：用户明确要求标题加一句话介绍，两行摘要会让行高超过技能中心。

**把 `description` 设为用户任务的必填字段。** 拒绝：存量任务没有该字段，必填会阻止编辑它们；提示词回落已能给这些行提供可读的第二行。

**只在界面代码里内置描述文案。** 拒绝：宿主目录是路由、工具与安装副本共享的内置任务字段唯一来源，在客户端复制文本会漂移。

## 影响

- 缺少介绍的存量本地任务读为 `description: ''`，卡片在编辑前展示提示词第一句。
- 不传 `description` 的更新保持原值；提交的介绍会去掉首尾空白并限制在 200 字以内。
- 模型工具（`memory_task_list/create/update`）暴露并接受 `description`；安装与复制的任务保留该字段。
- 卡片可见的第二行是介绍；类型、维度与记忆类型仍可在卡片悬停提示与编辑器中查看。

## 测试

`packages/plus/bot-agent/tests/memory-tasks.spec.ts` 覆盖内置目录介绍、proactive 参考句子的提取、空白与长度校验以及旧记录默认空字符串。`memory-task-routes.spec.ts` 与 `memory-task-install.spec.ts` 覆盖新建/更新/复制/安装的往返、镜像持久化与恢复、模型工具对介绍的处理。`memory-tasks-panel.client.spec.tsx` 覆盖卡片介绍展示、提示词回落与摘要最后回落、编辑器预填/校验与搜索；`bot-detail.client.spec.tsx` 覆盖选择器摘要。
