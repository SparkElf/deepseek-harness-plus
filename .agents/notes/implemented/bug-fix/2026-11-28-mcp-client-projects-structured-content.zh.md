# Agent Note: MCP client 把 structuredContent 投影给模型

Status: implemented

[English](2026-11-28-mcp-client-projects-structured-content.md) | 中文

## Problem

不少 MCP 服务器在 `content` 里只回一句人类可读的摘要，把调用方真正需要的标识符放在 `structuredContent` 里。computer-use 驱动是最直接的例子：`get_browser_state` 在 `content` 里只回 `bound target <id> with 12 tab(s)`，而会话作用域的 `tab_id` 与页面 ref 只存在于 `structuredContent`；`get_window_state` 则把 `element_token` 放在那里。`createOutput().render()` 只投影 `extractText(result.content)`，于是模型即使照着工具自己的说明去做，也拿不到工具刚刚返回的标识符。上游讨论 [#7788](https://github.com/deepseek-ai/deepseek-harness/discussions/7788) 与 [#8240](https://github.com/deepseek-ai/deepseek-harness/discussions/8240) 记录了同一个缺口；#8240 的“仅在 content 为空时回退”覆盖不到这里，因为摘要让 `content` 非空。

## Decision

`createOutput().render()` 保留现有的 content 投影，并在规范结果携带 `structuredContent` 时，把它序列化为一个 JSON 文本块追加在后面。序列化后超过 64,000 字符的负载会被替换为一条有界省略诊断，写明工具名与该上限。规范值、程序化调用方与 PTC 调用方都不变：只有面向模型的普通投影多了这段结构化负载或它的诊断。

## Alternatives considered

**仅在 `content` 为空时回退（#8240）。** 拒绝，因为只有摘要的 `content` 非空，computer-use 的 tab 与元素标识符仍会被藏住。

**用结构化 JSON 取代 content 投影。** 拒绝，因为会丢掉服务器的人类可读摘要，也破坏既有的图片顺序保证。

**不设体积上限地投影。** 拒绝，因为一份超大的 `structuredContent` 会淹没对话；上限让单次结果的成本可预期。

## Consequences

只有在 `structuredContent` 里才有的标识符，现在无需二次发现调用或猜测就能被模型使用。同时携带摘要与结构化内容的结果，每次调用都会多出序列化负载的成本；64,000 字符的上限压住这笔成本，完整值仍对程序化与 PTC 调用方可用。

## Verification

`vitest run packages/mcp/mcp-client/tests/mcp-client.spec.ts` 通过 61 个测试，包含新增的投影测试（摘要加 `{"windows":[{"window_id":42}]}`）与超大负载诊断测试。`tsc -b packages/mcp/mcp-client/tsconfig.json` 通过。