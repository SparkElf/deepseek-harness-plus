# 智能体记忆策略与记忆任务

[English](agent-memory-policy.md) | 中文

- 日期：2026-12-17（Asia/Shanghai）。
- 状态：设计（本次改动已实现）。
- 背景：智能体（bot）已有身份、范围、自身画像、按智能体隔离的记忆命名空间和每日记忆守护任务；主动感知与记忆工作仍通过全局 `proactive.enabled`、`enabledTasks` 与固定的 `proactive:` 调度配置，智能体无法选择自己运行哪些记忆工作。

## 问题

1. 主动能力与智能体执行的记忆工作不是每智能体设置。
2. proactive-agent 的调度集合固定且全局挂在一个常驻会话上，任务产出没有按智能体隔离。
3. 记忆工作（守护、抽取、主动感知）没有共享的任务模型：守护提示词藏在预置自动化任务里，主动任务藏在 proactive-agent 包里。

## 设计

### 两个概念：主动能力与记忆策略

- **主动能力**是每智能体开关（`Bot.memoryPolicy.proactive`），管主动感知：主动观察、线索与提醒。关闭后暂停该智能体的主动感知自动化任务、拒绝 `memory_record(dim)` 感知写入、并在该智能体召回中排除感知条目；整理与抽取任务照常运行。
- **记忆策略**是每智能体绑定的记忆任务列表（`Bot.memoryPolicy.taskIds`）。记忆任务分内置（只读）与用户任务（可编辑）；用户复制内置任务后修改。
- 部署级 settings key `proactive.enabled` 仍是主动技能、主动工具、感知写入与感知召回的总闸；总闸开启时以每智能体开关为准。

### 记忆任务数据模型

记忆任务包含以下字段：

| 字段 | 含义 |
| --- | --- |
| `id` | 稳定标识；内置编号（`memory-guardian`、`memory-extract`、`proactive-heartbeat`、`proactive-14`、`proactive-a1` 等）或用户任务的 `task-<hex>` |
| `name` | 显示名称 |
| `kind` | `perception`（主动感知观察）、`extract`（记忆抽取）或 `organize`（整理） |
| `dims` | `perception` 任务的感知维度 1–9；其他类型为空 |
| `types` | `extract`/`organize` 任务的语义记忆类型（`preference`、`lesson`、`fact`、`episodic`、`sop`）；其他类型为空 |
| `prompt` | 模型提示词；自动化任务以它作为 prompt |
| `trigger` | `daily`（`HH:MM`）、`weekly`（ISO 星期 1–7 加 `HH:MM`）、`interval`（分钟）或 `event`（事件名）；墙钟时间均为 `Asia/Shanghai` |
| `enabled` | 任务级开关；关闭后仍保留绑定，但其自动化任务暂停 |
| `builtin` | 内置任务由包拥有，只读 |
| `createdAt`、`updatedAt` | 持久化时间戳 |

主动感知任务至少选一个 1–9 维度且不能带记忆类型；抽取与整理任务至少选五类记忆类型之一且不能带维度。触发字段在新建与更新时校验。

### 内置记忆任务

包内置目录共 28 个任务：proactive-agent 的 25 个任务（`proactive-01`–`proactive-17`、`proactive-22`–`proactive-26`、`proactive-a1`、`proactive-a2`、`proactive-b1`）、30 分钟主动感知心跳（`proactive-heartbeat`）、记忆抽取任务（`memory-extract`）以及每日记忆守护整理任务（`memory-guardian`）。定时主动任务的提示词与旧 `PROACTIVE_SCHEDULES` 的一句话一致；其余任务提示模型加载 `proactive-agent` 技能与对应任务参考。内置目录在启动时写入 `memory_tasks` 存储域，并在每次启动按包内目录刷新；用户任务不受影响。

### 每智能体绑定与自动化任务同步

