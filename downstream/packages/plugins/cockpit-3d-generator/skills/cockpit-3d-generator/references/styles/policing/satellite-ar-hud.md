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
