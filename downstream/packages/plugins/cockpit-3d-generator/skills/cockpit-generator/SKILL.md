---
name: cockpit-generator
summary: 生成 2D/3D/2.5D 数字孪生驾驶舱大屏（离线单文件、可复用组件、内网融合就绪）
description: Design and generate single-file, interactive, 100vh 2D, 2.5D and 3D digital twin cockpit dashboards (HTML/Canvas/SVG/Three.js/ECharts), with scenario-categorized visual styles (General G1–G5 + Policing P1–P4), offline bundled GeoJSON assets and reusable cockpit UI components (a default Nanning municipal basemap CockpitUI.nanningMap over Leaflet with EPSG:4490 and auto-refreshed token, 2D/3D administrative maps, a four-engine zoomable map facade MapLibre/Leaflet/esri-leaflet/@arcgis/core for intranet ArcGIS tile services with POI overlay, and a particle-flow standby screen with Three.js+GLSL / Canvas 2D dual tiers), optional map surface textures, flexible information density, and an Agent intranet/offline fusion protocol. Use when the user asks to create or present any map-related display — a 2D or 3D map, map dashboard/big screen, map visualization, base/administrative/GIS map, or an intranet ArcGIS tile basemap — as well as any 2D/3D dashboard, command center cockpit, digital twin big screen, spatial situation awareness screen, data visualization cockpit, or cockpit standby/idle particle animation (地图展示, 地图大屏, 地图可视化, 2D地图, 3D地图, 南宁地图, 南宁底图, 内网地图, 警务地图, 行政区划地图, 底图, 驾驶舱, 驾驶舱生成, 数字孪生大屏, 3D态势大屏, 2D视差驾驶舱, 2D数据看板, 指挥中心大屏, 粒子待机, 待机动画, 驾驶舱组件, ArcGIS 瓦片底图, 内网地图服务, 全球安全态势, 深空哨兵, 代理之城, 偏心布局, Agent City, 炭黑极简). In team/intranet mode read references/intranet-local-profile.md first and follow the artifact-app-authoring publish contract; for non-spatial metric report pages use data-dashboard instead.
---

# Cockpit Generator（驾驶舱生成 · 2D / 3D / 2.5D）

Generate a self-contained, interactive 100vh digital twin cockpit HTML application using a modular reference & asset architecture. Keep core layout, spatial depth, and visual polish consistent across any industry or theme, while loading specific stage (2D, 3D or 2.5D), bundled offline GeoJSON (`assets/geojson/`), and scenario-matched visual style modules on demand.

## When to Use

- **Map-related displays route here first**: any request to make or present a map — 2D/3D map, map dashboard/big screen (地图展示 / 地图大屏 / 地图可视化), administrative/GIS map, base map (底图), 南宁内网地图 (especially in `police` industry scene), or map embedded in a dashboard — MUST use this skill. Do not route a map display to the generic chart/data-dashboard skill; only pure non-spatial metric reports use data-dashboard. In team/intranet publishing flows, this skill produces the map/cockpit HTML and then follows the artifact-app-authoring publish contract.
- The user wants a 3D or 2.5D digital twin dashboard, command center cockpit, or big-screen visualization (驾驶舱 / 数字孪生大屏 / 态势感知大屏).
- The user wants to apply a scenario-categorized preset visual style (General presets or Policing/Emergency presets) or let the model design a bespoke style matching the business theme.
- The user wants a single-file HTML deliverable (for external prototyping) or a fused intranet/offline cockpit integrated with real APIs, internal SDKs, and host applications.

## Step 0: Skill Import & Intranet / Offline Fusion Gate (`技能导入与内网离线融合铁律`)

This installed carrier already ships the fused state: `examples/` are vendor-inlined self-contained single files (zero public CDN, offline-ready), `vendor/` holds the pinned library bytes + sha256 manifest, and `references/intranet-local-profile.md` records the verified DSH Plus team / DataOps host mappings. Distinguish the operating mode:

