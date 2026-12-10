# Agent Note: 精简会话导出剥离 assistant 源内的 provider replay state

Status: implemented

[English](2026-12-11-brief-export-replay-state-leak.md) | 中文

## Problem

精简导出模式（[#811 弹窗](../feature/2026-12-10-session-export-mode-picker.zh.md)）在选择弹窗承诺「仅用户消息与 AI 回复，不含工具调用与思考」，`briefSessionEvents` 置空内嵌 provider 流并把 assistant 内容过滤为 text/image/file 块。plus256 生产验收（plus-197，Qwen 4 Max Xhigh 真思考轮）发现过滤器漏掉的第二条思考载体：`assistant/message` 携带 `message.source.replayState`——adapter 私有的 replay 信封，其 `blocks` 含 `type: "reasoning"` 条目，`thinkingSignature` 内是 provider 的思考摘要。`briefSessionEvents` 原样 spread `...event.data.message`，于是精简 ZIP 在 `stream` 置空的同时泄漏了完整思考摘要。#811 验收 fixture 从未携带 `replayState`（`assistantEvent` 的 source 只有 provider/model），所有既有门禁都漏过了这条泄漏。

## Decision

把精简 assistant 源收敛为路由身份——`{ kind: 'model', provider, model }`——与 `LlmRuntime.forAdapter` 在历史路由属于其他 adapter 时已应用的剥离同一惯例。完整（默认）导出保持逐字节不变；只有精简模式重建 source。回归测试钉住带 reasoning 的 `replayState` fixture：精简剥离它（序列化日志无 `replayState`/`thinkingSignature`/思考文本）、完整逐字节保留、输入事件永不突变。

## Alternatives considered

**保留信封、只过滤 replayState 内的 reasoning 块。** 拒绝：`replayState` 是 opaque 的 adapter 私有状态（`unknown`）；选择性过滤会把逐 adapter 的信封知识烧进导出包，且仍会泄漏其他 adapter 携带的私有字段。

**保留 replayState 并把弹窗文案弱化为「不含工具事件」。** 拒绝：思考摘要正是弹窗承诺省略的「思考」；弱化文案等于把泄漏当特性发布。

## Consequences

精简导出的 assistant 消息只保留路由身份，因此精简日志是阅读产物、不能 replay provider 响应——完整导出仍是可 replay 的那一份。修复落在 base 包 `@deepseek-ai/dsh-session-log-export`，随 dsh base 发行列车发布；按 lead 的 plus256 处置决定，alpha.257 保持在产不二次重启，修复随下次 sourceBase 推进与 mirror 重建到达部署。

## Verification

`packages/session-query/session-log-export/tests/archive.host.spec.ts` 69/69 绿，含新增 `strips the provider replay state from brief assistant sources and keeps it in full`；同一测试对修复前源码跑失败（负对照已执行）。包 typecheck（`tsc-compat -b packages/session-query/session-log-export`）绿。生产证据：plus256 验收 brief.zip 逐字段 walk 定位 `data.message.source.replayState.blocks[0].type === 'reasoning'` 且 `thinkingSignature` 含思考摘要（`/root/.dsh/evidence/plus256-verify/`，内部）。
