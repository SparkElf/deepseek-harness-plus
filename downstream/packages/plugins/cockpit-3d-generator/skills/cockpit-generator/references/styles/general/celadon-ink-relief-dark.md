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
