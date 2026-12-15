# Preset Style: Neo-Chinese Light Ink-Wash (新中式浅色水墨风)

Apply this visual language when the user selects the Neo-Chinese Light Ink-Wash preset.

## 1. Aesthetic Identity and 70 / 22 / 8 Color Ratio

- **Modern Flat Ink-Wash**: Crisp light rice-paper base with ink-blue precision and restrained cinnabar accents. Strictly forbid heavy skeuomorphism (no chunky beveled metal, no 3D faceted jewels, no glossy plastic pills) and strictly forbid lazy 4-corner L-brackets.
- **70% Rice-Paper Base & Translucent Panels**: Canvas base `#F2F5F9`. Panels use translucent frosted paper (`rgba(248, 251, 254, 0.62-0.76)` + `backdrop-filter: blur(12px)`) so the full-screen theme ink-wash backdrop shows gently through. Decorate cards with style-native micro-details: fine porcelain-blue hairline borders, soft celadon/indigo ink-wash top hairline ribbons, gradient-fading hairline dividers, delicate micro-ruler ticks, subtle 3% CSS rice-paper weave texture (never SVG `feTurbulence`), and a restrained vermilion seal dot.
- **22% Ink-Blue Primary**: Deep ink `#172B40` (headings/hero figures), porcelain blue `#24476B` (normal pillars/curves/borders), muted slate `#4B6B8A` / `#72889E` (secondary text).
- **8% Cinnabar & Jade Accents**: Cinnabar red `#C83E37` (high-risk pillars, alert borders, square seal stamp, peak highlights), warm amber `#B8742A` (medium caution), jade green `#2E7D6B` (positive metrics).

## 2. Subject-First Ink-Wash Rule

- Ink-wash is the **rendering technique**, not a forced mountain-and-boat subject. Depict domain-authentic imagery (modern city grids, shield lattices, wind turbines, river engineering) using light ink-wash brushwork and rice-paper texture.

## 3. Header, Typography, and Icons

- **Title Support**: Use an open, flat Neo-Chinese bottom support graphic beneath the serif/calligraphic main title (height >= 44px) paired with a compact square cinnabar seal stamp on the right. Never draw bird wings or enclosed side frames.
- **Monochrome Clean Icons**: All card icons and the left brand emblem share one unified ink-blue/slate-silver palette with clean transparent or pure-white (`mix-blend-mode: multiply`) backgrounds and zero gray backdrop boxes.

## 4. 3D Map Styling in Light Ink-Wash

- **Terrain Texture**: Default to clean porcelain/xuan-paper matte clay blocks with staggered elevations, or optionally offer painted ink-wash topography / cool cyan-gray elevation relief (`B` optional texture). Extruded side walls use cool mineral silver-gray / deep ink-blue gradients (never muddy brown).
- **Cased White Sub-District Borders (Anti-Camouflage)**: Because the relief texture is light blue-gray, render normal sub-district boundaries as a crisp **pure-white fine core (`#FFFFFF`, ~`1.5px-2.2px` visual width)** seated directly over a slightly wider **dark ink-blue shadow under-stroke (`#172B40`, opacity `0.45-0.55`)** plus a soft pale glow. Render high-risk boundaries in crisp **cinnabar red (`#C83E37`)** with soft red glow.
- **Pillars and Particles**: High-risk cylinders use saturated translucent cinnabar gradients; normal cylinders use deep porcelain-blue gradients (never pale pink; never contrasting top caps). Overhead 3D floating particles use soft ink-blue/cyan translucent wisps.
- **Ambient Layer**: Add a subtle, ultra-low-opacity Canvas layer of slow drifting ink-mist wisps between the full-screen backdrop and the 3D stage.
