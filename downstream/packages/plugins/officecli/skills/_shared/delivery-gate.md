# 交付 gate（word / excel / pptx 共享）

交付前逐条过；任何一条失败 = REJECT，修到通过才交付。格式专属 gate（word 的 bash Gate 1–3、excel 的公式清单、pptx 的 Gate 3 逐页视觉审计）在载体主技能，与本文件叠加执行。

## 1. Token 泄漏扫描

占位符/转义泄漏永远不许当内容交付。`officecli view "$FILE" text` 后扫描：

- `$xxx$`、`{var}`、`{{name}}`、`<TODO>`、`lorem`/`ipsum`、`xxxx`、空 `()`/`[]`（图表标题/系列名/图例里尤其致命：validate 通过但读者看到 `$fy$24`）。
- `\$`、`\t`、`\n` 字面（shell 转义层泄漏 → 删掉该段/单元格重录）。
- 模板内部指引（"Template Notes"、"replace {{CompanyName}}"）不得随模板交付：word 用尾部分节删除或书签界定删除，删后 `query 'p:contains("Template Notes")'` 与 `query 'p:contains("{{")'` 都必须为空；excel 用 `cell:contains("{{")` / `("xxxx")` / `("TBD")` query。
- 例外：TOC 占位在 Word 兼容字段引擎更新前是有效的——按结构确认 TOC 字段与 `updateFields=true`，不按文本判死。

## 2. 视觉检查

- 首选 `officecli view "$FILE" html` 并 Read 返回的 HTML 路径（结构 ground truth：层级、截断、`###`、占位符、空锚点）。
- 视觉能力可用时按格式做渲染检查：word `screenshot --grid auto` 全页 contact sheet；pptx 逐页 `screenshot --page N`；excel 逐 sheet HTML 走查。细粒度判断（对齐、行距、深底深字）在可疑页全分辨率复核。
- 无视觉能力或截图失败：退回 HTML 文本，并把跨页断行/对齐/节奏等标记为 **"not visually verified"**，不得谎称 PASS。
- 动画/zoom/字段重算是运行时特性，HTML 与截图看不到——pptx 动画必须在真实演示查看器确认；最终视觉验证是用户在 Word/Excel/PowerPoint/WPS 里打开。

## 3. 修复-复验循环

修复 → 重跑该格式完整 QA 循环 → 直到一个循环零新增问题。pptx 最多 3 轮不收敛即停，报告 `slide N: <issue> — attempted: <fixes> — likely root: <template|design-conflict|ambiguous>` 交用户决定。

## 4. 刷盘与交付物

- 交付前最后一步 `officecli save "$FILE"`（一次性交接用 `officecli close "$FILE"` 同时释放 resident）。永远安全，必做，不是可选。
- **只交付最终 Office 原件**：不用另一格式冒充预览，不创建 `.univer`、HTML、PNG 作为交付物。
- 完成回复必须单列原件**绝对路径**（workspace 内），例如：`产物：/workspace/材料/通知.docx`；该路径由聊天文件链接和 Better Sidebar 直接打开。
- 用户模板/既有版式优先于技能默认；跟随模板时公文标题黑色铁律不豁免。