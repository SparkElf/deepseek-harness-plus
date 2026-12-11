# 渲染预览（PPT）

`document_render` 常驻可用（无需先加载任何技能），把幻灯片渲染成图片，用于交付前自检溢出、重叠、字体回退与版式。

## 何时渲染

- python-pptx 无法测量文本是否撑满文本框；改动幻灯片后渲染受影响页检查溢出与重叠。
- 母版/版式、字体、占位符、图表改动后逐页确认。
- 中文微软雅黑主色 #2563EB 的万相企业模板：渲染确认配色与字体未被回退。

## 用法

- 输入 canonical 绝对路径；`dpi` 控制清晰度（自检常用 144–200）。
- 渲染器 `libreoffice`；返回 `pageCount`（幻灯片数）、`images`、`missingFonts`、`renderer`。
- `missingFonts` 非空时先补字体别名再渲染。

## 边界

- 渲染图片仅用于自检，不作为交付物冒充 PPT。
- 保留原文件，除非用户要求替换。
- PDF 渲染见 word/references/render-preview.md（`poppler`）。