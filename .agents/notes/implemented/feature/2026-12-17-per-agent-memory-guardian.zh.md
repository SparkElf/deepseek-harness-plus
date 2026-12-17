# Agent Note：每智能体记忆守护取代旧用户级守护

Status: implemented

[English](2026-12-17-per-agent-memory-guardian.md) | 中文

## Problem

记忆已按智能体隔离（`personal/<user>/agents/<agentId>/个人记忆图谱`），bot-agent 也为每个可见智能体 seed 了一条每日 `new_once` 守护自动化任务，通过 `target.create.agentId` 绑定智能体。knowledge-base 却仍在运行旧的单用户级守护：`setupGuardianSchedule` 创建一条用户级 `记忆守护会话` 任务，`guardian.json` 只记录一个用户守护，空闲、压缩和存储报错都投递到那里。每智能体守护会话既不被识别为守护会话，也收不到空闲、压缩、`memory_guardian_send` 或存储报错告警，旧用户记忆树也仍留在用户级路径。

## Decision

**退役用户级调度任务。**个人版启动不再创建、重定向、运行或置顶用户级守护调度任务，bot-agent 的每智能体守护任务成为唯一的守护自动化；团队版行为不变。

**用显式智能体绑定识别与路由。**每条守护调度任务的绑定智能体编号，首次交付前取 `target.create.agentId`，交付后取 Session 头部 `agentId`；`记忆守护会话` 标题只作为任务类型标记，不单独作为身份判据。knowledge-base 在启动（对 schedule 服务做有界重试）和 `schedule/changed` 时把这些绑定同步到 `<usersRoot>/<userId>/agents/<agentId>/guardian.json`，并在查找未命中时按节流懒刷新。`GuardianSessionStore` 的 `isGuardianSession` 与 `listSessionIds` 同时扫描旧用户文件和每智能体文件，使每智能体守护会话不会自触发、保留完整工具面并通过仅守护可写的门禁。`sendToGuardian` 接收源会话的 `header.agentId`：有智能体绑定的源会话解析其每智能体任务/绑定会话（尚未创建的 `new_once` 会话以同一预留 sessionId 创建），没有自身守护的智能体（隐藏的 proactive 常驻后台）在存在时路由到内置 `bot-super` 守护；只有没有 `agentId` 的源会话才告警并回退旧用户守护。空闲与压缩触发器在布置定时器时捕获源会话智能体编号，`memory_guardian_send` 读取 `exec.agent.session.header.agentId`，存储报错告警传递路由的可选 `agentId`；`onGuardianTurnEnd` 已接收结束守护会话头部的智能体编号，`memory_guardian_run` 已把调用者的智能体编号穿到 viewer。

**个人版启动一次性迁移旧记忆树。**knowledge-base 在启动时调用 `migrateLegacyPersonalMemoryToAgent({ apply: true, agentId: 'bot-super' })`。helper 先检查冲突再变更，把每个源目录复制备份到 `<actualRoot>/.memory/migration-backups/`，再移动 `个人记忆图谱` 与 `.graphs/personal-memory`；后一个 rename 失败会回滚已移动的目录；旧源已不存在时返回 `skip-missing` 且不新建备份。bot-agent 的启动补齐先确保内置 `bot-super` 的守护任务，再确保其他可见智能体。

## Alternatives considered

**继续把 guardian.json 当唯一权威并让调度任务跟随它。**否决：每智能体调度任务拥有创建、命名和投递；沿用旧方向会重复创建守护或覆盖任务目的地。

**只按标题匹配守护会话。**否决：智能体名字会改、标题可编辑；显式 `create.agentId` 或 Session 头部 `agentId` 才能不猜地确定归属。

**把没有自身守护的智能体都回退到旧用户守护。**否决：迁移后旧树已空，隐藏后台的记忆工作属于用户的 `bot-super` 主记忆所有者；旧回退只留给没有智能体绑定的会话。

## Consequences

- 每智能体守护会话与旧用户级回退都能识别；新建智能体会创建守护任务，下一次 schedule 变更无需重启即可同步其绑定。
- 旧用户级调度任务不再维护；存储里残留的旧任务不会自动删除，也不再驱动守护投递。
- 个人版启动自动执行带备份的记忆迁移；重复启动无操作，目标冲突只记日志，不覆盖任一棵树。

## Testing

`guardian-session.spec.ts` 覆盖每智能体绑定文件、每智能体路由、预留会话创建/复用、超级智能体回退与无 agentId 告警；`guardian-schedule-binding.spec.ts` 覆盖显式任务匹配、已交付会话头部解析、绑定同步幂等、旧调度退役、启动绑定同步与带备份的启动迁移；`memory-triggers.spec.ts`、`memory-guardian-tool.spec.ts` 与 `memory-agent-scope.spec.ts` 覆盖按 agentId 的触发路由、按 exec 上下文的工具路由与迁移备份/幂等；`bot-agent/tests/memory-guardian.spec.ts` 覆盖 `bot-super` 任务确保。

## Related

- [智能体记忆隔离](../../../../docs/design/agent-memory-isolation.zh.md) 与 session `agentId` 变更。
- [bot-agent 记忆守护自动化任务](../../../../packages/plus/bot-agent/README.zh.md#what-it-does)。
