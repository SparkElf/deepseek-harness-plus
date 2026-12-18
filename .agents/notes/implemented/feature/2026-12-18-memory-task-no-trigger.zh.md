# Agent Note：记忆任务去掉触发频率

状态：已实现

[English](2026-12-18-memory-task-no-trigger.md) | 中文

## 问题

记忆任务自带 `trigger`（`daily`/`weekly`/`interval`/`event`），bot-agent 会把每个绑定的可调度任务同步成一条独立的 `记忆任务:<taskId> · <智能体名>` 自动化任务。这与 proactive-agent 的常驻心跳和 `proactive:` 调度重复，还在记忆任务编辑器和卡片里暴露调度字段，让记忆任务看起来像调度条目而不是可复用指令集。

## 决策

**记忆任务是技能式指令集。** `MemoryTaskWire`、`MemoryTaskDraftWire`、校验、归一化、存储 schema、工具参数与编辑器都不再包含 `trigger`。存量记录或镜像文件里残留的 `trigger` 在读取时容忍并剥离。内置主动感知心跳改名为「主动感知心跳」，不再带调度措辞。

**proactive-agent 仍是触发来源。** 即使挂载了 bot-agent 的 `botAgent` 服务，proactive-agent 的常驻心跳和 `proactive:` schedule 集合也照常保持生效与同步。记忆任务的新建、编辑与绑定不再创建每任务自动化任务。

**旧每任务自动化只暂停不删除。** 启动与策略同步会暂停绑定到该智能体的活跃 `记忆任务:<taskId> · <智能体名>` 自动化；删除记忆任务时删除对应旧自动化；删除智能体时暂停其旧自动化。标题以 `记忆守护会话` 开头的任务与 proactive-agent 的 `proactive:` 调度不受影响。

**记忆任务卡片照技能中心样式。** 记忆任务库使用单列技能中心行：每类图标、标题、一行 `description` 一句话介绍（为空时回落提示词第一句；类型/维度留在卡片悬停提示）、启用开关与「…」菜单，市场安装按钮位于行尾。编辑器不含触发字段。

本变更取代 [每智能体记忆任务与主动能力](2026-12-17-agent-memory-policy.zh.md) 中的触发模型和每任务自动化归属。

## 考虑过的替代方案

**保留可选的每任务触发元数据。** 否决：用户明确要求记忆任务是技能式指令集、不带调度字段；可选触发只会保留两套竞争调度来源。

**把所有绑定任务交给记忆守护自动化执行。** 否决：proactive-agent 已拥有常驻心跳、`proactive:` rrule 调度与 25 个任务目录；在守护任务里再建调度会重现本次要移除的重复。

**立即删除旧每任务自动化。** 否决：暂停可保留投递历史与用户编辑；删除只用于明确删除的记忆任务。

## 后果

- 存量记忆任务记录与镜像 JSON 文件保持可读；其 `trigger` 会被忽略并在下次写入时丢弃。
- 绑定任务只更新 `Bot.memoryPolicy.taskIds`；`enabled` 开关决定该任务是否执行。
- 旧的 `记忆任务:` 自动化在下一次启动或策略同步后停止触发；`proactive:` 调度继续由 proactive-agent 管理。
- 记忆任务界面只显示一行摘要，不再显示触发文案或整段提示词。

## 测试

`packages/plus/bot-agent/tests/memory-tasks.spec.ts` 覆盖目录、校验、退役 `trigger` 剥离与旧自动化清理；`memory-task-routes.spec.ts` 覆盖 CRUD、复制、启动清理与不碰 proactive 调度；`memory-tasks-panel.client.spec.tsx` 覆盖技能中心式行、编辑器与市场安装；`downstream/packages/plugins/proactive-agent/tests/plugin.spec.ts` 覆盖挂载 `botAgent` 时的主动调度同步。