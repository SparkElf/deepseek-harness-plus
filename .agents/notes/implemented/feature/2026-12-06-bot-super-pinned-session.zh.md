# Agent Note：内置超级助手独占一个置顶会话

Status: implemented

[English](2026-12-06-bot-super-pinned-session.md) | 中文

## Problem

内置超级助手此前只是一条 bot 记录加一个 agent preset：要和它对话，必须手动新建会话并选中该 preset。而记忆守护会话拥有一个常驻置顶的专属会话。产品希望超级助手同样触手可及——boot 时它自己的会话已存在、置顶在会话列表顶部，并向用户发送一次记忆个性化的问候；重启不再重复问候，用户自建的 bot 也不自动建会话。

## Decision

**激活期 setup，沿用守护会话的 boot 时序。**`apply` 在 preset 注册后启动延迟（3 s）、有限重试（15 × 2 s）的 setup，因为激活时 `schedule`/`workspaceRegistry` 可能尚未 committed。顺序重试链是唯一写者；effect disposer 停止它。`super-session.ts` 以结构化 `SuperSessionHost` 承载规则；`ensureSuperSession` 用活 context 实现该 seam，且只读 `BUILTIN_BOT_ID`，自建 bot 永不建会话。

**创建载体是 schedule `new_once` 任务。**标题为 bot 名，prompt 为问候指令，timing 为 `after` 一年，`create` 携带 `{cwd: 首个已注册 workspace 路径, agentPreset: bot-super}`。schedule 服务原生创建绑定 preset 的会话、按该 cwd 归组 workspace、以任务标题命名会话，并把 prompt 作为日志化的 schedule 来源用户消息投递。投递后立即删除任务，其自身的定时 occurrence 永不触发；一年延迟只是让残留任务（删除失败、崩溃）在下次 setup 移除它之前不会提前投递。

创建 cwd 规则由[稳定 workspace cwd 笔记](2026-12-07-bot-super-stable-workspace-cwd.zh.md)取代：cwd 是稳定的部署锚点，永不取显示顺序首位。

**问候由模型执行、记忆优先。**prompt 指示 agent 先用 `memory_search` 召回用户称呼与偏好（自身画像已设称呼时优先），问候一次且包含称呼，无记忆时用默认友好问候，之后绝不重复问候。host 不读记忆存储。

**持久标记是 agents 域的 global 槽** `{sessionId, greetedAt, createdAt, updatedAt}`，版本 1 下的增量添加。setup 仅在会话不存在时投递：标记 + 存活/已存且未归档会话 → 只做置顶维护；标记丢失时按标题认领残留创建任务（已投递的 `session` target 直接认领不再问候，预留的 `new_once` target 运行一次）；标记会话已死或已归档则重建并移除其残留任务。标记先于任务删除写入，删除失败留下的是可认领任务而非无主会话。`run` 未被接纳时先抛错再写标记，重试会重跑同一任务。

**置顶经 `workspaceRegistry.pinSession`**，带有限重试（8 × 2 s）等待新会话的持久化跟上。已归档会话不做处理：置顶与归档互斥。标记会话自身的归档尊重规则已由[归档保护笔记](2026-12-06-bot-super-archive-guard.zh.md)取代：已归档标记在 boot 重建，存活标记的直接归档被拒绝。

## Alternatives considered

**像守护会话的每日 dream 任务一样保留 schedule 任务作为持久身份。**否决：超级助手没有周期性工作。暂停或远未来任务会堆在自动化页，恢复它还会重投问候。标记才是身份；任务只是投递后即删的脚手架。

**经 `agentLoop.createAgent` + `followup` 直接建会话，即守护会话的投递 seam。**否决：`createAgent` 不接受 `agentPreset`；preset 绑定、workspace 归组、命名与日志化投递都得重新实现。schedule `new_once` 路径已经拥有整套创建合同。

**host 侧读记忆存储拼问候。**否决：记忆召回是 agent 的工具面（`memory_search`）；host 读取会复制召回路径，并把可能过时的称呼固化进持久消息。prompt 让问候在投递时记忆优先。

## Consequences

**助手即刻在场。**每部署一个置顶会话，每个会话恰好问候一次；重启只做置顶维护。用户删除的会话在下次 boot 重建（缺则建）；已归档标记会话自[归档保护笔记](2026-12-06-bot-super-archive-guard.zh.md)取代归档尊重后同样重建。

**agents 域新增 global 槽。**未携带它的存量单元读到初始值；旧版读取方在下次写入时保留已存 global，因此版本 1 下的添加双向安全。

**问候质量取决于模型执行 prompt。**投递本身持久且日志化；召回与措辞是 agent 的回合，与任何定时指令相同。

## Testing

`super-session.spec.ts` 在结构化 host 上钉住 setup 规则（创建/问候/标记/删任务/置顶、残留认领、死会话与已归档标记重建、置顶重试与耗尽、未接纳投递），并在真实组成上钉住（标记持久于 agents 域、第二次 setup 幂等、预置标记 boot、自建 bot 边界、服务缺失、dispose 停止延迟链）。
