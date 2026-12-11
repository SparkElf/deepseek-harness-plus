# 渲染预览（Word / PDF）

`document_render` 常驻可用（无需先加载任何技能），把文档页面渲染成可查看的图片，用于交付前自检版式、字体回退、溢出与错位。

## 何时渲染

- 改动版式、字体、表格、页眉页脚、封面、目录后，渲染受影响页面确认视觉效果。
- 中文公文：标题小标宋在 LibreOffice 预览里可能回退成仿宋；以 `styles.xml` / `document.xml` 与 Word 打开结果为准，但预览明显错位仍需检查字体别名（容器需 `/etc/fonts/conf.d/99-dsh-office-cjk-aliases.conf` 并 `fc-cache -f`）。
- 结构优先于缓存文本：TOC / PAGE / NUMPAGES / SEQ / PAGEREF 域携带缓存值，渲染前可能陈旧；确认域存在而非轻信可见文本。

## 用法

- 输入 canonical 绝对路径；`dpi` 控制清晰度（自检常用 144–200）。
- 渲染器 `libreoffice`（Office 文档）或 `poppler`（PDF）。返回 `pageCount`、`images`、`missingFonts`、`renderer`。
- `missingFonts` 非空时先补字体别名再渲染，否则预览失真。

## PDF 渲染

- 现有 PDF 直接用 `document_render`（`poppler` 渲染器）逐页出图； bundled Python 含 `pypdf` 可读取既有 PDF。
- PDF 不走 `document_convert` / `document_recalculate`（二者拒绝 PDF 输入）。

## 边界

- 不用另一个格式冒充预览文件，不创建 `.univer`、HTML、PNG 作为交付物；渲染图片仅用于自检。
- 保留原文件，除非用户要求替换。