- **External / Public Prototype Mode (`外网原型开发`)**: Works out of the box offline. The fused `examples/` inline every library and the bundled GeoJSON; open one directly in a browser or proceed to Step 1. No network needed.
- **Intranet / Offline & Real-Data Mode (`内网离线与真实数据接入`)**: **STRICTLY FORBID verbatim public-CDN unpacking (`严禁原样展开`)**. `references/intranet-local-profile.md` is a **mandatory pre-flight load** — read it first; it carries the verified host REST/auth/postMessage contracts, vendor pins, coordinate-system status, registration surfaces, and deferred gaps. Follow the `artifact-app-authoring` publish contract for DataOps cockpits. The **5 mandatory dimensions** it maps:
  1. **Real Data Integration Specs (`接真实数据规范`)**: host is REST-only; data via `artifactApp.query`/`callApi`/`fetch` + `every()` + `ui.*` degradation; one DataOps JWT principal (token never in HTML); bare payloads (no `{code,data,message}` envelope); GB/T 2260 adcode, GCJ-02 display boundaries, authoritative coordinate system deferred. Replace mock arrays with the runtime DataAdapter and attach `data-provenance`.
  2. **Cross-Application Linkage (`应用联动规范`)**: portal `/embed/cockpit?id` srcdoc iframe + `postMessage` (`dataops-artifact-host` config/pause/resume/refresh/disconnect ↔ `dataops-artifact-app` hello/ready/request-access); no qiankun micro-frontend; SSO = DataOps JWT passthrough; drill-down via `callApi`/external-cockpit links; GB28181/video protocol deferred.
  3. **Intranet Offline Dependency Hosting (`内网离线托管依赖`)**: zero public CDN (`cdn.tailwindcss.com`, `cdnjs`, `jsdelivr`, `unpkg`, `geo.datav.aliyun.com`, Google Fonts). Cockpit HTML forbids ANY external script/link/img/@import — dependencies are **inlined** from `vendor/` (pinned, npmmirror-sourced, sha256 manifest); the host vendor tree (`/static/vendor/`) is a byte source, not a runtime link. Tailwind Play precompiled; fonts system stack; GeoJSON bundled inline; tiles offline procedural.
  4. **Intranet Cockpit SDK & Coding Standards Fusion (`内网驾驶舱 SDK 与代码规范融合`)**: host foundation is the `artifactApp` runtime SDK over framework-free single-file HTML (portal chrome is Vue 3). Host wins on contract/auth/offline/runtime/provenance/CSP; this skill wins on visual craft (G1–G3/P1–P4, porcelain PBR, adaptive density, Pure Map, Director Tour, 24h Replay, Perimeter Rings, 100vh). Portal chrome tokens `--wx-*` (white/blue); cockpit content theme via `artifact-app-theme` meta — dark cockpit content is the host's existing layering. User-visible brand 万相 only; team demo copy neutralized; P1–P4 policing styles opt-in.
  5. **Local Fusion Profile (`落地融合配置`)**: `references/intranet-local-profile.md` is generated and bundled; verify zero external network requests (extended `scripts/audit_cockpit.py` + runtime resource-timing) before declaring ready. Team default maps only 450100/450000 with attribution; china/world deferred pending 审图号 compliance.

## Step 0.1: Industry Scene & Mandatory 2D + 3D Maps (`行业场景与 2D/3D 双地图铁律`)