- 新建或更新智能体时同步其绑定的可调度任务：每个带 `daily`、`weekly` 或 `interval` 触发的绑定任务确保一条 DSH 自动化任务，标题为 `记忆任务:<taskId> · <智能体名>`，`new_once` 模式且创建参数带 `{ cwd, agentId }`。提示词取记忆任务 prompt，时间映射为 `daily`/`weekly`/`every`。
- `event` 触发的任务记录为已绑定的 `eventDriven` 任务，不创建调度自动化；其运行钩子在调度服务之外。
- 自动化任务按稳定标题前缀加智能体绑定查找（首次交付前看 `target.create.agentId`，交付后看会话 header `agentId`）。旧标题 `记忆守护会话` 归 `memory-guardian` 复用；启动与策略同步不覆盖已有自动化任务的提示词。
- 编辑用户记忆任务时，把新的 prompt 与时间同步到每个绑定该任务的智能体的已有自动化任务。
- 取消绑定只暂停自动化任务，不删除用户数据。删除记忆任务会从所有智能体解绑并删除派生自动化任务。删除智能体会暂停它的自动化任务。
- 启动同步时一次性暂停旧全局 `proactive:` 调度，避免与每智能体自动化重复触发。
- 隐藏智能体（主动后台常驻）不参与策略同步。

### 默认策略

内置超级助手与新建的空白自进化智能体使用同一份可修改默认策略：`proactive: true` 且 `taskIds: [memory-guardian, proactive-heartbeat, proactive-14, proactive-a1, proactive-a2, proactive-b1]`，对应原有默认行为（每日守护、30 分钟心跳以及 A1/A2/B1/14 主动任务）。未存 `memoryPolicy` 的旧记录读同一默认；显式空列表或 `proactive: false` 会被保留。

### 主动执行与记忆命名空间

绑定主动任务的每个智能体各自运行心跳与任务自动化，每次都在 header 带该智能体 `agentId` 的会话里执行。记忆工具从 `SessionHeader.agentId` 取范围，所以 `memory_record(dim=1..9)` 观察落在 `<personalScope>/agents/<agentId>/个人记忆图谱/主动感知/0N-*` 该智能体自己的命名空间。知识库与 proactive-agent 通过可选 `botAgent` 服务（`memoryPolicyFor(agentId)`）读取每智能体开关，服务或智能体策略缺席时回退全局 `proactive.enabled`。挂载 `botAgent` 时 proactive-agent 跳过旧全局调度同步。

## 非目标与当前限制

- `event` 触发的记忆任务不创建调度自动化。
- 会话内主动任务（5、24、25、26）仍是模型侧技能行为，只是目录条目，没有调度。
- proactive-agent 账本目录仍按用户（`<usersRoot>/<userId>/proactive-agent`）；隔离在记忆命名空间与任务绑定上。
- proactive-agent 的代码兜底轮摘要仍只追踪旧常驻会话 id；每智能体心跳会话依靠模型自己写 summary。
- 全局 settings 开关不再暂停每智能体记忆任务自动化，只门控技能、主动工具、感知写入与感知召回；每智能体 `memoryPolicy.proactive` 控制该智能体的主动自动化。

## 实现落点

- `packages/plus/bot-agent`：智能体实体新增 `memoryPolicy`、`memory_tasks` 存储域、内置记忆任务目录、`/bot-agent/api` 下的记忆任务 CRUD/复制路由、启动与策略同步到调度自动化、`botAgent` 策略服务、第三个「记忆任务」页签以及智能体详情页的记忆策略控件。
- `downstream/packages/plugins/proactive-agent`：主动工具按每智能体开关门控、`botAgent` 缺席时保留旧调度回退、每智能体模式下暂停旧 `proactive:` 调度。
- `downstream/packages/plugins/knowledge-base`：`memory_record(dim)` 写入与感知召回按每智能体主动开关门控，并保留全局 settings 回退。

## 验证

- `packages/plus/bot-agent/tests/memory-tasks.spec.ts`：目录、校验、标题与时间映射、同步、清理和存储默认值。
- `packages/plus/bot-agent/tests/memory-task-routes.spec.ts`：记忆任务 CRUD、内置只读、复制、同步、解绑与清理路由。
- `packages/plus/bot-agent/tests/memory-tasks-panel.client.spec.tsx` 与 `bot-detail.client.spec.tsx`：记忆任务页签与策略控件。
- `downstream/packages/plugins/proactive-agent/tests/plugin.spec.ts`：每智能体模式与工具门控。
- `downstream/packages/plugins/knowledge-base/tests/memory-perception.spec.ts`：每智能体感知门控。
