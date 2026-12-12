# Center 3D Stage Engineering Reference

Use Three.js as the unified 3D rendering engine for single-file stability and full material/lighting freedom. Keep the center stage completely frameless (`background: transparent`) so it blends seamlessly with the full-screen background.

## 1. 3D Real Administrative Boundary Map (Default Mode)

- **Geographic Truth & Offline Assets Discipline (真实地理数据与离线兜底铁律)**:
  - **City/Province/District 3D Map (Standalone Default)**: Whenever the user names a real city, province, or region (e.g., 南宁市), **NEVER** substitute an AI-generated stylized aerial image pretending to be that city's shape, and **NEVER** hand-code crude 10-vertex polygons.
  - **Offline-First `assets/geojson/` Lookup**: Always check `assets/geojson/{adcode}_{slug}_full.geojson` inside the skill package first (e.g., `assets/geojson/450100_nanning_full.geojson`) and inline it directly into the HTML as a zero-latency offline fallback. When running in an online browser, attempt a non-blocking live upgrade from AliCloud DataV (`https://geo.datav.aliyun.com/areas_v3/bound/{adcode}_full.json` with `{ referrerPolicy: "no-referrer" }`) or `https://geojson.cn/api/china/{adcode}.json`, and fall back seamlessly to the bundled `assets/geojson/` data when offline.
  - **Street-Level Real 3D Buildings (Production Deployment Only)**: True building-by-building 3D city models require production-hosted 3D Tiles / OSM / official GIS services; do **not** default to `deck.gl` + external keyless vector tile servers in single-file Canvas prototypes where tile CORS/rate limits or flat box styling degrade visual quality.
  - **AI Painted Relief Boundary**: Reserve image-gen top-down PBR relief exclusively for **localized scenic/hydraulic sites** (e.g., a single dam, scenic valley, or conceptual industrial park) where a real administrative silhouette is not the subject—never for a named city's full administrative map.
- **Accurate Aspect Ratio and North-Up Orientation**:
  - Apply longitude scale correction using `Math.cos(centerLat * Math.PI / 180)` to prevent horizontal stretching.
  - Guarantee final world coordinates place higher latitudes (North) at `-Z` (top/far), lower latitudes (South) at `+Z` (bottom/near), higher longitudes (East) at `+X` (right), and lower longitudes (West) at `-X` (left).
  - When constructing `THREE.Shape` in XY and rotating with `mesh.rotation.x = -Math.PI / 2`, keep `y = +(lat - centerLat) * scale` without negating `y`.
- **Staggered Sub-District Elevation & Surface Texture Options (错落高度台地与可选纹理)**:
  - Never extrude all sub-districts to the exact same flat height.
  - Extrude each sub-district as an independent `Mesh` with distinct `depth` (for example `0.28` to `0.75` based on terrain baseline plus core business weight) and `bevelEnabled: true`. Physical height steps, beveled rims, and directional studio lighting distinguish regions far more naturally than flat lines alone.
  - **Default Surface — Clean Matte / Porcelain White-Clay Solid (默认素模 / 白模质感)**: By default, render extruded sub-district tops in clean style-matched matte or satin porcelain clay (relying on directional key/rim lighting, bevel highlights, and soft AO rather than forcing busy textures onto every polygon).
  - **Optional User-Selectable Surface Textures (可选底图纹理)**: Offer users optional top-surface textures (via pre-flight selection or a lightweight stage texture switcher) when they want extra surface richness:
    - `素模纯色` (Clean Matte / Porcelain Clay — **Default**)
    - `等高线网格` (Procedural Topographic Contour & Coordinate Grid)
    - `暗调实景航拍` (Desaturated Dark Aerial / Satellite Imagery via world-space UVs)
    - `微噪陶瓷肌理` (Subtle Ceramic / Ink-Paper Micro-Grain)
