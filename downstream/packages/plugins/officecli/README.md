# @sparkelf/dsh-officecli

English | [中文](README.zh.md)

Connects the official OfficeCLI binary to DeepSeek Harness and ships nine official OfficeCLI workflow skills (Wanxiang-customized). Installing this package installs a pinned `@officecli/officecli`; the model submits structured argv through the `officecli` tool and creates DOCX from style-pack templates through `officecli-create`.

### Skills (all registered by default, source = bundled)

| Skill | Purpose |
|---|---|
| `word` | create/read/modify/validate any .docx; Chinese official documents/formal reports enforce GB/T 9704-2012 |
| `excel` | create/read/modify any .xlsx, formulas and charts; Wanxiang enterprise spreadsheet template |
| `pptx` | create/read/modify any .pptx; Wanxiang enterprise presentation template |
| `word-form` | fillable Word forms (content controls / FormField / mail merge / document protection) |
| `morph-ppt` | cross-slide Morph smooth-animation presentations (pptx scenario layer) |
| `pitch-deck` | fundraising/roadshow pitch deck (pptx scenario layer) |
| `academic-paper` | academic paper/journal/degree chapters (docx scenario layer) |
| `data-dashboard` | multi-element Excel business dashboard (xlsx scenario layer) |
| `financial-model` | three-statement/DCF/LBO/sensitivity financial model (xlsx scenario layer) |

Every skill carries the Wanxiang delivery constraints:

- **Word**: Chinese official documents, notices, requests, replies, minutes, letters, summaries, plans, business-analysis reports, and data-analysis reports must first use `officecli-create` (default `gbt9704-2012`); title FZXiaoBiaoSong simplified size-2 black, Heading 1 SimHei size-3 black, body FangSong_GB2312 size-3 black; generic skills such as python-docx, docx-creator, office-docx, and office are forbidden.
- **Excel / PowerPoint**: Chinese Microsoft YaHei, English Segoe UI, accent `#2563EB`, white background; default Calibri and rainbow palettes forbidden; Excel header blue-background-white-text, PPT 16:9 unified grid and footer.
- `officecli load_skill <name>` also returns this package's customized text; it does not bypass the constraints to load upstream originals.

The original skills come from OfficeCLI (Apache-2.0); see `NOTICE` / `LICENSE-APACHE-2.0` for source and changes.

### Tools

`officecli` executes the official binary; `officecli-create` creates DOCX from style-pack templates, default `gbt9704-2012` (A4, top 37mm/bottom 35mm/left 28mm/right 26mm, size-3 FangSong body, size-2 XiaoBiaoSong title, black Heading 1–6/Title, 22 lines × 28 chars, odd/even page numbers). `--style-pack <name>` switches (e.g. `red-header`); `--minimal` keeps the official raw baseline. Style-pack default directory `/opt/officecli/style-packs`, overridable via `OFFICECLI_STYLE_PACKS_DIR`.

This package renders no previews and generates no intermediate formats; after a document is complete, the original path in the reply is opened by Better Sidebar (preview depends on `@deepseek-ai/dsh-office-kit`, unrelated to this package's skill/tool registration).

### PDF export (officecli-pdf)

The in-package `plugins/officecli-pdf/` is OfficeCLI's exporter sidecar; the DSH-side `src/office-kit-bridge.ts` starts a loopback bridge on `127.0.0.1` and hands `officecli view <file> pdf --out <file>` to `dsh-office-kit`'s `convert()`. Constraints: static internal token with no expiry, only workspace docx/xlsx/pptx→pdf allowed, ≤100MB, 600s, concurrency 2, overwrite refused by default; failures report explicitly, no fallback.
