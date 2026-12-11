# @sparkelf/dsh-office-viewer-fonts

English | [中文](README.zh.md)

This package supplies Chinese government-document fonts and workflow guidance to Better Sidebar Office Viewer. It exposes browser URLs and common family aliases for Fangzheng Xiaobiaosong, Fangsong, Kaiti, SimHei, and Arial so DOCX, XLSX, and PPTX previews can use the fonts declared by each document.

The 17 font files it carries (six Calibri faces, four Arial faces, two Fangzheng Xiaobiaosong faces, two Fangsong faces, two Kaiti faces, and SimHei) are the single source for these fonts: an image installs them from this package's `assets/fonts` once instead of keeping a second copy in its base layer.

Writing guidance moved to the `word` skill in `@sparkelf/dsh-officecli` (15 document types, 4 layout packs). This package keeps font assets only and registers no skill, so it cannot duplicate `word`.

The font binaries are distributed by SparkElf under authorization and are not covered by the repository MIT license.
