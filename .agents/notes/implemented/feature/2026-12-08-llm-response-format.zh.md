# Agent Note: GenerateOptions.responseFormat 携带 JSON 模式并按协议降级

Status: implemented

[English](2026-12-08-llm-response-format.md) | 中文

## 问题

按 JSON 解析回复的一次性调用方——artifact-app 驾驶舱 copilot 的推荐问题与 SQL 改参调用——此前只能在提示词散文里要求 JSON，并在模型答非所问时重试或兜底提取。LLM 接缝没有输出格式字段，任何适配器都无法发送提供方的 JSON 模式请求参数。

## 决策

`GenerateOptions.responseFormat?: 'text' | 'json_object'` 是接缝的输出格式约束。省略与 `text` 保持提供方默认散文；`json_object` 请求 JSON 模式输出。该字段是请求约束而非保证：线协议没有 JSON 模式请求字段的适配器会忽略它、报告降级，并保留调用方的解析兜底。结构化 schema 变体被推迟，因为当前消费方只需要 JSON 模式。

各适配器按自己的线映射该约束：

- `llm-pi-ai` 经 pi-ai 的 `samplingParams` 发送 `response_format: {type: 'json_object'}`；pi-ai 只在 `openai-completions`、`openai-responses` 与 `azure-openai-responses` 上把它合并进请求体。其余协议丢弃该字段并触发新的 `onResponseFormatIgnored` 钩子，插件将其记录为警告。无需修改 pi-ai 补丁。
- `llm-deepseek` 使用 Messages 线，其 `output_config` 只携带 `effort`；适配器丢弃该约束、每次调用触发 `onResponseFormatIgnored`，宿主接线按路由只记录一次警告。

artifact-app copilot 在推荐问题与 SQL 改参调用（含其 JSON 契约重试）上传 `json_object`，解释与追问调用保持散文。它不查询提供方能力：宿主降级使该字段在所有路由上安全，模型仍答非 JSON 时，现有 prose 重试与兜底提取继续作为后备。

## 备选方案

**结构化 schema 变体。** 携带 schema 的输出格式被推迟，因为当前消费方——artifact-app copilot 的推荐问题与 SQL 改参调用——只需要 JSON 模式。

**仅靠提示词散文加调用方重试与兜底提取。** 该字段出现之前，调用方在提示词散文里要求 JSON，并在模型答非所问时重试或兜底提取。模型仍答非 JSON 时这条路径继续作为后备，但仅靠它无法发送提供方的 JSON 模式请求参数，任何端点都不会强制 JSON。

**逐提供方能力 API。** copilot 本可以在传该字段前查询每条路由的 JSON 模式支持。宿主降级使该字段在所有路由上安全——线协议没有 JSON 模式请求字段的适配器忽略它并报告降级——因此 copilot 不查询提供方能力。

**接缝层去掉字段重试。** 端点拒绝 `response_format` 时，接缝本可以不带该字段重试。接缝改为暴露提供方错误；需要这种韧性的调用方自行拥有它。

## 后果

调用方在 OpenAI 兼容端点上获得提供方强制的 JSON，而无需逐提供方能力 API。拒绝 `response_format` 字段的端点仍会暴露其提供方错误；接缝不会去掉该字段重试，需要这种韧性的调用方自行拥有它。
