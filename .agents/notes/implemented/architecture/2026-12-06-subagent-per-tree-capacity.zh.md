# Agent Note: Bound one subagent tree's capacity without touching the others

Status: implemented

[English](2026-12-06-subagent-per-tree-capacity.md) | 中文

## Problem

subagent 服务用一个全局 volatile `maxActiveSubagents` 值（默认 `8`）约束所有 subagent 树。宿主插件若要给自己的后台树更紧的上限，没有按树的 API。knowledge-base 记忆守护（用户设置 `guardianMaxSubagents`，默认 `4`）于是通过 cosmokit volatile 写符号把自己的值写进全局配置，守护的 `4` 就成了每个普通会话的准入上限：第五个子代理以 `ACTIVATION_LIMIT_REACHED`（`active child limit: 4`）被拒，而配置默认值仍是 `8`。一个全局值表达不了两种树策略，插件写另一个服务的 volatile 配置也绕过了该服务对自身状态的所有权。

## Decision

容量按树管理，覆写由 activation manager 显式持有：

- `SubagentManager` 持有 `treeCapacities`，一个以持久根 session id 为键的 `Map<SessionId, number>`。`setTreeCapacity(rootSessionId, limit)` 存入正安全整数；`undefined` 撤回条目。不是正安全整数的上限抛出带新 `INVALID_CAPACITY` 码的 `SubagentError`。
- 准入（`materialize`）按树的有效上限预留名额——覆写值，否则配置默认 getter——`capacityOf(caller)` 对调用方所在根报告同一有效上限。把任一值调到低于已占用数时，驻留子代理继续运行、后续准入被拒，语义不变。
- `SubagentRuntime.setTreeCapacity(rootSessionId, limit)` 是公开服务面；它要求已绑定的 manager（无 agents 服务时 `CONTINUATION_UNAVAILABLE`）。
- 以持久 session id 为键，宿主可以在根 Agent 存在之前约束一棵已知的树，并让约束跨冷恢复保留，创建与恢复路径都无需重新施加的钩子。
- knowledge-base 插件在 `setupGuardianSchedule` 内解析出 session id 之后，用守护 schedule 的 session id 调用该 API。守护并发只约束守护树；普通树沿用 `maxActiveSubagents`。`guardianMaxSubagents` 设置语义（整数 `1–8`，默认 `4`）不变。

## Alternatives considered

**调高或恢复全局值。** 把全局默认在所有树设为 `8` 会让守护失去约束；在守护 setup 后恢复全局值会与其他树的并发准入竞争，而且仍然对所有树只表达一种策略。

**以存活根 Agent 为键的覆写（`WeakMap<Agent, number>`）。** 与 `rootPools` 的保留模式一致，但守护根 Agent 在 schedule setup 运行时尚不存在（`new_once` 之后才创建会话），且 WeakMap 条目随 Agent 在每次冷恢复时消失，迫使每条守护创建与恢复路径都挂重新施加的钩子。持久 id 键一次施加、跨恢复保留。

**保留插件的 volatile 写并按树限定。** volatile 配置引用是一个全局数字，没有可按树限定的维度。通过 `Symbol.for('cosmokit.volatile.write')` 写入还触碰了另一个服务的私有提交机制，共享状态所有权规则禁止这样做。

**按树的用户设置分节。** 没有持久树注册表可作为设置的键，而当前唯一消费者是已经知道自己树 session id 的宿主插件。运行时服务方法是更小的表面。

## Consequences

普通会话按配置默认值（`8`）准入；守护树按用户的 `guardianMaxSubagents` 准入。覆写映射是 manager 持有的进程内状态，保留到被撤回为止，每棵被显式约束的树一个条目。面向模型的委派指导文本仍引用 `ctx.subagents.maxActiveSubagents`，因为指导渲染拿不到调用方 Agent；受约束树的模型从 `ACTIVATION_LIMIT_REACHED` 消息得知有效上限，`list_agents` 通过 `capacityOf` 报告有效上限。让指导文本按树呈现需要把调用方穿过 tools/system-prompt 接缝，暂缓。

## Testing

`packages/subagent/subagent/tests/tree-capacity.spec.ts` 钉住：同一 manager 内守护树限 `4` 而普通树准入 `8`；成员可见的有效上限；在根 Agent 存在之前施加的覆写；撤回恢复默认值；覆写优先于配置默认编辑；调低到低于已占用数时驻留子代理存活；非法值抛 `INVALID_CAPACITY` 且原上限不变。插件的 `guardian-subagent-limit.spec.ts` 钉住按树调用、非法上限拒绝、服务缺失/旧版的容忍，以及证明全局 volatile 配置从未被写的负对照。

## Related

- [Subagent capability seam](../feature/2026-06-21-subagent-capability-seam.zh.md) — 本方法所属的服务/提供者/消费者拆分。
