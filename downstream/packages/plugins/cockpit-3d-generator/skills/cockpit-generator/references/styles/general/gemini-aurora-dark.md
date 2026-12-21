# Preset Style: Deep-Space Future Tech / Gemini Aurora Light Field (深空未来科技风)

Apply this visual language when the user selects the Deep-Space Future Tech / Gemini Aurora preset.

## 1. Strict Single-Light-Field Palette (80 / 15 / 5)

Avoid chaotic rainbow or loud cyberpunk palettes. Maintain extreme chromatic discipline:

- **80% Obsidian Deep Space & Smoked Glass**: Canvas base `#05070B` to `#0A0E16`. Panels use large-radius (`16px`) smoked frosted glass (`rgba(12, 16, 24, 0.66)` + `backdrop-filter: blur(18px)`).
- **15% Single Primary Light-Field Spectrum**: Lock the entire screen's ambient glow, dot-matrix bloom, progress beams, and multi-series charts to one cool spectrum: **deep cobalt `#1D4ED8` -> electric blue `#3B82F6` -> ice blue `#93C5FD` -> tiny overexposed pure-white core `#FFFFFF`**.
- **<= 5% Restrained Alert Accent**: Use translucent coral red (`#F43F5E`) solely for genuine high-risk anomalies or warning pulses. **Strictly forbid overusing bright gold, yellow, neon green, or multi-color rainbow clashes.**

## 2. Four-Layer Physical CSS Light Field (Core Signature)

Never render flat, uniformly bordered dark gray boxes. Equip every card with a real physical light-field stack in pure CSS (plus lightweight cursor coordinates):

1. **Overexposed Specular Core**: Place a tiny pure-white light core (`#FFFFFF`) at each card's active focal point (such as a progress beam tip, below the hero number, or the corner facing the center stage).
2. **Asymmetric Aurora Spill**: Radiate multi-layer cobalt `radial-gradient` blooms (`mix-blend-mode: screen`) across 35%-50% of the card while leaving the backlit side in deep charcoal. Allow a soft outer halo (`::after`) to spill subtly beyond the card border onto the dark canvas and adjacent edges.
3. **Lit Dot-Matrix Mask**: Overlay a fine `5px x 5px` dot grid (`radial-gradient(rgba(147,197,253,0.55) 1px, transparent 1px)`) clipped with `mask-image: radial-gradient(circle at <light-pos>, black 0%, transparent 65%)` so dots illuminate only where struck by light and fade organically into darkness.
4. **Directional Rim Lighting**: Use gradient borders (`mask-composite: exclude`) so glass edges facing the light source and top edge catch crisp electric-blue/silver hairline highlights while shadowed sides vanish into black. Track `pointermove` via `--mx, --my` CSS variables to cast subtle interactive rim reflections across hovered and neighboring cards.

## 3. Header, Typography, and Beam Charts

- **Meteor-Beam Title Support**: Render the center title in clean light sans-serif (`Inter` / `SF Pro` / `Noto Sans SC`, `#F8FAFC`). Support it strictly from below with a razor-thin horizontal meteor light beam (pure-white center node tapering into cobalt lines with soft downward aurora spill).
- **Oversized Tabular Hero Numbers**: Display primary KPIs in large, refined pure-white tabular numerals with muted smaller units (`#64748B`). Place monochrome thin-line silver icons inside dark rounded-square micro-containers (`border: 1px solid rgba(255,255,255,0.12)`).
- **Monochrome-Spectrum ECharts**: Differentiate multi-series data using luminance and opacity steps within the cobalt-to-ice-white spectrum (never rainbow bars). Style horizontal ranking bars as razor-thin laser beams ending in a pure-white overexposed dot and localized dot-matrix bloom.

## 4. 3D Map Styling & Optional Atmosphere Modes

- **3D Dark Relief & Borders**: Map obsidian-charcoal elevation relief PBR textures onto staggered sub-district blocks with dark metallic side walls. Render normal boundaries as fine ice-blue/white glowing strips (`#BAE6FD` / `#60A5FA`, ~`1.5px-2px`) with soft cobalt halo; high-risk boundaries in coral red (`#FB7185`).
- **Atmosphere Option A (Minimal Precision, Default)**: Ultra-subtle breathing micro-dot matrix and fine silver-blue dust between the backdrop and 3D stage.
- **Atmosphere Option B (Bokeh Depth-of-Field + Frosted Aurora Haze, Optional)**: Add layered same-spectrum cobalt/ice-white out-of-focus Bokeh light orbs near viewport edges and slow-drifting frosted aurora haze (`filter: blur`) while keeping foreground data crisp and uncluttered.

## Default Map Integration（默认地图接入）

- **3D 地图（保留）**：主舞台继续使用现有 3D 地图（`CockpitUI.map3D` 或本风格的三维行政区/地球底图），不替换为 2D 瓦片。
- **2D 地图（默认）**：任何 2D 底图/2D 视图一律用 `CockpitUI.nanningMap`（详见 `components/map-nanning.md`，南宁市局矢量瓦片服务，EPSG:4490，自动令牌/续期；自包含预览见 `examples/nanning_default_map_preview.html`）。按该文档内联 `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js`。参考示例已内联该组件（如 `examples/component_preview.html` 的 2D 视图，以及风格示例右下角「2D 底图（南宁）」入口）。
- **降级与 POI**：仅当令牌拉不到、瓦片连续失败或内网不可达时，才降级到默认瓦片底图（`fallbackTileUrl` / `fallbackUrl`，留空用内置离线网格瓦片，不引入公网地址）；南宁接口正常（令牌拿到且瓦片加载成功）时绝不降级。POI 图层与搜索独立于底图，降级前后照常显示、点击与搜索（`tile-map` 的 `poiLayer` 独立挂在同一张 Leaflet 地图上）。
- **混合内容**：驾驶舱页面须通过 HTTP 提供，或把地图服务（瓦片与令牌接口）反向代理到 HTTPS 后再用 `baseUrl`/`tileUrl`/`tokenUrl` 指向代理。
