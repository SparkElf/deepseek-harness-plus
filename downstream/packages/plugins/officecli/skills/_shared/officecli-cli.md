# OfficeCLI 共享 CLI 契约（word / excel / pptx 通用）

本文件是三个载体技能（`word`、`excel`、`pptx`）共用的 CLI 与执行纪律单一权威。载体 SKILL.md 只保留各自格式的差异点；与本文件冲突时，以本文件 + `officecli help` 为准。

## Setup（万相工作区）

本工作区已由 `@sparkelf/dsh-officecli` 提供 `officecli` 工具（直接执行官方二进制）与 `officecli-create` 工具（从万相样式包模板创建 DOCX）。**不要运行 curl/PowerShell 安装脚本，也不要另装 OfficeCLI。** 需要确认能力时用 `officecli --help` / `officecli help <docx|xlsx|pptx>`。

- 创建 DOCX：一律调用 `officecli-create`（`file` + `style_pack`），不要用裸 `officecli create`（详见 word 主技能的万相交付约束）。
- 创建 `.xlsx` / `.pptx`：`officecli create "$FILE"`。
- 技能边界：创建与修改 Office 原件统一走 `officecli`；禁止改用 `office-xlsx`、`office-pptx`、openpyxl、xlsxwriter、python-pptx、python-docx 等通用技能/库另起文件。

## ⚠️ Help-First Rule

**技能教的是"好的文档/表格/演示长什么样"，不是每个命令旗标。属性名、枚举值、别名不确定时，先查 help 再动手，不要猜。**

```bash
officecli help <docx|xlsx|pptx>                  # 列出该格式全部元素
officecli help <fmt> <element>                   # 元素完整 schema
officecli help <fmt> <verb> <element>            # 动词限定（如 add chart、set cell）
officecli help <fmt> <element> --json            # 机器可读 schema
```

Help 与已安装 CLI 版本绑定。技能与 help 冲突时，**help 是权威**。立即查 help 的触发信号：`UNSUPPORTED props:` 警告、未知动画 preset、`connector.shape=` 枚举漂移、prop 与别名分不清（`lineWidth` vs `line.width`、`color` vs `font.color`）。

## Shell 与执行纪律（三层转义，分开处理）

路径含 `[]`，值含 `$`，都是 shell 元字符。转义发生在三层——不要混：

1. **Shell 层。** 元素路径永远加引号：`"/body/p[1]"`、`"/Sheet1/row[1]"`、`"/slide[1]"`（zsh/bash 会把未引号的 `[N]` 当 glob）。含 `$` 的值用**单引号**整体包住：`--prop text='$50M'`、`numFmt='$#,##0'`。双引号 `"$15M"` 会被展开成 `M`；CLI 不会替你还原 `\$`。
2. **CLI 层（`text=` / `value=`）。** 两字符转义 `\n`、`\t`（docx 还有 `\v`）**会被解释**，三格式一致：`\n` = 换行/新段落（docx 新 `<w:p>` 继承源段落样式；xlsx 单元格内换行需配 `wrapText=true`；pptx 段落断行），`\v` = docx 段内软换行（`<w:br/>`），`\t` = tab。要字面反斜杠 n 就写 `\\n`（很少需要）。docx 表格行级 `c1…cN`  shortcut 例外：其中 `\n` 是单元格内 `<w:br/>`。
3. **JSON 层（batch）。** batch **不解释**两字符转义——JSON `"\\n"` 落地为字面文本。要真实字符用 JSON 转义：`"\n"`（换行）、`"\u000b"`（软换行）。

**batch heredoc 的 `$` 陷阱（pptx 配方常用）。** `cat <<EOF | officecli batch` **不带引号**时 `$SLIDE`/`$FILE` 会展开，但值里的字面 `$` 也会被展开：`"$1.42"` 静默变成 `.42`。货币写成 `\$`（`"text":"\$1.42"`）既保 `$` 又让 `$SLIDE` 展开。全引号 `<<'EOF'` 保护每个 `$` 但 `$SLIDE` 不再展开——body 无 shell 变量时才用。写完货币值后 `view text` 确认 `$` 还在。

**跨 sheet `!` 陷阱（xlsx）。** shell 与 CLI 参数解析会把 `Sheet1!A1` 的 `!` 弄成 `\!`，公式静默失效。跨 sheet 公式/命名范围/验证列表一律走 `<<'EOF'` 单引号 heredoc 的 batch；写后 `get` 该单元格，`formula=` 必须是裸 `!` 无反斜杠。

**batch JSON 不接受 shell 别名。** batch `props` 里永远写全点号名：`"font.color"`、`"font.size"`、`"font.name"`，不要 `"color"`（单元格上下文歧义：文字色 vs 填充色，裸 `--prop color=` 在 cell 上也会报错）。`parent` 工作簿级用 `"/"`，sheet 级用 `"/SheetName"`，空串不等价。

**增量执行。** `officecli` 每次调用都改文件。一条命令 → 看退出码/输出 → 再继续；50 条命令的脚本在第 3 条失败会静默级联。任何结构操作（新样式/表/sheet/slide/chart/动画/connector/TOC/分节）之后先 `get` 回读确认形状，再往上叠。

**open/save 生命周期。** 开始 `officecli open <file>`，结束 `officecli save <file>` 刷盘——`save` 只写盘、保留 resident 供后续编辑；`officecli close <file>` 才释放 resident（一次性交付时用）。两者永远安全（不报错、不丢工作）。大量同风格段落/单元格/形状用 `batch` 一遍过。**只在非 officecli 边界刷盘**：officecli 自己的读永远看得到你的编辑；只有 Word/Excel/PowerPoint、渲染器、openpyxl/pandas、交付之前才需要 `save`/`close`。

**`$FILE` 约定。** 所有命令用 `"$FILE"`——先设一次（`FILE="your-doc.docx"`）。不要把示例里的 `doc.docx`/`review.docx` 字面抄进产物，永远替换成实际目标。文件路径用当前 workspace 内**绝对路径**，避免进程工作目录歧义。

**怀疑转义出错时**：写后 `view text` 逐字符比对。