# @sparkelf/dsh-cockpit-3d-generator

English | [中文](README.zh.md)

The 2D/3D/2.5D digital-twin cockpit skill pack (驾驶舱生成) for DeepSeek Harness. One Cordis plugin carries one bundled skill so the visual-style references, offline GeoJSON, vendor-inlined self-contained examples, engineering audit, and intranet fusion profile are versioned together; the skill center lists it under "Built-in" with enable/disable, and built-in skills cannot be published or deleted. Mounted in the personal and team editions.

### The skill

| Skill | Purpose | Bundled resources |
|---|---|---|
| `cockpit-generator` | Design and generate single-file, interactive 100vh 2D/3D/2.5D digital-twin cockpit dashboards (HTML/Canvas/SVG/Three.js/ECharts) with scenario-categorized styles (General G1–G5 + Policing P1–P4), offline GeoJSON, reusable UI components (default Nanning municipal basemap, 2D/3D maps, four-engine ArcGIS tile map facade, particle standby), adaptive density, and an intranet/offline fusion protocol | SKILL.md + INSTALL.md + 17 references (stage engines, UI/charts, materials, asset pipelines, 9 style presets, fusion guide, intranet-local-profile) + 4 offline GeoJSON assets + 13 vendor-inlined examples + 4 component preview pages + audit script + pinned vendor bytes |

### Two operating modes

- **External prototype (personal)**: the fused `examples/` are self-contained and offline-ready — every library is inlined from `vendor/`, GeoJSON is bundled, public CDN and online upgrade paths are removed. Open one directly in a browser; no network needed.
- **Team / intranet**: `references/intranet-local-profile.md` is a mandatory pre-flight load. It records the verified DataOps host contracts (REST `artifactApp.query`/`callApi`, one JWT principal, iframe + postMessage linkage, vendor pins, GCJ-02 display boundaries, registration surfaces, deferred gaps). Publishing follows the `artifact-app-authoring` contract; non-spatial metric report pages use `data-dashboard` instead.

### Dependencies and offline disclosure

- The plugin itself only uses the Host `skills` service (peers: `@deepseek-ai/cordis`, `@deepseek-ai/dsh-skill`); no browser half, no authentication code, no network requests at runtime.
- `vendor/` holds pinned library bytes fetched from npmmirror at provisioning time (`scripts/provision-vendor.mjs`), recorded with sha256 in `vendor/manifest.json`: three@0.128.0 (MIT), echarts@5.5.0 (Apache-2.0), echarts-gl@2.0.9 (MIT), chart.js@4.4.1 (MIT), deck.gl@8.9.36 (MIT), lucide@0.460.0 (ISC). The fused examples inline these bytes; nothing is fetched at render time.
- `scripts/fuse-examples.mjs` reproduces the fused examples from the upstream reference HTML: inline vendor, precompile Tailwind (celadon) or drop the Play CDN, remove Google Fonts, disable online GeoJSON upgrades, neutralize demo copy to 万相, and add the cockpit host contract markers. `scripts/audit_cockpit.py` verifies zero public CDN, zero external resource tag, 100vh lock, and the skill's visual/engineering rules; all 11 examples PASS.
- three stays at r128 UMD for visual fidelity (D3); migration to the host vendor pin 0.165.0 ESM is a separate follow-up task. Team default templates use only 450100/450000 boundaries with attribution; china/world GeoJSON is deferred pending 审图号 compliance review (D5).

### Ownership

The plugin owns the skill registration (bundled provider, including the absolute `SKILL.path` the skill center detail panel reads) and the bundled resources. The upstream skill content is user-provided material; the vendor libraries remain under their authors' licenses (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)); every packaging adaptation (vendor inlining, fusion, neutralization, audit extension, Chinese i18n, tests) is disclosed there.

### Known Limitations and Deferred Work

- The authoritative business coordinate system (WGS84/GCJ-02/CGCS2000) and the GB28181/video drill-down protocol remain deferred (D8); the Nanning municipal vector tile service is shipped as the default basemap (`components/map-nanning.js`, intranet `71.30.82.91:8095` or the same-origin `/maps` boundary proxy, auto-selected at runtime by environment + reachability probe and remembered in `sessionStorage`, not live-tested from this host), and other intranet tile sources override `baseUrl`/`tileUrl`.
- three r128 → host pin 0.165.0 ESM migration is a separate follow-up (visual re-tuning isolated).
- china/world GeoJSON awaits 审图号 compliance review before team-default inclusion.
- The registration suite (`tests/skill.spec.ts`) imports the Host carrier entry and needs built workspace libs (CI builds them), like the frontend-dev carrier suite; `tests/resources.spec.ts` reads package files only and runs on a clean checkout.