- **Every cockpit that contains a map MUST contain both a 3D map and a 2D map.** Keep the 3D stage (`Three.js` extruded/3D map or the style's 3D district/earth stage) and also provide a real 2D map (`CockpitUI.nanningMap` or `CockpitUI.map2D`/`CockpitUI.map`). A cockpit with only a 3D stage or only a 2D map fails acceptance; the default templates/examples expose both (e.g. a 2D basemap entry alongside the 3D stage).
- **Read the platform industry scene before choosing the default 2D basemap.** In DataOps/DSH workspace mode query the public platform setting:
  `curl -fsS "${DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL%/}/api/system/settings/public/platform/customer_scene"`
  (response `{setting:{value:"police"|"general"}}`; missing/unreachable/malformed → default `police`).
  - **`police` (警务，默认)**: the 2D basemap MUST default to the 南宁市局 vector tile service via `CockpitUI.nanningMap` (`http://71.30.82.91:8095` intranet direct or same-origin `/maps` boundary proxy, EPSG:4490, `/getToken/apidemo/71.30.82.91?type=1&days=15`, `/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}`). Token is fetched/cached/refreshed automatically; never hardcode a static token in HTML; only degrade to the offline/default tile layer when the service is truly unreachable.
  - **`general` (通用)**: do not force the Nanning municipal service as default; use `CockpitUI.map2D` over bundled GeoJSON or a deployment-configured generic tile service, and still keep the 3D map.
- `platform/customer_scene` is the same setting exposed in 万相「设置 → 平台信息 → 行业场景」 (default 警务). Never write the setting from the skill; only read it.

## Step 1: Pre-Flight Confirmation Gate

If the user has not explicitly specified the following dimensions in their prompt, ask a concise, structured set of questions before generating assets or writing code:

1. **Overall Visual Style — Categorized by Scenario (按场景分类的视觉风格)**:
   - **Default**: Auto-match the best preset for the domain (or free-form design tailored to the business theme).
   - **General Presets (通用场景风格 · `references/styles/general/`)**:
     - `G1` **Neo-Chinese Light Ink-Wash (新中式浅色水墨 / 宋瓷风)** -> `references/styles/general/neo-chinese-ink.md`
     - `G2` **Deep-Space Future Tech / Gemini Aurora (深空未来科技 / 曙光光场风)** -> `references/styles/general/gemini-aurora-dark.md`
     - `G3` **Celadon Ink Relief Dark (青灰高程浮雕暗调风 / 夜雾天青)** -> `references/styles/general/celadon-ink-relief-dark.md`
    - `G4` **Sentinel Globe Dark (深空哨兵 · 全球安全态势：深海军蓝 + 青/品红霓虹 3D 地球)** -> `references/styles/general/sentinel-globe-dark.md`
    - `G5` **Agent City Charcoal (炭黑代理之城 · 偏心极简：右上角 3D 等距城市 + 左侧/底部面板)** -> `references/styles/general/agent-city-charcoal.md`
   - **Policing & Emergency Presets (警务与应急专享风格 · `references/styles/policing/`)**:
     - `P1` **Daylight Tactical (警蓝浅色政务态 · 冰川蓝白)** -> `references/styles/policing/daylight-tactical.md`
     - `P2` **Palantir Silent Ops (单色极简实战态 · 塔台静音流)** -> `references/styles/policing/palantir-monochrome.md`
     - `P3` **Tactical Blueprint (硬核战术沙盘风 · 等高线推演)** -> `references/styles/policing/tactical-blueprint.md`
     - `P4` **Satellite / Air-Ground AR HUD (实景卫星 / 空地 AR 融合 HUD)** -> `references/styles/policing/satellite-ar-hud.md`
   - **Custom**: Any user-described aesthetic (such as Monument Valley isometric or bespoke corporate brand).
2. **Center Stage Presentation & Optional Map Surface Texture (中央主舞台形式与可选底图纹理)**:
   - **3D Real Administrative Boundary Map (3D 真实行政区划地图，默认)**:
     - Default surface is **Clean Matte / Porcelain White-Clay Solid (纯色哑光素模 / 素瓷白模)** with staggered heights, beveled rims, and studio lighting.
     - **Optional Map Surface Textures (可选底图纹理)**: Let the user optionally pick or toggle `素模纯色 [默认]` / `等高线网格纹理` / `暗调实景航拍纹理` / `微噪陶瓷肌理`.
   - **Default templates/examples carry both a 3D map and a 2D basemap (mandatory)**: keep the 3D map (`CockpitUI.map3D` or the style's 3D district/earth stage) and add the 2D basemap — in `police` industry scene (default) use `CockpitUI.nanningMap` (南宁市局 vector tiles), in `general` scene use `CockpitUI.map2D` over bundled GeoJSON or a deployment-configured generic tile map; never replace or omit the 3D map, and only degrade the 2D basemap to the default tile layer when the Nanning service is unavailable (POI layer stays independent and visible).
   - **3D Entity Model or Campus Sandbox (3D 实体模型 / 园区沙盘)**.
   - **3D Global Earth (3D 全球数字地球)**.
   - **2.5D Part-Rigged Interactive Stage / Isometric / Live2D-Style Multi-Layer Scene (2.5D 部件级骨骼切分交互舞台)**.
   - **Live Video or AR Real-Scene Fusion (实时监控视频 / AR 实景融合)**.
3. **Information Density and Layout (信息密度与面板布局)**:
   - **Standard Balanced (默认 3 + 3)**: 3 cards on the left rail and 3 cards on the right rail flanking the center stage.
   - **Content-Driven / User-Defined Density (按内容复杂度自适应 / 用户自定密度)**: Do **not** force fixed 2+2 / 4+4 presets or artificial symmetry. Adjust left and right card counts and relative heights freely (symmetric or asymmetric, e.g., 2+3, 3+2, or 2 tall + 3 compact cards) according to actual content complexity, chart height needs, and user preference.
4. **Main Stage Rendering & Material Craft (主舞台渲染材质工艺)**:
   - **Default — Smart Match (智能匹配，推荐)**: Automatically selects the best-fit craft for the topic & visual style, with AO + Clearcoat/SSS/Anisotropy polish applied automatically.
   - **A. Hyper-Realistic PBR (超写实 PBR)**: Photo-grade metal/rock/glass/concrete, Albedo/Normal/Roughness/AO maps, IBL reflections.
   - **B. Studio CG Product Render (棚拍 CG 质感)**: Softbox lighting, Clearcoat glaze, strong AO contact shadows, Octane/C4D studio feel.
   - **C. Porcelain Clay Miniature (素瓷粘土 / 白模微缩沙盘)**: Clean satin ceramic/matte clay relying on staggered heights, bevels, and rich AO crevice shadows (never cheap unshaded flat boxes).
   - **D. Frosted Glass / X-Ray Cutaway (磨砂琉璃 / X-Ray 透视)**: Translucent refractive shell + Fresnel rim glow revealing internal mechanics or energy topology.
5. **Scope and Optional Details**:
   - Geographic scope / administrative level (check `assets/geojson/` for bundled offline boundaries) and optional capability extensions (Director Tour `剧本巡航`, 24h Temporal Replay `24h 回放`, 3D Tactical Perimeter Rings `战术封控圈`, HD Snapshot Export `导出快照`).

## Step 2: Universal Design Principles (Theme- and Style-Agnostic)

Apply these baseline standards to every cockpit regardless of industry or visual preset:

- **Full-Bleed Theme Background + Flat High-Detail Style-Matched Cards**: Anchor the entire 100vh viewport with a theme-matched full-screen background. Panels must be flat, translucent, and rich in style-native micro-details (top edge specular rim, subtle 3%–6% CSS micro-dot/grain texture—never SVG `feTurbulence`, gradient-fading hairline dividers, tabular hero typography, and monochrome bespoke SVG icons). **Strictly forbid lazy 4-corner L-brackets, plain unstyled boxes, and colorful system emojis.**
- **High-Depth Center Stage, Zero Flat Placeholders**: Prefer real 3D geometry or **part-level segmented & rigged 2.5D architecture** in the frameless center stage (G5 Agent City Charcoal places this stage at the upper right instead of center). For 2D/2.5D stages, **strictly forbid dropping a single flat static cutout PNG as the hero**.
- **Layout Varies by Style Preset**: G4 Sentinel Globe uses a left icon rail + three-column layout with the globe centered; G5 Agent City Charcoal is intentionally **off-center** — the 3D isometric city moves to the upper-right stage with a left card rail and bottom cards (no centered stage, no heavy title header). Follow the chosen style preset and `references/ui-layout-charts.md` Style-Specific Layout Presets.
- **Top Header Support-Only Rule**: Use a strict three-zone header (left org/scope pills, center title, right status/clock + Pure Map toggle). Any title decoration must sit strictly beneath the title to support it; never wrap/box the title or spill across left/right controls.
- **High-Craft Visual Assets**: Prefer image-generation tools for full-screen theme backgrounds and PBR/scene assets when needed, and use `assets/geojson/` for offline geographic truth.
- **Single-Screen Integrity**: Lock the viewport to `100vw x 100vh; overflow: hidden` with zero clipping, zero text truncation on ranking axes, and a one-click "Pure Map / Expand Panels" toggle.
- **Geographic Truth & Offline Assets for Real Cities & Regions (真实地理数据与离线兜底铁律)**: Whenever the user specifies a real city, province, or country 3D map (e.g., 南宁市, 广西), **STRICTLY FORBID** substituting an AI-generated stylized/fictional aerial image as the city shape. Always use **Three.js + real administrative GeoJSON (`ExtrudeGeometry`)**, prioritizing bundled offline files in `assets/geojson/` as the embedded zero-latency fallback (with online DataV / geojson.cn auto-upgrade when available in external mode). Default to clean matte/porcelain white-clay surfaces while offering optional user-selectable top textures.

## Step 3: Progressive Reference & Asset Loading

Load only the reference files and assets needed for the current user selection before writing code:

- **Intranet / Offline Import & Fusion (mandatory pre-flight in team/intranet mode)**:
  - Read `references/intranet-local-profile.md` FIRST (bundled, verified host mappings), plus `INSTALL.md` and `references/install-and-intranet-fusion.md`. For DataOps publishing follow the `artifact-app-authoring` contract; for non-spatial metric report pages use `data-dashboard` instead.
- **Center stage module (choose based on presentation mode)**:
  - For 3D Map / 3D Entity / 3D Earth / AR: Read `references/stage-3d-engine.md`.
  - For 2D / 2.5D Part-Rigged Parallax / Isometric / Live2D-Style Stage: Read `references/stage-2d-parallax.md`.
- **Reusable cockpit UI components (`components/`)**:
  - **DEFAULT basemap for cockpit pages in `police` industry scene (南宁市局 map service)**: Whenever a cockpit needs a real geographic basemap in the `police` scene (default when the platform setting is missing/unreachable; 南宁/广西 or any intranet map screen), Read `components/map-nanning.md` and use `CockpitUI.nanningMap(container, opts)`. It wraps `tile-map.js` (inline `vendor/leaflet@1.9.4/leaflet.css` + `leaflet.js` → `components/tile-map.js` → `components/map-nanning.js`) and defaults to the 南宁市局 vector tile service (EPSG:4490, center `[108.3664, 22.8177]`, zoom 10, 3–18) with automatic token fetch, cache and expiry refresh. **Base selection is automatic at runtime**: the built-in candidates are 「内网直连」 `http://71.30.82.91:8095` and 「边界代理」 `${location.origin}/maps` (the boundary nginx reverse proxy `location /maps/ { proxy_pass http://71.30.82.91:8095/; }`; the phone page shares the relay origin so `/maps/` is same-origin). `window.dshNative !== undefined` (Android 万相 App) or a narrow viewport (`matchMedia('(max-width: 767px)')` / `innerWidth <= 767`) tries 边界代理 first; otherwise PC intranet tries 内网直连 first; a ~1.5s reachability probe (token fetch or explicit token + `<img>` tile load, `probeTimeout` 1500ms) picks the candidate, a failure falls back to the other candidate, and the choice is remembered in `sessionStorage` key `dshmb-nanning-map-base`; a mode badge (底图：内网直连 / 底图：边界代理) shows the active base. `options.baseUrl` fixes one base (no probe) and `options.baseUrls` gives an explicit ordered candidate list; everything is overridable (`baseUrl`/`baseUrls`/`tokenUrl`/`tileUrl`/`token`/`center`/`zoom`/`poi`/...); pass `token` to skip fetching. **Degradation rule**: only when the Nanning service is truly unavailable (both candidate bases unreachable / token cannot be fetched / tiles keep failing) fall back to the default tile layer (`fallbackTileUrl` / `fallbackUrl`, empty → built-in offline grid tile rendered by `tile-map`, no public tile host) with the fallback badge, and `retryNanning()` re-probes and recovers; never degrade while token is obtained and tiles load. **POI stays independent**: `tile-map`'s `poiLayer`/search live on the same Leaflet map and `setTileUrl()` only swaps the tile layer, so POI remains visible/clickable/searchable in both Nanning and fallback modes. In `general` industry scene use `CockpitUI.map2D` with bundled GeoJSON or a deployment-configured tile service instead of forcing the Nanning service. The cockpit page must be served over HTTP or the map service reverse-proxied over HTTPS (HTTPS pages block http tiles as mixed content; the same-origin `/maps` boundary proxy avoids mixed content on phones).
  - For a zoomable basemap fed by an intranet **ArcGIS Server tile service** with POI overlay/search and GCJ-02/BD-09→WGS84 conversion: Read `components/map.md` (unified `CockpitUI.map`, four engines: MapLibre GPU primary / Leaflet CPU fallback / esri-leaflet / @arcgis/core hosted; inline the needed `vendor/` libs + `map-core.js` + adapters).
  - For 2D / 3D administrative map widgets with shared selection state: Read `components/maps.md` (inline `map-common.js` → `map-2d.js` → `map-3d.js`; 3D needs `window.THREE` r128 from `vendor/three@0.128.0/`).
  - For a standalone ArcGIS tile basemap (Leaflet only): Read `components/tile-map.md`.
  - For the particle-flow standby / idle screen (auto-idle, manual trigger, wake, dual rendering tiers): Read `references/particle-standby.md` (inline `components/particle-standby.js`).
  - Self-contained previews: `examples/nanning_default_map_preview.html` (default Nanning municipal basemap; enter baseUrl/token), `examples/map_preview.html` (empty service URL → 南宁市局 default basemap; enter an ArcGIS URL for the four-engine facade), `examples/component_preview.html` (standby + 2D 南宁底图 + 3D `map3D`), `examples/tile_map_preview.html` (empty service URL → 南宁市局 default basemap; enter an ArcGIS URL for generic `tileMap`). Fused style examples also expose the 2D Nanning basemap (floating 「2D 底图（南宁）」 entry) while keeping their 3D stage.
- **Complete standalone reference examples (`examples/`)**:
  - Read `examples/README.md` to inspect all **13 prompt-annotated reference cockpits** spanning General presets (`G1`–`G5`), Policing presets (`P1`–`P4`), and the all-in-one flagship cockpit (`examples/nanning_police_all_styles_flagship.html` with live 4-style switcher, 4-mode texture switcher, Director Tour, 24h Temporal Replay, 3D Tactical Perimeter Rings, and HD Snapshot Export).
- **Bundled offline assets (`assets/`)**:
  - Read `assets/README.md` for offline GeoJSON & optional texture conventions.
  - Load matching offline boundary files from `assets/geojson/` (`450100_nanning_full.geojson`, `450000_guangxi_full.geojson`, `100000_china_full.geojson`, `world_countries.geojson`, or any `{adcode}_{slug}_full.geojson`) and inline them directly into the standalone HTML (or bundle into the intranet build).
- **Always load for layout and charts**: Read `references/ui-layout-charts.md` for adaptive density layouts, Pure Map collapse/expand transitions, chart styling, and drawer rules.
- **Rendering & material craft**: Read `references/rendering-materials.md` to apply the selected (or smart-default) rendering craft and anti-plastic physical polish.
- **Asset pipeline (choose one based on available tools)**:
  - If an image generation tool is available: Read `references/assets-image-gen.md`.
  - If no image generation tool is available (or user requests pure-code SVG): Read `references/assets-svg-fallback.md`.
- **Scenario-Categorized Visual Style Preset (load at most one)**:
  - **General (`references/styles/general/`)**:
    - `references/styles/general/neo-chinese-ink.md`
    - `references/styles/general/gemini-aurora-dark.md`
    - `references/styles/general/celadon-ink-relief-dark.md`
    - `references/styles/general/sentinel-globe-dark.md` (G4)
    - `references/styles/general/agent-city-charcoal.md` (G5)
  - **Policing & Emergency (`references/styles/policing/`)**:
    - `references/styles/policing/daylight-tactical.md`
    - `references/styles/policing/palantir-monochrome.md`
    - `references/styles/policing/tactical-blueprint.md`
    - `references/styles/policing/satellite-ar-hud.md`
  - **Free-form / custom theme**: Do not load a preset file; synthesize a cohesive 80/15/5 or 70/22/8 palette tailored to the user's business domain.

## Step 4: Single-File Delivery and Automated Self-Audit

- **Quality-First Principle (视觉效果优先，不做降质瘦身)**: Inline all high-craft generated images, full-resolution offline GeoJSON boundaries (`assets/geojson/`), optional textures, and custom SVGs directly into a single self-contained HTML file (or host intranet bundle). Never sacrifice visual richness, boundary precision, or offline completeness to artificially shrink file size.
- **Automated Engineering Audit (`scripts/audit_cockpit.py`)**: Run `python3 scripts/audit_cockpit.py <output.html>` to verify `100vh` / `overflow: hidden` lock, Pure Map toggle presence, balanced tags, real GeoJSON presence, and zero forbidden traps (`feTurbulence`, `wireframe: true`, `PMREMGenerator`, blocked external tile hosts, system color emojis). In intranet mode, additionally verify zero public CDN leakage.
- **Component Integration Audit**: When a cockpit embeds the standby component, verify the header trigger, idle timer, wake-on-input, and that both rendering tiers move (Three.js+GLSL on WebGL2, Canvas 2D fallback). When it embeds the default Nanning basemap, verify `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js` are inlined in that order, the runtime base selection picks 边界代理 (`/maps`) or 内网直连 according to `window.dshNative`/narrow viewport or PC, falls back to the other candidate when the probe fails, remembers the choice in `sessionStorage` (`dshmb-nanning-map-base`), explicit `baseUrl`/`baseUrls` override automatic selection, explicit `token` bypasses fetching, a healthy token + tile load never triggers fallback, both candidates failing or token/tile failure degrades to the default tile layer with a status/badge instead of throwing, `retryNanning()` recovers, POI markers and search remain visible/clickable in both modes, and the page is served over HTTP (or the same-origin `/maps` boundary proxy / HTTPS proxy avoids mixed content). **Nanning transparency warning**: a no-session curl/headless client may receive a ~355-byte transparent placeholder PNG from the 南宁市局 tile service; `nanningMap` treats `<img>` `onload` as reachability without testing pixels, so do not infer a service failure from transparent pixels or a blank headless screenshot. Verify real rendering with a session-bearing browser, `map.mode === 'nanning'`, and no persistent `tileerror` (see `components/map-nanning.md`). When it embeds the map facade, verify the chosen engine renders tiles + POI and `auto` degrades to Leaflet without WebGL2. The `@arcgis/core` engine is **hosted-only** (ESM+assets over http, not inlined; provision via `scripts/provision-arcgis.mjs` to a static host); MapLibre raster tiles require server CORS or same-origin, else use the Leaflet/esri tier. See `components/map-nanning.md`, `components/map.md` and `references/particle-standby.md`.
- **Visual Screenshot Audit**: Render full-screen screenshots and verify zero console errors, accurate north-up map orientation (for maps), full label visibility (`interval: 0`), zero header overlap, unobstructed clickable stage mechanisms, and clean 100vh fit across `1280x720` and `1920x1080` before presenting.

## Gotchas

- **Blind Verbatim Unpacking in Intranet**: Never drop standalone public-CDN HTML conventions unchanged into an intranet production repository. Always run the 5-point fusion audit (`references/install-and-intranet-fusion.md`) first.
- **Style vs. Subject Confusion**: A visual style defines the rendering technique, never an irrelevant subject. Depict domain-authentic imagery using the chosen aesthetic.
- **Forcing Busy Textures on Simple Polygons**: Do not blindly slap noisy satellite or contour textures onto extruded polygons by default—default to clean matte/porcelain white-clay blocks with bevels and staggered heights, and expose surface textures as an optional user choice.
- **Low-Poly Code-Only NPR Trap**: Never force 3D-to-2D cel/ink shading onto coarse procedural primitive meshes. NPR is archived in `references/archive/npr-3d-to-2d-archived.md` and disabled by default.
- **Cheap Unshaded White Box vs. Porcelain Clay Render**: Flat unshaded white blocks with zero lighting are forbidden. Pair matte/porcelain clay tones with directional key/rim lights, beveled side walls, and soft AO contact shadows.
- **WebGL 1px Line Trap**: Native `THREE.Line` clamps to `1px` in most browsers. Always use geometry-based thin tubes or ribbons for visible 3D sub-district boundaries.
- **Inverted North-South Map**: Applying `rotation.x = -Math.PI / 2` to a `THREE.Shape` already maps `+y` to `-Z` (north/up). Never negate latitude twice.
