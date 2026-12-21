# Preset Style: Celadon Ink Relief Dark (青灰高程浮雕暗调风 · 夜雾天青)

Apply this visual language when the user wants a restrained, dark-mode Eastern mineral / celadon ink-wash aesthetic with 3D topographic elevation relief and zero neon glare.

**Best For**: Energy & wind-power operations, hydrology/geology monitoring, regional economic & infrastructure command cockpits, and nighttime dark-room screens that require calm visual legibility rather than high-saturation cyberpunk glow.

## 1. Palette Discipline (82 / 14 / 4)

- **82% Deep Ink-Slate & Night-Mist Canvas**: Radial canvas base `#15242E` (center) -> `#0D161D` (mid) -> `#080D11` (edge), anchored by `--ink-bg: #0A1015`. Panels use smoked ink-glass (`rgba(13, 22, 28, 0.80)` + `backdrop-filter: blur(14px)`) with hairline celadon borders (`rgba(139, 189, 196, 0.18)`), soft deep elevation shadow (`0 12px 36px rgba(3, 8, 12, 0.45)`), and a faint top specular rim (`inset 0 1px 0 rgba(190, 228, 232, 0.06)`).
- **14% Celadon Ceramic & Mist Typography**: Primary accent in muted celadon cyan (`#78C8D0` / `#8FDCE3` / `#A4D8DD`), mist-white primary text (`#DCE9EC` / `#E5F1F3`), and cool slate muted labels (`#7E99A3`).
- **<= 4% Restrained Status Accents**: Reserve warm amber (`#F59E0B`) for loading/caution states and soft emerald/coral only for genuine threshold alerts. **Strictly forbid harsh neon blues, magentas, or saturated rainbow charts.**

## 2. 3D Stage & Procedural Cyan-Gray Elevation Relief Craft

- **Procedural Ink-Wash Elevation Relief (`青灰渐变高程浮雕纹理`)**: Extrude real administrative GeoJSON districts with staggered heights and drape a deterministic FBM/value-noise topographic hillshade texture tinted in cool ink-wash cyan-gray (`#D9EFF2` for active/key districts, `#A3BCC2` for secondary districts) paired with deep mineral-slate emissive (`#0B1F26` / `#050C10`, `emissiveIntensity: 0.42–0.45`).
- **Mineral Side Walls & Crisp Rims**: Render extruded side walls in deep ink-slate (`#16262F`) and district boundaries in crisp celadon (`#8FD6DC` active / `#567882` secondary) so administrative silhouettes remain razor-sharp over the relief.
- **Calm Three-Point Mineral Lighting**: Pair a cool mist hemisphere light (`#CBE8EC` sky / `#101C24` ground, `0.78`), soft pale-cyan directional key light (`#E5F5F7`, `0.95`), and celadon rim light (`#66B8C4`, `0.45`) with subtle concentric base rings (`#5EA5B0`, opacity `0.16`).
- **Interactive Telemetry & Camera Presets**: Provide oblique panorama vs. orthographic top-down camera toggles, relief/label/streamline layer switches, and district drill-down highlight (`emissive: #1B4C57`, `emissiveIntensity: 0.72`).

## 3. Card, Header & Chart Styling

- **Architectural Restraint Cards**: Flat translucent ink-glass cards (`rgba(18, 30, 38, 0.62)`) accented with a refined celadon top specular hairline (`inset 0 1px 0 rgba(143, 220, 227, 0.22)`), gradient-fading hairline sub-dividers, and subtle 3% CSS mineral dot-grid texture — strictly zero 4-corner L-brackets and zero system color emojis.
- **Compact Utility Header**: Left brand badge + domain subtitle with geographic coordinates; right GeoJSON status pill, district selector, period switcher (`年度 / 季度 / 月度`), and one-click `纯净底图` panel toggle.
- **Monochrome Celadon Charts**: Render Chart.js / ECharts series in celadon-to-slate tonal steps (`#8FDCE3`, `#78C8D0`, `#567882`) over ultra-faint gridlines (`rgba(139, 189, 196, 0.08)`), using `tabular-nums` for all numeric KPIs and tooltips.

## Default Map Integration（默认地图接入）

- **3D 地图（保留）**：主舞台继续使用现有 3D 地图（`CockpitUI.map3D` 或本风格的三维行政区/地球底图），不替换为 2D 瓦片。
- **2D 地图（默认）**：任何 2D 底图/2D 视图一律用 `CockpitUI.nanningMap`（详见 `components/map-nanning.md`，南宁市局矢量瓦片服务，EPSG:4490，自动令牌/续期；自包含预览见 `examples/nanning_default_map_preview.html`）。按该文档内联 `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js`。参考示例已内联该组件（如 `examples/component_preview.html` 的 2D 视图，以及风格示例右下角「2D 底图（南宁）」入口）。
- **降级与 POI**：仅当令牌拉不到、瓦片连续失败或内网不可达时，才降级到默认瓦片底图（`fallbackTileUrl` / `fallbackUrl`，留空用内置离线网格瓦片，不引入公网地址）；南宁接口正常（令牌拿到且瓦片加载成功）时绝不降级。POI 图层与搜索独立于底图，降级前后照常显示、点击与搜索（`tile-map` 的 `poiLayer` 独立挂在同一张 Leaflet 地图上）。
- **混合内容**：驾驶舱页面须通过 HTTP 提供，或把地图服务（瓦片与令牌接口）反向代理到 HTTPS 后再用 `baseUrl`/`tileUrl`/`tokenUrl` 指向代理。
