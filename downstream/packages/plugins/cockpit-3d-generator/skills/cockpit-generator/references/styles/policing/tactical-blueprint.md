# Policing Preset 3: Tactical Blueprint / Contour War-Room (硬核战术沙盘风 · 等高线推演)

**Best For**: Major event security rehearsals, SWAT / special-duty perimeter planning, cross-district emergency dispatch drills, and tactical war-room briefings.

## 1. Palette Discipline (78 / 16 / 6)

- **78% Deep Navy Blueprint & Matte Steel**: Canvas base `#06101F` to `#0A1931` overlaid with a faint technical coordinate grid (`rgba(59, 130, 246, 0.10)`). Cards use deep navy translucent glass (`rgba(9, 20, 40, 0.84)`) with crisp engineering hairline borders (`rgba(96, 165, 250, 0.24)`).
- **16% Cobalt Blueprint & Ice White**: Cobalt blue `#1D4ED8` / `#3B82F6` for active tactical pills, district terrain tone, and trajectory vectors; crisp `#E0F2FE` / `#FFFFFF` for coordinate ticks and borders.
- **<= 6% Tactical Deployment Accents**: Crimson `#EF4444` for containment zones / priority incidents and amber `#F59E0B` for rapid-response dispatch arcs.

## 2. 3D Stage & Surface Material Craft

- **Default Surface (Clean Cobalt Matte Solid / 哑光钴蓝素模) + Optional Contour Grid Texture**:
  - Default mode uses clean matte cobalt-navy extrusions (`#0F2B5B` to `#173B7A`) with crisp ice-white borders (`#CBD5E1` / `#93C5FD`) and a tactical coordinate floor grid beneath the city.
  - **Optional Contour Texture (Style Signature)**: Offers a procedural topographic contour-line & coordinate-mesh top texture for users who want the classic military/engineering sandtable look (selectable via stage texture toggle or pre-flight option).
- **Tactical Overlays**: Concentric radar range rings on the base plane, crisp 3D parabolic dispatch arcs with traveling white/amber light beads, and high-visibility containment rings.

## 3. Card & Chart Styling

- **Blueprint Engineering Cards**: Monospaced numeric indices (`01 · DISPATCH TELEMETRY`), subtle dashed hairline sub-dividers (`border-bottom: 1px dashed rgba(96,165,250,0.22)`), cobalt active pills, zero 4-corner L-brackets.
- **Charts**: Electric-blue / sky-blue lines and bars paired with crimson/amber priority highlights against clean engineering gridlines.

## Default Map Integration（默认地图接入）

- **3D 地图（保留）**：主舞台继续使用现有 3D 地图（`CockpitUI.map3D` 或本风格的三维行政区/地球底图），不替换为 2D 瓦片。
- **2D 地图（默认）**：任何 2D 底图/2D 视图一律用 `CockpitUI.nanningMap`（详见 `components/map-nanning.md`，南宁市局矢量瓦片服务，EPSG:4490，自动令牌/续期；自包含预览见 `examples/nanning_default_map_preview.html`）。按该文档内联 `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js`。参考示例已内联该组件（如 `examples/component_preview.html` 的 2D 视图，以及风格示例右下角「2D 底图（南宁）」入口）。
- **降级与 POI**：仅当令牌拉不到、瓦片连续失败或内网不可达时，才降级到默认瓦片底图（`fallbackTileUrl` / `fallbackUrl`，留空用内置离线网格瓦片，不引入公网地址）；南宁接口正常（令牌拿到且瓦片加载成功）时绝不降级。POI 图层与搜索独立于底图，降级前后照常显示、点击与搜索（`tile-map` 的 `poiLayer` 独立挂在同一张 Leaflet 地图上）。
- **混合内容**：驾驶舱页面须通过 HTTP 提供，或把地图服务（瓦片与令牌接口）反向代理到 HTTPS 后再用 `baseUrl`/`tileUrl`/`tokenUrl` 指向代理。
