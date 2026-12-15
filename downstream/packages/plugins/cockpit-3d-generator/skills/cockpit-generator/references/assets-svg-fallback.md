# High-Craft Procedural SVG Asset Fallback Reference

Use this pipeline when no image generation tool is available, or when the user explicitly requests a pure-code / zero-raster-asset build. Never settle for crude geometric primitives or flat single-color icons; use advanced SVG `<defs>`, filters, masks, and layered vector craft to achieve studio-grade richness.

## 1. SVG Rendering Techniques (Mandatory Toolkit)

Combine these native SVG capabilities inside shared `<svg style="position:absolute;width:0;height:0"><defs>...</defs></svg>` blocks and component SVGs:

- **Multi-Stop Atmospheric Gradients**: Use `<linearGradient>` and `<radialGradient>` with 3 to 5 color stops (including opacity falloff to `0`) to sculpt depth, metallic bevels, glowing cores, and ink washes.
- **Procedural Surface Textures (`feTurbulence` + `feDisplacementMap`)**:
  - For paper/ink-wash themes: Combine low-frequency `feTurbulence` (`type="fractalNoise"`, `baseFrequency="0.03-0.06"`, `numOctaves="4"`) with `feColorMatrix` and subtle `feDisplacementMap` to give strokes organic brushwork and backgrounds delicate rice-paper grain.
  - For tech/glass themes: Use fine micro-noise or repeating `<pattern>` dot-matrix grids masked by radial gradients (`<mask>`) so textures illuminate organically around focal light sources.
- **True Multi-Pass Optical Bloom (`feGaussianBlur` + `feMerge`)**: Stack a tight core blur (`stdDeviation="1.5"`) and a wide atmospheric bloom (`stdDeviation="6-10"`) beneath crisp foreground paths via `<feMerge>` to create meteor-like light beams and glowing HUD emblems.

## 2. Component-by-Component SVG Craft Specs

1. **Full-Screen Theme Backdrop SVG**:
   - Build a layered `1920x1080` vector backdrop (`preserveAspectRatio="xMidYMid slice"`) with 3 depth layers: subtle base atmospheric gradient + procedural paper/grid grain, mid-ground theme-specific vector silhouettes (urban skylines, wind turbine arrays, orbital arcs, topographic contour rings, shield lattices) rendered with soft opacity masks, and foreground low-opacity glowing dust or mist wisps.
2. **Artistic Display Title + Bottom Support SVG**:
   - Render the main title with custom gradient fill (`fill="url(#titleGrad)"`), subtle glow/ink-edge filter, and crisp letter-spacing.
   - Craft an open **bottom-support** SVG bar beneath the title: multi-layer hairline symmetry, micro-tick calibration marks, tapered energy beam or ink-brush stroke, and a central luminous node. Never draw enclosing side brackets or cover the text.
3. **Bespoke Theme Icons and Brand Emblem (`24x24` to `48x48` viewBox)**:
   - Construct every icon with at least **3 visual layers**: a faint backplate halo/ring (opacity `0.15-0.25`), primary precision-stroked geometric paths (`stroke-width="1.5"`, `stroke-linecap="round"`, `stroke-linejoin="round"`), and micro-detail accent dots or inner gradient fills.
   - Maintain strict single-hue consistency across all card icons with zero opaque square backgrounds.
4. **Procedural 3D Terrain Texture Fallback (Canvas-to-Texture)**:
   - When PBR terrain images cannot be generated via an image model, synthesize a `1024x1024` procedural FBM (Fractional Brownian Motion) heightfield on an offscreen `<canvas>` with directional hillshading, topographic contour lines, and a matching bump map, then bind both as `THREE.CanvasTexture` (`map` + `bumpMap`) so 3D maps still exhibit rich relief and zero flat blocks.

## 3. Quality Gate

- Reject any icon made of fewer than 4 paths or using default flat primary colors.
- Ensure all `<defs>` IDs are globally unique to prevent gradient/filter collisions across multiple inline SVGs.
