# Adaptive Layout, Header, Card Craft, and Chart Aesthetics Reference

## 1. Adaptive Information Density Layouts (100vh Zero-Scroll)

Lock the root shell to `width: 100vw; height: 100vh; overflow: hidden`. Keep both flanking rails (`~23%–25%` width each) in `display: flex; flex-direction: column` with cards using `min-height: 0` so everything fits cleanly within `100vh` without clipping or page scroll:

- **Default Layout (`3 + 3`)**: When no custom density is requested, use 3 cards on the left rail and 3 cards on the right rail flanking the central stage.
- **Content-Driven & User-Defined Density (不强求对称，按内容复杂度决定)**: Do **not** hardcode fixed `2+2` or `4+4` templates. When the user specifies a preferred information density—or when the domain content naturally varies in complexity—freely design the number of cards and flex height proportions on the left and right rails independently (symmetric or asymmetric, e.g., 2 tall narrative/chart cards on one side paired with 3 compact metric/queue cards on the other). Never pad filler cards just to force symmetry, and never cram overly complex charts into tiny boxes.

## 2. Three-Zone Non-Overlapping Header

Fix header height around `60px-64px` with a strict three-zone layout:

- **Left Zone (~28%)**: Brand emblem + primary organization pill + scope/scale pill. Keep the background completely clean with zero decorative spill.
- **Center Zone (~44%)**: Display title + optional seal/badge. Any generated or SVG decorative support graphic must live strictly in the lower backdrop layer (`z-index: 0; pointer-events: none`) beneath the text (`z-index: 2`) to support it from below. Never wrap/enclose the title in side brackets or boxes, and never let the header graphic stretch across the full width to cover left/right pills or the clock.
- **Right Zone (~28%)**: Alert/response status pill + crisp tabular real-time clock (`font-variant-numeric: tabular-nums`) and date + the **Pure Map / Expand Panels** toggle button.

## 3. Pure Map Mode (纯净底图一键收放)

Include a lightweight toggle button in the top-right header zone:

- Clicking **Pure Map (纯净底图)** smoothly slides the left and right panel rails out horizontally (`transform: translateX(±120%); opacity: 0; pointer-events: none; transition: 0.35s cubic-bezier(...)`), exposing 100% of the full-screen stage and master background.
- Clicking **Expand Panels (展开面板)** smoothly restores all panels without triggering layout jitter or breaking chart instances.

## 4. Flat, High-Detail, Style-Matched Card Craft (扁平化 × 细腻复杂细节 × 风格统一)

**Strictly forbid generic "4-corner L-brackets" as a lazy default, generic plain Tailwind/SaaS boxes, and native system color emojis (⚡🌾🔍🔮)!** Every card must be flat and restrained (never heavy skeuomorphic bevels), yet rich in subtle craft details tailored strictly to the active visual style:

1. **Three-Layer Tactile Material Depth (告别单层素色毛玻璃)**:
   - **Top Edge Specular Rim**: Subtle `1px` inner edge highlight (`inset 0 1px 0`) simulating light catching the cut edge of frosted glass or xuan paper.
   - **Micro-Texture Overlay (3%–5% opacity, lightweight CSS only — avoid heavy SVG `feTurbulence` filters)**: Subtle theme-matched surface grain—such as CSS xuan-paper weave (Neo-Chinese), precision micro-dot matrix (Studio CG / Aurora Dark), or fine architectural grid—eliminating sterile flat-plastic feel.
   - **Tinted Ambient Shadow**: Soft elevation shadow tinted with the theme's deep hue rather than harsh pure black.
2. **Style-Native Micro-Details (拒绝千篇一律 L 折角)**:
   - **Neo-Chinese Ink**: Soft celadon/indigo ink-wash top hairline ribbon, gradient-fading hairline dividers, delicate micro-ruler ticks, subtle vermilion seal dot, and serif/tabular contrast.
   - **Studio CG / Minimal Hardware**: Crisp white-silver frosted glass, hairline sapphire top specular accent, precision Swiss micro-dot matrix, and restrained monochrome iconography.
   - **Deep-Space Aurora**: Directional light-field rim bleed, cursor-responsive edge glow, illuminated dot-matrix falloff near active indicators, and wide-tracked geometric labels.
   - **Editorial / Illustrated / Isometric**: Subtle geometric diamond markers, dual hairline inner frame accents, and warm stone-glass translucency.
3. **Editorial Typography & Inline KPI Rhythm**:
   - Pair contrasting type weights/families (display serif or tracked uppercase micro-labels + oversized crisp `tabular-nums` hero figures with smaller recessed units + subtle accent gradient or status dot).
   - Keep KPI strips single-line and unboxed; reserve at least **70% of each card's height** for charts or alert queues.
4. **Strict Monochrome Bespoke Iconography**:
   - Never mix colorful system emojis into cards or buttons. Use cohesive monochrome line-art SVGs or transparent image-gen icons matched to the primary ink/light-field tone, with zero gray box backgrounds behind icons.
5. **Slide-Out Diagnostic Drawer**:
   - Never dump long paragraphs or verbose tables directly onto cards. Clicking any alert pill or queue row slides out a collapsible diagnostic drawer showing detailed breakdowns and live remediation actions while focusing the central stage.

## 5. Light-Integrated Chart Styling (ECharts 5 / Chart.js)

Never render flat, solid-color default charts:

- **Gradient Fills**: Use linear or radial gradients across bars, area curves, radar polygons, and donut rings so visuals integrate naturally with the active light field or ink atmosphere.
- **Soft Glow and Peak Cores**: Add subtle glow (`shadowBlur: 12-24`) to lines, radar edges, and active bars, and highlight peak or anomalous values with pulsing halos.
- **Zero Label Truncation**: For all horizontal ranking bar charts, explicitly set `interval: 0` (`autoSkip: false`) and sufficient left margin so every label renders completely.
