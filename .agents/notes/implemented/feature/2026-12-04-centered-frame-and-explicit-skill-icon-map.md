# Agent Note: Centered symmetric 880 frames and an explicit skill-to-icon needle table

Status: implemented

English | [中文](2026-12-04-centered-frame-and-explicit-skill-icon-map.zh.md)

## Problem

The first width pass left-aligned the 880px column (`margin: 0 32px`), but the user reads the LobeHub reference as centered with symmetric side margins; left alignment left a large empty band on the right of wide windows. The first semantic-icon pass resolved kinds mostly from the browse category, so `GenUI 组件规范` and `personalized-pages` wore the green spreadsheet, `知识库` wore the shield, `official-plugins` wore the search lens, `word` wore the MD mark, and `word-form` wore the git branch — the category is a browse facet, not the icon semantics.

## Decision

Center every measured frame with symmetric margins; the 880px values this pass shipped were superseded by the official Plugins-page frame (960px column, responsive inline insets) — see [Plugins frame and skill detail split](2026-12-05-plugins-frame-and-skill-detail-split.md). The explicit width stays because the flex-column seat shrink-wraps an auto-width frame under auto cross margins. The shrink-wrap fix, flat rows, 40px avatars, and text-only pills from the previous pass stay.

`SkillFileIcon.tsx` replaces the category-first resolver with an explicit ordered needle table matched over the skill name, then its description, then the category, then the Markdown document: pdf; word-form/表单/fillable→form; excel/xlsx/csv/spreadsheet/表格/financial→excel; word/docx/公文→word (blue W); office→office (four squares); ppt/slide/deck/pitch/morph/幻灯→ppt (orange P); chart/dashboard/看板→chart; git/github/branch→git; cloud/cloudflare→cloud; genui/组件/layout/personalized/pages/布局→layout; knowledge/知识库/kb/book→book; plugin/插件→plugin; memory/记忆/academic/paper/论文→markdown; search/检索/搜索/rag/retrieval→search; security/安全/权限/credential/guard/secret→shield; design/设计/美化/pen/theme→design; browser/浏览器/cdp/playwright→html; code/coding/编程/代码/refactor/debug/terminal/shell→code; devops/deploy/docker/wsl/运维/部署→cloud. Order resolves overlap (a fillable Word form is a form; `officecli-xlsx` is a spreadsheet). The functional kinds (chart, cloud, search, shield, design, git, office, form, book, plugin, layout, memory, component) are gradient logo bodies — multi-stop `linearGradient` fills in `userSpaceOnUse` with per-instance ids, the CodeFileIcon recipe — standing on the dark neutral hairline tile, no saturated block and no white-stroke glyph; the knowledge-base book is the user-supplied reference SVG verbatim. Every kind wears its semantic hue: green spreadsheet and shield, orange slides, blue document and search, red pdf, orange-red git, pink-purple memory, blue-teal book, multi-color chart, yellow plug, cyan page, purple form, sky cloud, indigo code/GenUI. `word` joins the document kinds through the primitives `FileTypeIcon`.

## Alternatives considered

**Keep the left-aligned column.** Rejected by the user's symmetry reading of the reference; centered with equal side margins is the measured look.

**Keep category-first icon resolution.** Rejected: the same category spans unrelated semantics (design holds both pitch decks and component specs); the explicit name/description table is the contract the user enumerated skill by skill.

## Consequences

Verified with real-browser screenshots at 1439×711 DPR 2 after a supervisor restart: the then-current frame measured 880px centered with equal side margins in every view (since superseded by the Plugins-page frame), and the per-skill marks match the user's table (MD for academic-paper, pink-purple gradient database for 记忆, green spreadsheet for excel/financial-model, orange P for the deck family, W for word, purple form for word-form, indigo component for GenUI, cyan page for personalized-pages, the reference gradient book for 知识库, yellow plug for official-plugins, multi-color chart for data-dashboard). This note supersedes the alignment and resolver realization of [ui width and semantic skill icons](2026-12-04-ui-width-and-semantic-skill-icons.md); the flat-row contract, the icon families, and the connector split stay with the earlier notes.
