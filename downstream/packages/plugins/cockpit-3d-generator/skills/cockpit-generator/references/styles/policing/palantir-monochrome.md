# Policing Preset 2: Palantir Silent Ops / Monochrome Tactical (单色极简实战态 · 塔台静音流)

**Best For**: 24/7 duty command rooms, intelligence analysis, anti-fraud & homicide prevention monitoring, and high-cognitive-load operational triage where visual noise causes fatigue.

## 1. Palette Discipline (90 / 7 / 3)

- **90% Charcoal Obsidian & Cool Slate Monochrome**: Canvas base `#090B0E` to `#0E1117`. Cards use matte dark slate (`rgba(17, 20, 26, 0.86)` + `backdrop-filter: blur(16px)`) with hairline borders (`rgba(255, 255, 255, 0.08)`). **Strictly forbid neon blue/cyan/purple glow or decorative gradients.**
- **7% Neutral White & Cool Gray Telemetry**: Primary text `#F8FAFC`, secondary `#94A3B8`, muted metadata `#64748B`, neutral trend lines in crisp `#E2E8F0` / `#94A3B8`.
- **<= 3% Signal-Only Anomaly Pop**: Reserve saturated color exclusively for real anomalies — high-contrast crimson `#EF4444` for active 110 emergencies and amber `#F59E0B` for priority tracking targets. Everything normal stays silent monochrome.

## 2. 3D Stage & Surface Material Craft

- **Default Surface (Matte Cool-Slate Solid / 冷灰静音素模)**: Extrude staggered sub-districts in matte charcoal-slate (`#1E242E` to `#28303D`, `roughness: 0.72`, `metalness: 0.15`) with subdued hairline district rims (`#475569`). Only the active incident district highlights with a crisp crimson perimeter (`#EF4444`) and elevated red/amber dual-layer risk pillars.
- **Optional User-Selectable Textures**: If the user requests surface texture, restrict it to ultra-low-contrast dark micro-grain or faint monochrome coordinate ticks so anomalies remain the sole visual magnet.
- **Controlled Rim Lighting**: Soft neutral-white rim light to define 3D block bevels cleanly against the dark void without colorful specular spill.

## 3. Card & Chart Styling

- **Silent-Ops Precision Cards**: Clean 1px structural dividers, crisp white pill active controls (`#F8FAFC` bg / `#090B0E` text), zero decorative glow, zero 4-corner L-brackets.
- **Charts**: Monochrome silver/white trend curves (`#E2E8F0`) on ultra-faint dark gridlines; bar/donut charts highlight only the top alert tiers in crimson/amber while keeping baseline tiers in muted slate gray (`#475569` / `#64748B`).

## Default Map Integration（默认地图接入）

- **3D 地图（保留）**：主舞台继续使用现有 3D 地图（`CockpitUI.map3D` 或本风格的三维行政区/地球底图），不替换为 2D 瓦片。
- **2D 地图（默认）**：任何 2D 底图/2D 视图一律用 `CockpitUI.nanningMap`（详见 `components/map-nanning.md`，南宁市局矢量瓦片服务，EPSG:4490，自动令牌/续期；自包含预览见 `examples/nanning_default_map_preview.html`）。按该文档内联 `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js`。参考示例已内联该组件（如 `examples/component_preview.html` 的 2D 视图，以及风格示例右下角「2D 底图（南宁）」入口）。
- **降级与 POI**：仅当令牌拉不到、瓦片连续失败或内网不可达时，才降级到默认瓦片底图（`fallbackTileUrl` / `fallbackUrl`，留空用内置离线网格瓦片，不引入公网地址）；南宁接口正常（令牌拿到且瓦片加载成功）时绝不降级。POI 图层与搜索独立于底图，降级前后照常显示、点击与搜索（`tile-map` 的 `poiLayer` 独立挂在同一张 Leaflet 地图上）。
- **混合内容**：驾驶舱页面须通过 HTTP 提供，或把地图服务（瓦片与令牌接口）反向代理到 HTTPS 后再用 `baseUrl`/`tileUrl`/`tokenUrl` 指向代理。
