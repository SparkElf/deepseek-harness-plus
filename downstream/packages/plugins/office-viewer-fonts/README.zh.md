# @sparkelf/dsh-office-viewer-fonts

[English](README.md) | 中文

这是 Better Sidebar Office Viewer 的中文政务字体资产与工作流 Skill 插件。它向浏览器公开方正小标宋简体、仿宋、楷体、黑体与 Arial 的字体 URL 与常见 family 别名，使 DOCX、XLSX、PPTX 预览可以使用文档声明的真实字体。

包内共 17 个字体文件（Calibri 6 体、Arial 4 体、方正小标宋 2 体、仿宋 2 体、楷体 2 体、黑体 1 体），是这些字体的唯一来源：镜像只需从本包的 `assets/fonts` 安装一次，无需在基础层再放一份相同的二进制。

写作技能已迁移到 `@sparkelf/dsh-officecli` 的 `word` 技能（15 个法定文种 + 4 套版式包）；本包只保留字体资源，不再注册任何 Skill，避免与 `word` 重复。

字体二进制由 SparkElf 获授权随本包分发，不受仓库 MIT 许可证覆盖。
