# 智能体记忆策略与记忆任务

[English](agent-memory-policy.md) | 中文

- 日期：2026-12-18（Asia/Shanghai）。
- 状态：设计（本次改动已实现）。
- 背景：智能体（bot）已有按智能体隔离的预设、记忆命名空间、自身画像与记忆守护自动化；记忆工作还需要按智能体绑定任务。此前给记忆任务加了触发频率并按任务建调度自动化，与 proactive-agent 的常驻心跳和 `proactive:` 调度重复。记忆任务是技能式指令集：不带触发频率，proactive-agent 的心跳与调度是唯一触发来源。

## 问题

1. 主动能力与智能体执行的记忆工作不是每智能体设置。
2. 为每个记忆任务设置触发方式与自动化任务，重复了 proactive-agent 的常驻心跳与固定 `proactive:` 调度，也让任务模型和编辑器暴露了用户并不需要的调度字段。
3. 记忆工作（守护、抽取、主动感知）没有共享任务模型：守护提示词藏在预置自动化任务里，主动任务藏在 proactive-agent 包里。

## 设计

### 两个概念：主动能力与记忆策略

- **主动能力**是每智能体开关（`Bot.memoryPolicy.proactive`），管主动感知：主动观察、线索与提醒。关闭后拒绝 `memory_record(dim)` 感知写入、并在该智能体召回中排除感知条目；整理与抽取任务照常运行。
- **记忆策略**是每智能体绑定的记忆任务列表（`Bot.memoryPolicy.taskIds`）。记忆任务分内置（只读）与用户任务（可编辑）；用户复制内置任务后修改。
- 部署级 settings key `proactive.enabled` 仍是主动技能、主动工具、感知写入与感知召回的总闸；总闸开启时以每智能体开关为准。

### 记忆任务数据模型

记忆任务是技能式指令集，包含以下字段：

| 字段 | 含义 |
| --- | --- |
| `id` | 稳定标识；内置编号（`memory-guardian`、`memory-extract`、`proactive-heartbeat`、`proactive-14`、`proactive-a1` 等）或用户任务的 `task-<hex>` |
| `name` | 显示名称 |
| `kind` | `perception`（主动感知观察）、`extract`（记忆抽取）或 `organize`（整理） |
| `dims` | `perception` 任务的感知维度 1–9；其他类型为空 |
| `types` | `extract`/`organize` 任务的语义记忆类型（`preference`、`lesson`、`fact`、`episodic`、`sop`）；其他类型为空 |
| `prompt` | 模型指令；技能式任务文本 |
| `enabled` | 任务级开关；关闭后仍保留绑定，但该任务不执行 |
| `builtin` | 内置任务由包拥有，只读 |
| `createdAt`、`updatedAt` | 持久化时间戳 |

没有 `trigger` 字段：记忆任务不带调度或触发频率；存量记录与镜像文件里残留的 `trigger` 在读取时被剥离。主动感知任务至少选一个 1–9 维度且不能带记忆类型；抽取与整理任务至少选五类记忆类型之一且不能带维度。

### 内置记忆任务

包内置目录共 28 个任务：proactive-agent 的 25 个任务（`proactive-01`–`proactive-17`、`proactive-22`–`proactive-26`、`proactive-a1`、`proactive-a2`、`proactive-b1`）、主动感知心跳（`proactive-heartbeat`）、记忆抽取任务（`memory-extract`）以及记忆守护整理任务（`memory-guardian`）。主动任务提示词与 proactive-agent 的任务参考一致；其余任务提示模型加载对应技能与任务参考。内置目录在启动时写入 `memory_tasks` 存储域，并在每次启动按包内目录刷新；用户任务不受影响。

### 每智能体绑定与旧自动化清理