- **Always-Visible Glowing Sub-District Boundaries + Labels**:
  - Do not rely on `THREE.Line` alone (WebGL hardware clamps `linewidth` to `1px`).
  - Build crisp, controlled-width boundary strips (`TubeGeometry`, narrow `Ribbon` mesh, or `Line2`) seated at each district's own `y = depth + offset`, keeping visual stroke thickness refined (equivalent to `1.5px-2.2px`, never thick chunky bands).
  - Add a soft outer glow halo and ensure high contrast against the terrain surface (see active style file for exact stroke color).
  - Display persistent sub-district name labels at each polygon's centroid with screen-space collision avoidance so labels never stack on top of each other or pillar plaques.
- **Hover 3D Lift Animation (立体浮出动效)**:
  - Use `THREE.Raycaster` on `pointermove`. When hovering a sub-district, smoothly interpolate its group (`Mesh` + boundary strip + label) upward along `+Y` so it visibly floats above neighboring districts with deepened shadow, brightened top specular highlight, thickened/brightened border glow, pointer cursor, and compact hover tooltip. Smoothly ease back to its baseline height on pointer leave.

## 2. 3D Map Overlays and Motion

- **Translucent Dual-Layer Cylinders**: Place 24-segment smooth glass cylinders (`CylinderGeometry`) on top of each district's actual `depth`, combining a translucent outer shell with a same-hue glowing inner core. Keep top caps the same hue (never switch cap color abruptly; never wash out into pale pink). Add dual expanding sonar pulse rings at the base.
- **3D Overhead Floating Particle Stream**: Spawn 180 to 260 lightweight 3D particles (`THREE.Points`) drifting gently across the airspace above the map along a theme-aligned direction with subtle sine-wave vertical oscillation and seamless boundary wrap-around. Provide a layer toggle button.
- **Corridors, Arcs, and Glass Plaques**: Render glowing flow corridors (rivers, transmission lines, or transit arteries), 3D Bezier cross-region arcs with traveling light beads, and thin vertical beam stems topped with collision-free translucent frosted plaques.
- **Auto-Orbit Default ON**: Enable smooth 360-degree `autoRotate = true` on initial load. Pause automatically when the user drags or clicks to focus, and expose an active-by-default toggle button.

## 3. Alternative Center Stage Modes

- **3D Entity Model or Campus Sandbox**: Build detailed modular 3D assemblies (turbines, buildings, spacecraft, plants) with Studio-CG PBR materials (`roughness`, `metalness`, `bumpMap`/`normalMap`, subtle rim lights). Strictly forbid flat unshaded boxes.
- **3D Global Earth**: Use a high-segment sphere mapped with PBR bathymetry/topography textures, atmospheric Fresnel rim shader, 3D orbital/flight arcs, glowing surface beacons, and default slow axial rotation.
- **Live Video or AR Real-Scene Fusion**: Embed a clean aerial/camera feed or high-res AR scene image with perspective-aligned floating HUD callouts, scanlines/reticles matching the theme, and clickable telemetry pins.

## 4. Stage Controls Layout

- Float compact pill controls centered directly above the 3D stage (layer toggles, optional texture switcher when enabled, auto-orbit, reset camera).
- Place only a single slim summary status bar at the bottom center of the stage. Never pile control buttons at the bottom.

## 5. Verified Stable CDNs & Canvas Rendering Guardrails

Pin verified zero-error CDNs so standalone HTML deliverables load cleanly in both browser and headless Canvas audits:

- **Three.js r128**: `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js`
- **Chart.js 4.4.1**: `https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js`
- **ECharts 5.5.0**: `https://cdn.jsdelivr.net/npm/echarts@5.5.0/dist/echarts.min.js`
- **Tailwind CSS 3.4.17**: `https://cdn.tailwindcss.com/3.4.17`
- **Performance & Headless Safety**:
  - Use `THREE.EquirectangularReflectionMapping` Canvas softbox textures for IBL reflections instead of `PMREMGenerator.fromScene()`.
  - Use lightweight CSS `radial-gradient` / `linear-gradient` micro-textures instead of SVG `<feTurbulence>` filters.
  - Never depend on keyless third-party map tile hosts (`basemaps.cartocdn.com`, `tiles.openfreemap.org`, etc.).
