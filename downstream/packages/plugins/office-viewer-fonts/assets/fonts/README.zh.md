# 政务与 Office 字体

[English](README.md) | 中文

这些字体二进制由 SparkElf 获授权随本包分发，不受仓库 MIT 许可证覆盖。

每个文件的 family 名就是公文要求的中文名，因为 Office 转换器把请求的字体与字体声明的 family 名按名称本身匹配：Word 报告写 `仿宋`，而 family 仅为 `FangSong_GB2312` 的文件会被报告为不可用字体，尽管其字形正是文档想要的。带后缀的名字是字体原本携带的。

`Calibri*.ttf` 是从获授权的 Windows 主机供给的 Microsoft Office 字体，用于工作区 Office 转换。其 family 名已是 `Calibri` 与 `Calibri Light`，因此转换器无需 fontconfig 别名即可解析。

| 文件 | Family 名 | 原始 family |
|---|---|---|
| `FZXiaoBiaoSong.ttf` | `方正小标宋简体` | `FZXiaoBiaoSong-B05S` |
| `FZXiaoBiaoSong-JT.ttf` | `方正小标宋简体` (JT) | `FZXiaoBiaoSong-B05S-JT` |
| `FangSongGB2312.ttf` | `仿宋` | `FangSong_GB2312` |
| `FangSong.ttf` | `仿宋` (FangSong) | `FangSong` |
| `KaiTiGB2312.ttf` | `楷体` | `KaiTi_GB2312` |
| `KaiTi.ttf` | `楷体` (KaiTi) | `KaiTi` |
| `SimHei.ttf` | `黑体` | `SimHei` |
| `Arial.ttf` | `Arial` | `ArialMT` |
| `Arial-Bold.ttf` | `Arial` | `Arial-BoldMT` |
| `Arial-Italic.ttf` | `Arial` | `Arial-ItalicMT` |
| `Arial-BoldItalic.ttf` | `Arial` | `Arial-BoldItalicMT` |
| `Calibri.ttf` | `Calibri` | `Calibri` |
| `Calibri-Bold.ttf` | `Calibri` | `Calibri Bold` |
| `Calibri-Italic.ttf` | `Calibri` | `Calibri Italic` |
| `Calibri-BoldItalic.ttf` | `Calibri` | `Calibri Bold Italic` |
| `Calibri-Light.ttf` | `Calibri Light` | `Calibri Light` |
| `Calibri-LightItalic.ttf` | `Calibri Light` | `Calibri Light Italic` |
