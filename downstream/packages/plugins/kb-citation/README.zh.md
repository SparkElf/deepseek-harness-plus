# @sparkelf/dsh-kb-citation

[English](README.md) | 中文

知识库引用的 Client-only DSH 插件。唯一引用契约是 `kb_search` / `kb_chunk_get` 发出的稳定 token `kb://doc/<docId>/chunk/<key>`。

查看器先解析该 token，经 `POST /knowledge-base/api/chunk` 解析，并渲染为可读文件链接：

```
文件名:第N块
```

点击链接打开原始文档（绝不打开派生的 `.docx.md`/`.pdf.md` 兄弟文件），滚动到该块所在页，并**每页恰好绘制一个 union 框**。`chunk`/`resolve` 端点已在 `unionBoxes`（以及 `boxes`）中返回该 union；客户端还在首次绘制前折叠旧的逐段 payload 与重复页分组，因此读者绝不会看到一堆小蓝矩形在一帧后才合并。来源面板、助手回答与 GenUI 卡片都用同一解析器与同一标签函数，因此裸 token、行内代码 token、Markdown 链接与 GenUI 打开原文按钮保持一致。

旧的 `.docx.md:193` / `path:line` 链接仍作为兼容回退接受：解析器把派生路径映射回原始 Office 文件，校验该行文本属于解析出的块，并把点击钉到该块 token。新回答不得再写这些形式；它们改用 `citation` token。

`:第N块` 后缀弱化且原子化，使原生 hover 下划线覆盖文件名而非块标记。带 `page`/`boxes` 的 PDF 引用滚动并绘制归一化框；纯文本引用使用 PDF 文本层并列出每个匹配，而不是静默取第一个。
