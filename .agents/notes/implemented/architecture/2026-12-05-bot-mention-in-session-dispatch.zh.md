# Agent Note: `@bot` dispatches a subagent inside the current session

Status: implemented

[English](2026-12-05-bot-mention-in-session-dispatch.md) | 中文

## Problem

[bot 策略与显式派单](2026-12-04-bot-agent-p1c-policy-mention.zh.md)  shipped 的显式 `@bot` 派单把消息经 `uiWorkspace.connectWorkspace` 路由到 bot preset 下的会话——工作区可复用的空白会话或新建会话——再 prompt 并打开它。在已有对话里提及 bot 的用户被拽出当前会话、进入一个独立会话（实测表现为新开的「身份确认」会话），丢失了提及本想利用的对话上下文。提及应当派活，而非导航。

## Decision

**claim 的 submit 在当前会话的活代理下派一个受管子代理。** host 路由族新增 `dispatch` 方法：查 bot，用 `ctx.agents.get(sessionId)` 取精确活父代理，调 `ctx.subagents.startActivation`，带 bot 的 preset（`agentPreset: bot.id`）、`delivery: 'parent'`、配置的 provider（`dispatchProvider`，默认 `spawn`——与 subagent 工具同一本地后端）以及 `resolveMaxDepth` 的深度策略。这与 subagent 工具执行的是同一种派单，只是少了模型回合：子代理进入父会话的子代理目录（`subagent/catalog` 事件），运行 bot 的人设与策略，结算结果通知父会话。浏览器半区用 `ctx.sessions.scopeOf(actx)` 调该路由并留在当前会话；不打开、不导航。

**子代理服务按可选读取。** `ctx.get('subagents')` 让 bot CRUD 独立于派单平面；没有它的部署在 dispatch 上应答 503。无活代理的会话应答 409，未知 bot 404，空任务在浏览器侧调用前即拒绝。

**bot 头像跟随子代理。** 子会话 header 记录 `agentPreset`，现有目录行头像 seat 即在子代理活动 badge 旁画出 bot 头像，无需新注册。

## Alternatives considered

**给当前会话 prompt 一条派单指令，让模型自己调 subagent 工具。** 否决：派单将依赖模型选择去委托，消耗一个回合，且可能直接作答而非派给指定 bot；host 路由使派单确定。

**保留新会话跳转，但 preset 匹配时复用当前会话。** 否决：preset 不匹配才是常见情形（用户在对话中提及另一个 bot），而运行中会话换 preset 本就被 host 拒绝；该跳转无法做到留在会话内。

**经新的子代理客户端服务在客户端 spawn。** 否决：子代理能力没有浏览器 spawn 面，为单一调用方新增会撑大客户端契约；bot 自己的同源路由族已承载其浏览器-host 流量。

## Consequences

**提及派活而不离开对话。** 用户留在会话内；子代理带着 bot 头像出现在子代理目录，父会话收到可转述的结算通知。派单会话的转录记录目录子代理；任务文本本身在子代理的 prompt 里，因此父会话模型看到的是结算摘要而非原始措辞。

**派单继承派单策略。** 深度限制与 provider 能力与工具派单完全一致；来自深层子代理的提及可能被深度策略拒绝，以路由错误信息呈现。

**p1c 的派单段落被取代。** 其策略生效决策仍然当前；它描述的显式派单机制由本 note 取代，并在那里交叉链接。

## Testing

`routes.spec.ts` 经真实组成钉住路由契约：未知 bot 404、缺子代理服务 503、无活父代理 409、成功路径把精确活父代理、bot preset、parent delivery 与任务文本传给 `startActivation`。`preset-seat-avatar` 与 mention source 规格覆盖浏览器面。