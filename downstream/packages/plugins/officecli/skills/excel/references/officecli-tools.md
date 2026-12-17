# OfficeCLI 工具参考

`officecli` 与 `officecli-create` 是本技能配套的模型工具，默认隐藏；读取本参考后，这两个工具会在下一步解锁并出现在工具列表中。

## officecli-create

- 入参：`file`（目标 .docx 路径）、`style_pack`（默认 `gbt9704-2012`；可选 `gbt9704-letter` 函、`gbt9704-minutes` 纪要、`red-header` 红头）、`force`（覆盖已有文件）、`list`（列出已安装样式包）。
- 用途：中文公文与正式 Word 文档的唯一创建入口，从样式包模板生成空白 DOCX 后再编辑。
- 禁止改用 `officecli create --minimal`、python-docx 等绕过样式包。

## officecli

- 入参：`command`，不含 `officecli` 前缀的预拆分 argv 数组，例如 `["create", "/workspace/report.docx", "--json"]`、`["validate", "/workspace/report.docx", "--json"]`。
- 用途：读取、校验、修改原始 DOCX/XLSX/PPTX；`create` 对 .docx 默认走 gbt9704-2012 样式包；`--help` 查元素 schema。
- 使用绝对工作区路径；不要生成 HTML、PNG、PDF 或 Univer 预览副本；完成任务后保存，并在最终回复列出每个原始文件路径。
