# 重算与转换（Excel）

`document_recalculate` 与 `document_convert` 常驻可用（无需先加载任何技能）。

## 重算 document_recalculate

- openpyxl 写公式不带计算值；结果必须显示时用 `document_recalculate` 让 LibreOffice 重算并回写缓存值。
- 输入 canonical 绝对路径；返回重算后的临时文件，用 shell 复制到目的地。
- 拒绝 PDF 输入。
- 把 pandas DataFrame 覆写既有工作簿会丢掉其它 sheet、公式与格式；重算前先确认结构完整。

## 转换 document_convert

- python-docx / python-pptx / openpyxl 打不开旧版 `.doc` / `.ppt` / `.xls`；先用 `document_convert` 转成 `.docx` / `.pptx` / `.xlsx`。
- 输入 canonical 绝对路径 + 目标 `format`；返回临时文件，用 shell 复制到目的地。
- 拒绝 PDF 输入（PDF 渲染走 `document_render` 的 `poppler`）。

## 自检

- 重算/转换后渲染受影响区域确认数值与版式（见 word/references/render-preview.md）。
- 保留原文件，除非用户要求替换。