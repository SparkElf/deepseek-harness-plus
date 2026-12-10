# @sparkelf/dsh-officecli

English | [中文](README.zh.md)

Connects the official OfficeCLI binary to DeepSeek Harness and ships nine official OfficeCLI workflow skills (Wanxiang-customized). Installing this package installs a pinned version of `@officecli/officecli`; the model submits structured argv through the `officecli` tool and creates DOCX from style-pack templates through `officecli-create`.

### Skills (all registered by default, source = bundled)

| Skill | Purpose |
|---|---|
| `word` | Create, read, modify, and validate any .docx; Chinese official documents/formal reports must use GB/T 9704-2012 |
| `excel` | Create, read, modify, formulas, and charts for any .xlsx; Wanxiang enterprise spreadsheet template |
| `pptx` | Create, read, and modify any .pptx; Wanxiang enterprise presentation template |
| `word-form` | Fillable Word forms (content controls / FormField / mail merge / document protection) |
| `morph-ppt` | Cross-slide Morph smooth-animation presentations (pptx scenario layer) |
| `pitch-deck` | Fundraising/roadshow pitch decks (pptx scenario layer) |
| `academic-paper` | Academic papers/journals/degree chapters (docx scenario layer) |
| `data-dashboard` | Optional single-file HTML export of data reports (the export form of genui reporting; asks by default, auto-attaches when the preference is on) |
| `financial-model` | Three-statement/DCF/LBO/sensitivity-analysis financial models (xlsx scenario layer) |

Every skill carries the Wanxiang delivery constraints:

- **Word**: Chinese official documents, notices, requests, replies, minutes, letters, summaries, plans, business-analysis reports, and data-analysis reports must first use `officecli-create` (default `gbt9704-2012`); title in FZXiaoBiaoSong 22 pt black, Heading 1 in SimHei 16 pt black, body in FangSong_GB2312 16 pt black; generic skills such as python-docx, docx-creator, office-docx, and office are forbidden.
- **Excel / PowerPoint**: Microsoft YaHei for Chinese, Segoe UI for English, primary color `#2563EB`, white background; default Calibri and rainbow palettes are forbidden; Excel headers use white text on blue, and PPT uses a unified 16:9 grid and footer.
- `officecli load_skill <name>` also returns this package's customized text and never bypasses the constraints to load the upstream original.

The original skills come from OfficeCLI (Apache-2.0); see `NOTICE` / `LICENSE-APACHE-2.0` for their source and modifications.

### Tools

`officecli` runs the official binary; `officecli-create` creates DOCX from style-pack templates, defaulting to `gbt9704-2012` (A4, margins top 37 mm / bottom 35 mm / left 28 mm / right 26 mm, 16 pt FangSong body, 22 pt XiaoBiaoSong title, black Heading 1–6/Title, 22 lines × 28 characters, odd/even page numbers). `--style-pack <name>` switches packs (e.g. `red-header`); `--minimal` keeps the official raw baseline. The default style-pack directory is `/opt/officecli/style-packs`, overridable with `OFFICECLI_STYLE_PACKS_DIR`.

This package renders no previews and produces no intermediate formats; after a document is complete, Better Sidebar opens the original-file path in the reply (preview depends on `@deepseek-ai/dsh-office-kit`, independent of this package's skill/tool registration).

### HTML data-report preference (Settings → Office reports)

The `data-dashboard` skill exports the in-conversation report of a data task as a single-file HTML visual report (bento layout + interactive ECharts + attribution evidence + detail sparklines + risks and method limits). Whether it is attached by default is decided by one user preference:

- **Settings UI**: the client half registers an `officecli` section in Settings (`settingsOfficecli` locale) with one Switch: "Enable HTML data-dashboard reporting by default", off by default.
- **Host storage**: `$DSH_HOME/officecli-settings.json` (`report-settings.ts`, atomic write, corrupt file falls back to defaults); the only write entry is `/officecli/api/report-settings.set` (`report-routes.ts`, boolean validation, 64 KB body limit).
- **Prompt injection**: `systemPrompt.section('officecli:data-report')` injects one of two behavior texts by preference — off = ask once at the end of a data answer and generate only after agreement; on = auto-attach the HTML report. After a successful write route the section re-registers immediately, so newly composed session prompts take effect at once.
- **Three asset states**: the skill ships the `skills/data-dashboard/scripts/resolve-assets.mjs` generator with a pinned manifest (echarts 5.5.0 / marked 12.0.2 / katex 0.16.10 / gsap 3.12.5 / three 0.165.0); personal = jsdelivr pinned URLs, team = Wanxiang proxy `/static/vendor/` + manifest SRI (`GET <origin>/api/static/vendor/manifest`), offline = fetch-inline self-contained. Neither the skill nor the plugin bundles any large library.

### PDF export (officecli-pdf)

`plugins/officecli-pdf/` inside the package is OfficeCLI's exporter sidecar; on the DSH side `src/office-kit-bridge.ts` starts a loopback bridge on `127.0.0.1` and hands `officecli view <file> pdf --out <file>` to `dsh-office-kit`'s `convert()`. Constraints: a static internal token with no expiry, only workspace docx/xlsx/pptx→pdf allowed, ≤100 MB, 600 s, concurrency 2, overwrite refused by default; failures report explicit errors with no fallback.
