# OfficeCLI DOCX style packs

English | [中文](README.zh.md)

OfficeCLI has no global style pack, default template, or `config` switch entry: `create` only writes the Word baseline, `merge` only replaces `{{key}}`, and `style` only changes a single document's `/styles`. So this directory provides default layouts via "template DOCX + `officecli-create` wrapper".

## Directory

```text
officecli/
├── bin/officecli-create          # 创建 DOCX：默认复制 gbt9704-2012，--style-pack 切换
├── build-style-packs.mjs         # 重新生成模板（可重复执行）
├── check-style-packs.mjs         # 回归检查：颜色、字体、页边距、docGrid、--force 重开
└── style-packs/
    ├── gbt9704-2012/            # 默认：普通公文
    ├── gbt9704-letter/          # 函：主送/落款/成文日期/附件说明
    ├── gbt9704-minutes/         # 纪要：标题下日期/分送/版记
    └── red-header/              # 红头：发文机关标志/发文字号/红线/版记
```

The image copies this to `/opt/officecli/` and installs `/usr/local/bin/officecli-create`. The DSH plugin `@sparkelf/dsh-officecli` reads from `/opt/officecli/style-packs` by default; `OFFICECLI_STYLE_PACKS_DIR` can point elsewhere.

## Usage

```bash
officecli-create 通知.docx                       # 默认 gbt9704-2012
officecli-create 函.docx --style-pack gbt9704-letter
officecli-create 纪要.docx --style-pack gbt9704-minutes
officecli-create 红头.docx --style-pack red-header
officecli-create 通知.docx --force               # 覆盖已有文件（会先释放 resident）
officecli-create --list
```

After creation, keep editing the same path with `officecli`:

```bash
officecli add 通知.docx /body --type paragraph --prop style=Heading1 --prop 'text=一、核心结论（执行摘要）'
```

## Template contents

`gbt9704-2012`:

- A4; top 37 mm / bottom 35 mm / left 28 mm / right 26 mm; `docGrid type=lines linePitch=578` (22 lines).
- `Normal`: size-3 FangSong_GB2312 (16 pt), fixed line spacing 28.9 pt, first-line indent 2 chars.
- `Title`: size-2 FZXiaoBiaoSong simplified (22 pt), centered.
- `Heading1`: size-3 SimHei; `Heading2`: size-3 KaiTi_GB2312; `Heading3`–`Heading6`: size-3 FangSong bold.
- `Title` / `Heading1`–`Heading6` all `w:color=000000`, no `themeColor`.
- Footer `— n —`: size-4 SimSun, odd pages right, even pages left.

`gbt9704-letter` additionally provides `ZhuSong` (primary recipient, flush left), `LuoKuan` (signature, right-aligned), `ChengWenRiQi` (composition date, right-aligned), `FuJianShuoMing` (attachment note); no red header/document number/red line.

`gbt9704-minutes` additionally provides `JiYaoDate` (composition date under title, centered), `JiYaoFenSong` (distribution), `BanJi` (colophon, top/bottom black borders); no red header/document number/red line.

`red-header` additionally provides `FawenJiguan` (red issuing-authority mark), `FawenZihao` (document number), `HongXian` (red separator line), `BanJi` (colophon).

## Regenerate / verify

```bash
node build-style-packs.mjs --binary /path/to/officecli
node check-style-packs.mjs --binary /path/to/officecli
```

`check-style-packs.mjs` asserts the templates and generated files have no `themeColor`/blue, `Title`/`Heading1`–`Heading6` color is `000000`, fonts/margins/docGrid are correct, and covers the `--force` overwrite-live-resident regression.
