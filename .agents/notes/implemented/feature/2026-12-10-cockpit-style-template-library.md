# Agent Note: Cockpit style template library and document-declared theme

Status: implemented

English | [中文](2026-12-10-cockpit-style-template-library.zh.md)

## Problem

The artifact-app viewer hardcoded one dark visual identity in three places: the host theme reset injected into every rendered document (`:root{color-scheme:dark}` plus a `#060a14` body), the sidebar viewer's runtime config payload (`theme: 'dark'`), and the share shell's config and CSS. A light-background cockpit — the dominant government office-projection and leader-dashboard style — could not render faithfully: the injected reset overrode its body background, and the runtime stamped `data-artifact-theme="dark"` over any static declaration.

The plugin also had no visual starting point of its own. Business templates live in the DataOps backend and require a workspace credential; a generation request that names a look (科技蓝黑 / 淡雅白底 / 红金 / 国风科技融合) rather than a business topic had nothing to select, and the researched open-source big-screen libraries could not be copied wholesale (undeclared licenses, member-only assets, map compliance).

## Decision

The plugin bundles four self-contained style skeletons under `templates/<style>/` (`index.html` + `manifest.json`): `tech-blue` (dark, default), `elegant-white` (light), `red-gold` (dark), `fusion` (light, 宣纸白 + 墨青 + data glow). All four share one byte-identical layout grid (header + 4 KPI cards + three-column two-row grid with spanning center + footer) and demo script; only the CSS token layer and decorations differ. A test pins the grid and script identity across the four files.

A cockpit document declares its theme with `<meta name="artifact-app-theme" content="dark|light">`; the static `<html data-artifact-theme>` attribute is the fallback. `cockpitDocumentTheme()` resolves meta first, attribute second, dark when neither exists. `injectCockpitRuntime()` takes an optional `theme` and otherwise resolves the document's declaration, selecting one of two theme resets; the dark reset is byte-identical to the previous hardcoded one, so undeclared documents render unchanged. The render route, the share render route, the share shell config/CSS, and the sidebar viewer's config payload all follow the document theme. The viewer reads the declaration from the same-origin iframe document at send time; the runtime accepts config idempotently by token, and the injected runtime script sits after the meta in head, so the first accepted config always carries the correct theme.

Selection surfaces: `GET /dsh-artifact-app/styles` lists the manifests (local files, no DataOps call), `GET /dsh-artifact-app/render/style/<id>` renders a skeleton through the same contract validation and injection, `artifact_style_list` / `artifact_style_get` expose the library to the model, the sidebar tab gains a 风格模板 section (preview + add-to-conversation with a `style` reference kind), and the authoring skill maps visual scenarios to styles with `defaultStyle` (Config, default `tech-blue`) when the user names none. `resolveDefaultStyle` fails loud at the styles route and list tool when the config names a style the package does not bundle.

License gate: `manifest.license` is mandatory and non-empty; `readCockpitStyleManifest` refuses a manifest without it. All bundled artwork is self-drawn (CSS / inline SVG, MIT); only palette and layout paradigms from the public research lineage are referenced, no third-party code is copied, and no map is bundled — the manifests and README state that maps require a compliant source (Tianditu / Ministry of Civil Affairs geojson) with the review number (审图号) displayed. Style ids are slugs validated before any filesystem read; a style id is not a DataOps `template_id` and must not be passed as one.

## Alternatives considered

Publishing the styles as DataOps backend templates would reuse the existing template list/render path, but it needs a backend deployment and credential for what is static package content, and the researched style lineage is a visual axis orthogonal to business templates. Bundling keeps the library versioned with the plugin and readable without DataOps.

Copying an open-source big-screen template (MTrun Apache-2.0, CQUT MIT) would ship faster, but vendored DataV/ECharts assets carry their own license and maintenance surface, and the party-red example is unmaintained since 2021. Self-drawn skeletons reference only palette/layout paradigms and keep the license story to one MIT line.

A theme query parameter on the render URL would let the viewer pick a theme without reading the document, but it splits the authority: the stored HTML would render differently per caller, and export/share paths would need the same parameter plumbing. The document declaration keeps one authority that travels with the HTML bytes.

Changing the DataOps runtime to respect a static theme attribute was rejected: the runtime is backend-owned, and the host already controls the config payload it consumes.

## Consequences

Existing cockpits render byte-identically (dark reset unchanged, undeclared documents resolve dark). Light cockpits gain a faithful reset, shell, and runtime attribute; the share shell's copilot overlay still uses its dark-fallback alias tokens, a pre-existing limitation unchanged here. The package ships `templates/` in its npm files list, so the library travels with the installed plugin; the four files add roughly 64 KB. The grid-identity test makes layout drift between styles a test failure rather than a visual surprise. The library is a starting skeleton with static demo data: generation must replace demo blocks with real queries and the block-lineage attributes of authoring hard rule 10, and the skill says so.

## Related

The style lineage, license findings, and map-compliance risk come from the 2026-12-10 government cockpit OSS research (`reports/gov-cockpit-oss-research.md` in the operator workspace, not a repository file).
