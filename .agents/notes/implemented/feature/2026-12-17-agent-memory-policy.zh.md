# Agent Note：每智能体记忆任务与主动能力

状态：已实现

[English](2026-12-17-agent-memory-policy.md) | 中文

部分内容由 [记忆任务去掉触发频率](2026-12-18-memory-task-no-trigger.zh.md) 取代：记忆任务不带触发频率，调度由 proactive-agent 拥有。

## 问题

主动感知与记忆工作此前是全局配置（`proactive.enabled`、`enabledTasks` 与挂在单个常驻会话上的固定 `proactive:` 调度），而智能体已经有每智能体预设、记忆命名空间和预置守护任务。智能体无法选择自己运行哪些记忆任务，也无法在不影响其他智能体的情况下关闭主动感知。

## 决策

**把主动能力与记忆策略分开。** `Bot.memoryPolicy.proactive` 是每智能体主动感知开关；`Bot.memoryPolicy.taskIds` 绑定记忆任务。部署级 settings key `proactive.enabled` 保留为技能、主动工具、感知写入与感知召回的总闸。

**一套记忆任务模型加内置目录。** 记忆任务含 `id`、`name`、`kind`（`perception`/`extract`/`organize`）、`dims`（1–9）、`types`（五类语义类型）、`prompt`、`trigger`（`daily`/`weekly`/`interval`/`event`）、`enabled` 与 `builtin`。内置任务在包代码里，启动时写入 `memory_tasks` 存储域，API 只读；复制后生成用户任务。目录含 25 个 proactive-agent 任务、30 分钟心跳、记忆抽取与记忆守护。

**记忆任务拥有自动化任务。** 绑定可调度任务时确保一条 `new_once` 自动化任务，标题为 `记忆任务:<taskId> · <智能体名>`，创建参数带 `{ cwd, agentId }`。启动与策略同步复用已有任务且不覆盖其提示词；编辑记忆任务会把 prompt 与时间同步到绑定的自动化任务；取消绑定只暂停；删除任务会从所有智能体解绑并删除其自动化。旧 `记忆守护会话` 任务按 `memory-guardian` 复用。启动时一次性暂停旧全局 `proactive:` 调度。

**默认值与原有行为一致。** 超级助手与新建空白智能体默认 `proactive: true` 且 `[memory-guardian, proactive-heartbeat, proactive-14, proactive-a1, proactive-a2, proactive-b1]`。

**主动工作按智能体运行。** 每个智能体绑定的主动任务都在其绑定会话里运行，所以 `memory_record(dim=1..9)` 写到 `<personalScope>/agents/<agentId>/个人记忆图谱/主动感知/0N-*`。bot-agent 提供可选 `botAgent` 服务暴露 `memoryPolicyFor(agentId)`；knowledge-base 与 proactive-agent 读取它做每智能体门控，缺席时回退全局 settings。挂载 `botAgent` 时 proactive-agent 跳过旧全局调度同步。

## 备选方案

**保留 proactive-agent 固定调度集合，只加每智能体开关。** 否决：任务仍共用一个常驻会话和用户级记忆范围，且两套调度会相互竞争。

**把记忆任务存进 `agents` 域。** 否决：该域是整单元布局；独立的记忆任务写入归自己的域。

## 后果

- `event` 触发的任务是可绑定的目录条目，但没有调度自动化。
- 用户直接改自动化任务提示词可经受启动与策略同步，但之后编辑源记忆任务会用任务 prompt 覆盖它。
- 全局 settings 开关不再暂停每智能体自动化；它只门控技能、主动工具、感知写入与感知召回。
- proactive-agent 的代码兜底轮摘要仍只追踪旧常驻会话 id；每智能体心跳会话依靠模型自己写 summary。

## 测试

`bot-agent` 单测覆盖内置目录、校验、标题与时间映射、同步、暂停/解绑/删除清理、存储默认值、记忆任务路由、记忆任务页签和详情页策略控件。`proactive-agent` 测试覆盖每智能体模式与工具门控。`knowledge-base` 感知测试覆盖通过宿主回调的每智能体门控。
