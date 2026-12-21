# Policing Preset 4: Satellite / Air-Ground AR Fusion HUD (实景卫星 / 空地 AR 融合 HUD)

**Best For**: Police drone (UAV) air-ground patrol integration, checkpoint optical recognition (ANPR), traffic & crowd aerial monitoring, and live tactical field command.

## 1. Palette Discipline (80 / 15 / 5)

- **80% Night-Vision Deep Teal-Black**: Canvas base `#050C11` to `#09151C`. Cards use dark translucent HUD glass (`rgba(7, 19, 26, 0.84)` + `backdrop-filter: blur(16px)`) with crisp cyan-teal hairline borders (`rgba(34, 211, 238, 0.22)`).
- **15% Tactical Cyan-Teal HUD**: Primary HUD accent `#06B6D4` / `#22D3EE` for administrative boundaries, UAV telemetry readouts, active pill toggles, and optical reticle indicators.
- **<= 5% Target Lock & Alert Accents**: Alert red `#F43F5E` for locked priority incidents and amber `#F59E0B` for patrol/surveillance vectors.

## 2. 3D Stage & Surface Material Craft

- **Default Surface (Clean Dark-Teal Matte Solid / 暗青素模) + Optional Darkened Satellite Texture**:
  - Default mode uses clean dark-teal/obsidian extruded blocks (`#0D222D` to `#132F3E`) with luminous cyan-teal rims (`#22D3EE`) so administrative silhouettes and air-ground overlays remain razor-sharp.
  - **Optional Satellite Imagery Texture (Style Signature)**: Offers a darkened, desaturated aerial/satellite night-city texture projected via world-space UVs across the extruded city geometry (selectable via stage texture toggle or pre-flight option).
- **Air-Ground HUD Signature**: Include a compact live UAV / checkpoint telemetry strip inside the tactical-forces panel (e.g., `UAV-04 · ALT 142m · LIVE`, optical plate verification status, and WGS84 coordinates) without cluttering the 3D center stage.

## 3. Card & Chart Styling

- **Optical HUD Cards**: Clean monospace telemetry tags (`LIVE`, coordinates, altitude), cyan-teal top highlight, zero 4-corner L-brackets, zero system emojis.
- **Charts**: Cyan-teal luminous curves and bars paired with alert coral-red and amber warning segments.

## Default Map Integration（默认地图接入）

- **3D 地图（保留）**：主舞台继续使用现有 3D 地图（`CockpitUI.map3D` 或本风格的三维行政区/地球底图），不替换为 2D 瓦片。
- **2D 地图（默认）**：任何 2D 底图/2D 视图一律用 `CockpitUI.nanningMap`（详见 `components/map-nanning.md`，南宁市局矢量瓦片服务，EPSG:4490，自动令牌/续期；自包含预览见 `examples/nanning_default_map_preview.html`）。按该文档内联 `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js`。参考示例已内联该组件（如 `examples/component_preview.html` 的 2D 视图，以及风格示例右下角「2D 底图（南宁）」入口）。
- **降级与 POI**：仅当令牌拉不到、瓦片连续失败或内网不可达时，才降级到默认瓦片底图（`fallbackTileUrl` / `fallbackUrl`，留空用内置离线网格瓦片，不引入公网地址）；南宁接口正常（令牌拿到且瓦片加载成功）时绝不降级。POI 图层与搜索独立于底图，降级前后照常显示、点击与搜索（`tile-map` 的 `poiLayer` 独立挂在同一张 Leaflet 地图上）。
- **混合内容**：驾驶舱页面须通过 HTTP 提供，或把地图服务（瓦片与令牌接口）反向代理到 HTTPS 后再用 `baseUrl`/`tileUrl`/`tokenUrl` 指向代理。
