# Image-Generation Asset Pipeline Reference

Use this pipeline whenever an image generation tool is available in the environment. Generate all core visual assets BEFORE writing the HTML, and inline them as Base64 data URIs so the final deliverable remains a self-contained single file.

## 1. Core Rule: Style Is Technique, Subject Matches Domain

Always align every generated asset's visual subject with the user's business domain. Never insert cliché subjects unrelated to the theme (for example, do not generate ancient mountains and fishing boats for a modern policing or aerospace cockpit just because the style is ink-wash).

## 2. Standard Asset Manifest

Generate and explicitly bind these assets to their target DOM/Three.js slots:

1. **Full-Screen Theme Background (`16:9`)**: Spans the entire `100vw x 100vh` viewport behind the translucent cards and frameless 3D stage. Keep the center calm and high-contrast for data legibility while placing subtle theme-matched silhouettes and atmospheric textures near the edges and corners.
2. **Display Title Artwork and/or Bottom Support Graphic (宽幅)**:
   - Optional calligraphic/artistic display title matching the theme, plus an open **bottom-support** decorative bar/base.
   - Strict composition rule: Keep the title text zone 100% clear white or transparent; place decorative motifs strictly underneath the text to support it. Never draw literal bird wings or enclosed side frames that box in or overlap the letters.
3. **Monochrome Card Title Icons + Brand Emblem (`1:1`)**:
   - Generate one bespoke icon per card (aligned with each card's metric meaning) plus one brand emblem for the top-left header, OR use crisp bespoke monochrome inline SVGs matched to the active palette.
   - **Strict Monochrome Consistency**: Keep all card icons in the exact same single hue family defined by the active style. Never let an alert card icon suddenly jump to bright multi-color, and never use native system color emojis.
   - **Clean Isolation**: Generate on pure solid `#FFFFFF` (for light themes, paired with `mix-blend-mode: multiply` or alpha feathering) or transparent PNG. Never leave muddy gray rectangles or messy ink smudges behind icons.
4. **Optional 3D Terrain / Entity PBR Textures (`1:1`) — Respect Geographic Truth Rule**:
   - **Real Named Cities / Provinces**: Never use an AI-generated aerial image to invent or replace a real city's administrative silhouette. Extrude real GeoJSON boundaries (`assets/geojson/`) in clean matte/porcelain clay by default, and use AI-generated dark satellite / elevation relief textures **only** as an optional world-UV top surface texture when requested (such as `P4 Satellite AR HUD` or `G2 Gemini Aurora`).
   - **Localized Scenic / Hydraulic Sites & 3D Entities**: For a specific dam, valley, industrial park, or equipment assembly, generate high-detail Albedo + height/normal/roughness PBR textures for seamless UV mapping.
5. **AR Real-Scene Inspection Image (`16:9`)**:
   - One high-clarity drone/aerial or site-level scene matching the geographic region and industry when an AR inspection view mode is included.
6. **Optional Lightweight Accents**:
   - Style-specific touches such as a slim card-header wash strip, minimalist seal stamp (for Neo-Chinese), or subtle chart backdrop watermark (20%-25% opacity).

## 3. Integration Checklist

- Crop out any unintended white margins on full-bleed background images and apply `background-size: cover; background-clip: border-box`.
- Compress embedded photographic assets reasonably (e.g. WebP/JPEG Q82–88 at target resolution) while preserving full visual crispness — never sacrifice visual fidelity just to shrink file size.
- Verify every generated asset is actually referenced and visible in the rendered DOM or Three.js material; never generate assets and then fall back to plain CSS boxes.
