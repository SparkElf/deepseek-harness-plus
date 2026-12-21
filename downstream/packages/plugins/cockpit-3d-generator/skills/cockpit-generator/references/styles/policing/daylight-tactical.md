# Policing Preset 1: Daylight Tactical / Police Blue-White (警蓝浅色政务态 · 冰川蓝白)

**Best For**: Daytime command halls, municipal government briefings, 110 dispatch centers with bright ambient lighting, and official inspection presentations.

## 1. Palette Discipline (80 / 15 / 5)

- **80% Glacier Silver-White & Light Frosted Glass**: Canvas base `#ECF2F8` to `#F6F9FC`. Cards use crisp translucent frosted white (`rgba(255, 255, 255, 0.84)` + `backdrop-filter: blur(18px)`), subtle slate border (`rgba(15, 23, 42, 0.08)`), and soft diffused drop shadow (`0 12px 32px rgba(15, 23, 42, 0.07)`).
- **15% Police Cobalt & Ink Slate**: Primary accent `#1D4ED8` / `#2563EB` (active states, selected district rim, primary chart series); typography in deep ink `#0F172A` with secondary labels in `#475569` / `#64748B`.
- **<= 5% High-Contrast Alert Accents**: Alert crimson `#DC2626` for active priority incidents, amber `#D97706` for secondary warnings, emerald `#059669` for compliant SLA metrics.

## 2. 3D Stage & Surface Material Craft

- **Default Surface (Clean Porcelain White-Clay / 素瓷白模)**: Extrude staggered sub-districts in satin cool-white / pale-slate ceramic (`#E2E8F0` to `#CBD5E1`, `roughness: 0.42`, `clearcoat: 0.25`) with darker bevel side walls (`#94A3B8`) and crisp slate-blue outlines (`#475569`, selected district in `#1D4ED8`).
- **Optional User-Selectable Textures**: If the user requests a textured top surface, offer subtle ceramic micro-grain or light blueprint isolines while preserving high label contrast.
- **Studio Daylight Lighting**: Soft overhead key light + cool sky hemisphere fill + subtle ground contact shadow ring so white-clay extrusions read with sculptural depth rather than flat white boxes.

## 3. Card & Chart Styling

- **Flat High-Detail Light Cards**: Top-edge pure-white specular highlight (`inset 0 1px 0 rgba(255,255,255,0.95)`), ultra-subtle 3% dot-grid micro-texture, monochrome SVG icons in pale blue-gray rounded badges, tabular hero numbers (`font-variant-numeric: tabular-nums`), zero 4-corner L-brackets.
- **Charts**: Clean white-canvas Chart.js / ECharts with soft cobalt area gradient, crisp gridlines (`rgba(15,23,42,0.06)`), and clear color separation between alert red, warning amber, and police blue.

## Default Map Integration（默认地图接入）

- **3D 地图（保留）**：主舞台继续使用现有 3D 地图（`CockpitUI.map3D` 或本风格的三维行政区/地球底图），不替换为 2D 瓦片。
- **2D 地图（默认）**：任何 2D 底图/2D 视图一律用 `CockpitUI.nanningMap`（详见 `components/map-nanning.md`，南宁市局矢量瓦片服务，EPSG:4490，自动令牌/续期；自包含预览见 `examples/nanning_default_map_preview.html`）。按该文档内联 `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js`。参考示例已内联该组件（如 `examples/component_preview.html` 的 2D 视图，以及风格示例右下角「2D 底图（南宁）」入口）。
- **降级与 POI**：仅当令牌拉不到、瓦片连续失败或内网不可达时，才降级到默认瓦片底图（`fallbackTileUrl` / `fallbackUrl`，留空用内置离线网格瓦片，不引入公网地址）；南宁接口正常（令牌拿到且瓦片加载成功）时绝不降级。POI 图层与搜索独立于底图，降级前后照常显示、点击与搜索（`tile-map` 的 `poiLayer` 独立挂在同一张 Leaflet 地图上）。
- **混合内容**：驾驶舱页面须通过 HTTP 提供，或把地图服务（瓦片与令牌接口）反向代理到 HTTPS 后再用 `baseUrl`/`tileUrl`/`tokenUrl` 指向代理。