- 新建或更新智能体时更新其 `memoryPolicy` 绑定；记忆任务不创建自己的调度自动化任务。
- proactive-agent 的常驻心跳与 `proactive:` schedule 集合（`heartbeat`、`digest`、`friction`、`idle-planner`、`A2`）保持为触发来源，挂载 bot-agent 的 `botAgent` 服务时也一样。
- 历史版本为每个绑定任务创建一条 `记忆任务:<taskId> · <智能体名>` 自动化任务；启动与策略同步会暂停这些旧每任务自动化（不删除历史数据），删除记忆任务时会清理对应旧自动化。
- 标题为 `记忆守护会话` 的守护任务与 proactive-agent 的 `proactive:` 调度不在本清理范围内。
- 取消绑定只解除引用，不删除用户数据。删除智能体会暂停它的旧每任务自动化任务。
- 隐藏智能体（主动后台常驻）不参与策略同步。

### 默认策略

内置超级助手与新建的空白自进化智能体使用同一份可修改默认策略：`proactive: true` 且 `taskIds: [memory-guardian, proactive-heartbeat, proactive-14, proactive-a1, proactive-a2, proactive-b1]`，对应原有默认行为（记忆守护、主动感知心跳以及 A1/A2/B1/14 主动任务）。未存 `memoryPolicy` 的旧记录读同一默认；显式空列表或 `proactive: false` 会被保留。

### 主动执行与记忆命名空间

主动执行走 proactive-agent 的常驻心跳会话与 `proactive:` 调度；记忆工具从 `SessionHeader.agentId` 取范围，所以 `memory_record(dim=1..9)` 观察落在 `<personalScope>/agents/<agentId>/个人记忆图谱/主动感知/0N-*` 该智能体自己的命名空间。知识库与 proactive-agent 通过可选 `botAgent` 服务（`memoryPolicyFor(agentId)`）读取每智能体开关，服务或智能体策略缺席时回退全局 `proactive.enabled`。

## 非目标与当前限制

- 记忆任务不带触发频率或调度；会话内主动任务（5、24、25、26）仍是模型侧技能行为。
- proactive-agent 账本目录仍按用户（`<usersRoot>/<userId>/proactive-agent`）；隔离在记忆命名空间与任务绑定上。
- proactive-agent 的代码兜底轮摘要追踪常驻会话 id。
- 全局 settings 开关关闭时暂停全部 proactive-agent 的 `proactive:` 调度（含 30 分钟巡检心跳）、停用 proactive-agent 技能、停止主动工具、感知写入与感知召回；普通记忆与记忆守护不受影响。

## 实现落点

- `packages/plus/bot-agent`：智能体实体新增 `memoryPolicy`、`memory_tasks` 存储域（读取时剥离退役 `trigger`）、内置记忆任务目录、`/bot-agent/api` 下的记忆任务 CRUD/复制/安装路由、旧每任务自动化清理、`botAgent` 策略服务、记忆任务行式界面与编辑器以及智能体详情页的记忆策略控件。
- `downstream/packages/plugins/proactive-agent`：挂载 `botAgent` 时仍由常驻心跳与 `proactive:` 调度同步作为触发来源；每智能体开关门控主动工具与写入。
- `downstream/packages/plugins/knowledge-base`：`memory_record(dim)` 写入与感知召回按每智能体主动开关门控，并保留全局 settings 回退。

## 验证

- `packages/plus/bot-agent/tests/memory-tasks.spec.ts`：目录、校验、退役 `trigger` 剥离、旧自动化清理和存储默认值。
- `packages/plus/bot-agent/tests/memory-task-routes.spec.ts`：记忆任务 CRUD、内置只读、复制、旧自动化清理与启动同步路由。
- `packages/plus/bot-agent/tests/memory-tasks-panel.client.spec.tsx` 与 `bot-detail.client.spec.tsx`：记忆任务页签、技能中心式行、编辑器与策略控件。
- `downstream/packages/plugins/proactive-agent/tests/plugin.spec.ts`：挂载 `botAgent` 时的主动调度同步与工具门控。
- `downstream/packages/plugins/knowledge-base/tests/memory-perception.spec.ts`：每智能体感知门控。