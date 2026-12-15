# Agent Note: 会话查询与搜索工具的本地化失败摘要

Status: implemented

[English](2026-12-06-tool-failure-summary-localization.md) | 中文

## 问题

工具调用的折叠错误行显示模型面结果文本的首行。对会话查询工具，这段文本是服务边界的精确英文失败消息（例如 `session history changed while paging; retry the complete search call`）；对 `grep`/`glob`，可能是超时策略的 `tool call timed out after <ms>ms`。这些消息为模型的重试精度而存在，但 transcript 把它们原样作为红色失败文本展示给用户：在产品文案已本地化的对话界面上，出现内部英文术语且没有可操作的建议。

## 决定

`ui-tool` 拥有一个纯失败文案模型（`src/client/tool/models/tool-failure-copy.ts`），从线上工具名与记录的 `tool/result` `error.code` 选择 `conversation` 命名空间的 locale key。`SearchRow`（grep/glob 的 keyed 行）与 `DetailsRow`（五个会话查询工具注册的 keyed 行）把选中的 key 渲染为折叠失败摘要；展开后的输出保留记录的模型面消息。这与 `web-row.tsx` 对 web_fetch 传输故障已采用的摘要/输出拆分一致，遵循[locale 拥有文案](../../archived/architecture/2026-08-23-locale-owned-client-ui-copy.md)与[客户端派生展示](../architecture/2026-08-23-client-derived-tool-presentation.zh.md)两项决定。接线位于生产分派实际到达的行：对一次真实超时的 `session_search` 做浏览器 fiber 检查，确认渲染该族的是 keyed `DetailsRow`，而不是 generic fallback。

文案表限定在已审计的工具：

- 五个会话查询工具（`session_search`、`session_event_search`、`session_trace`、`session_event_trace`、`session_event_read`）映射其服务边界发出的全部失败码。七个无效参数码共用一条文案，因为用户的下一步动作相同；`SESSION_QUERY_TOOL_FAILED` 使用通用的“详情见输出”文案。
- `TOOL_TIMEOUT` 仅为 `grep`、`glob`、`session_search`、`session_event_search` 映射：文件搜索给搜索专属建议，会话搜索给会话搜索专属建议。其余工具保留记录的首行。

模型面消息、会话查询服务边界、超时策略与 Session 日志格式均不变：分离复用既有的持久化 `error.code`，不新增 host 字段。locale key 位于 `ui-conversation` 字典，覆盖全部八种发布语言。

## 曾考虑的替代方案

**在工具结果上新增 host 侧 `userMessage` 字段。** 它会把用户文案硬编码在客户端 locale 机制之外，重复持久化的错误身份，并为一个展示问题改动 Session 日志格式。记录的 `error.code` 已携带客户端所需的全部信息，web_fetch 先例证明了这条缝隙。

**直接本地化模型面消息。** 模型依赖精确英文措辞做重试决策；翻译它会降低重试精度，并把模型可见文本钉死在用户的 locale 上。

**为所有工具提供通用失败文案。** 其他工具的失败未经用户面措辞审计，全仓范围的文案表会宣称无人评审过的文案质量。未分类的失败保留记录的首行，而不是一个误导性的通用标签。

**通过解析展示的消息文本来分类失败。** 处理路由依赖稳定的 `error.code`，绝不解析消息；消息文本可以为模型自由变化。

## 后果

用户在已审计的失败上看到本地化的原因与安全的下一步动作；原始英文详情仍在一次展开之外，并在 Session 日志中保持不变。文案表是硬编码的：新增失败码或工具需要表项与八语言文案，工具不能注册自己的失败文案（记录在包 README 的已知限制中）。未知码与范围外工具保留记录的首行，因此该改动不会掩盖未分类的失败。

## 测试

`packages/client/ui-tool/tests/tool-failure-copy.client.spec.tsx` 钉住码到 key 的选择、范围守卫与渲染拆分：本地化折叠摘要、展开后的原始详情、未分类码保留记录首行。发布字典配对门禁覆盖八语言 key 集。