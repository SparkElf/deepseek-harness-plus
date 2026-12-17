# GenUI 工具参考

读取本参考后，`render_ui` 与 `validate_dsh_ui` 会在下一步解锁并出现在工具列表中。

## render_ui

- 入参：`spec`（GenUI 规格对象；**必须传 JSON 对象，不要传序列化字符串**）。
- 用途：在对话工具行渲染可交互卡片；正文内联内容用 `dsh-ui` 围栏，持续更新的会话面板用 `panel: true`。
- 组件带 `action` 时用户交互会回传 `[genui-action]`，收到后重新渲染更新后的 UI。
- `qrcode` 带 `scan` 时由客户端向宿主申请绑定当前会话的扫码链接；手机扫码后 `scan.message` 会作为用户消息发回当前会话并唤醒智能体。
- 规格会被深度校验与自动修复；超出 200 节点/8 层嵌套等限制会被截断并在结果里报告。

## validate_dsh_ui

- 入参：`spec`（围栏内的 JSON 文本，或规格对象）。
- 用途：在发出复杂 `dsh-ui` 围栏前（≥3 节点或含 table）验证 JSON；返回 `[genui-validation]` 协议块，含 status、诊断与 next。
- 按 `next` 行动：`next=fix_and_revalidate` 时按诊断修正后再验证；`next=emit_fence` 时逐字复制 `validated_json` 或 `native_fence_json`；`next=emit_repaired_fence` 时直接使用 `repaired_json`。
- `warning=unknown_field` 修正指定路径后重验；`warning=block_markdown` 按 `replacement` 改写结构节点后重验。
