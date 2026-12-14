# Bundled Offline Assets (`assets/`)

English | [中文](README.zh.md)

This directory follows the standard skill `assets/` specification for static resources bundled directly inside `cockpit-3d-generator` so generated cockpits remain reliable in offline, intranet, or sandboxed Canvas environments.

## 1. Offline Administrative & Global GeoJSON (`assets/geojson/`)

- **Naming Convention**: `{adcode}_{slug}_full.geojson` (or `world_countries.geojson` for global) — standard GeoJSON `FeatureCollection`, UTF-8. DataV-derived boundaries are **GCJ-02** longitude/latitude (see `../references/intranet-local-profile.md` §1; the authoritative business coordinate system is deferred — convert overlays before mixing with WGS84/CGCS2000 data).
- **Bundled Official Datasets**:
  - `450100_nanning_full.geojson` (94 KB) — Nanning City (南宁市, `adcode: 450100`) 12 districts & counties (AliCloud DataV boundary). **Team-default eligible** (city level, attributed).
  - `450000_guangxi_full.geojson` (165 KB) — Guangxi Zhuang Autonomous Region (广西壮族自治区, `adcode: 450000`) 14 prefecture-level cities (AliCloud DataV boundary). **Team-default eligible** (province level, attributed).
  - `100000_china_full.geojson` (569 KB) — China (全国, `adcode: 100000`) 34 provincial-level regions + South China Sea ten-dash line (AliCloud DataV boundary). **Deferred from team defaults** pending 审图号 compliance review (D5); personal/external mode only.
  - `world_countries.geojson` (251 KB) — Global 180 countries & territories. **Deferred from team defaults** pending boundary compliance review (D5); personal/external mode only.
- **How to Add Other Cities or Provinces**:
  - Obtain an official province/city/district boundary file and drop it into `assets/geojson/` using the `{adcode}_{slug}_full.geojson` pattern. In team/intranet mode use compliant sources (天地图/民政部) with 审图号 attribution; do not embed unreviewed national-boundary material.
  - When generating a 3D map cockpit for a matching region, read the local file from `assets/geojson/` and embed it inline as the zero-latency offline boundary. **Team/intranet mode does not fetch online upgrades** — the inline fallback is authoritative (zero external request). The personal/external prototype mode may optionally allow a live upgrade, but the fused examples ship with it disabled.

## 2. Optional Map Surface Textures

By default, 3D extruded administrative blocks render in **clean matte solid / porcelain white-clay finish (纯色哑光素模 / 素瓷白模)** with beveled edges, staggered elevations, and directional studio lighting—keeping boundaries, heat pillars, and dispatch arcs crisp and distraction-free.

When the user opts in to a textured map surface, generate or bind one of the following optional top-surface texture modes (or expose a live switcher pill on the stage):

1. **Matte Solid / Porcelain Clay (纯色哑光素模，默认)**: Zero visual clutter; relies on staggered heights, edge bevels, soft ambient occlusion, and glowing rims.
2. **Topographic Contour Grid (战术等高线网格纹理)**: Procedural high-DPI canvas contour isolines + coordinate grid lines (ideal for `tactical-blueprint`).
3. **Darkened Aerial / Satellite Imagery (暗调实景航拍纹理)**: Desaturated, low-luminance night/twilight aerial city texture projected via world-space UVs (ideal for `satellite-ar-hud`).
4. **Fine Ceramic / Paper Grain (微噪素瓷 / 宣纸肌理)**: Subtle micro-bump normal/roughness texture for tactile depth without washing out labels (ideal for `neo-chinese-ink` and `daylight-tactical`).
