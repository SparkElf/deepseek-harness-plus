#!/usr/bin/env python3
"""Automated quality & engineering self-audit for single-file 3D/2.5D cockpit HTML deliverables.

Two planes are checked separately:
- Full document: zero public CDN leakage and zero external resource tags (the DataOps
  cockpit host contract refuses external script/link/img/@import; the offline rule
  refuses the skill's original public CDN sources).
- Example code (pinned vendor inline blocks removed): the skill's visual/engineering
  quality rules. Vendor bytes are immutable, attributed, and their internal defaults
  (decoder URLs, tile templates, material flags) are never triggered by the examples,
  so they are not the example's traps; the runtime resource-timing check is the
  authority for actual external requests.
"""

import re
import sys
from pathlib import Path

EMOJI_RE = re.compile(
    "["
    "\U0001F300-\U0001F5FF"
    "\U0001F600-\U0001F64F"
    "\U0001F680-\U0001F6FF"
    "\U0001F900-\U0001F9FF"
    "\u26A1\u2600-\u26FF\u2700-\u27BF"
    "]"
)

BLOCKED_TILE_HOSTS = (
    "basemaps.cartocdn.com",
    "tiles.openfreemap.org",
    "tile.openstreetmap.org",
)

# Public CDN sources the skill's examples originally loaded. After vendor inlining
# none may remain: the fused deliverable is self-contained and offline.
PUBLIC_CDN_SOURCES = (
    "cdn.tailwindcss.com",
    "cdnjs.cloudflare.com/ajax/libs/three",
    "cdn.jsdelivr.net/npm/echarts",
    "cdn.jsdelivr.net/npm/chart.js",
    "cdn.jsdelivr.net/npm/echarts-gl",
    "cdn.jsdelivr.net/gh/anzhou99",
    "unpkg.com/deck.gl",
    "unpkg.com/lucide",
    "geo.datav.aliyun.com",
    "geojson.cn/api",
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "raw.githubusercontent.com/anzhou99",
    "fastly.jsdelivr.net/gh/longwosion",
)

# External resource tags the DataOps cockpit host contract refuses (assertCockpitHtml).
EXTERNAL_RESOURCE_RES = (
    re.compile(r"<script[^>]+src\s*=\s*[\"']\s*(?:https?:)?//", re.I | re.U),
    re.compile(r"<link[^>]+href\s*=\s*[\"']\s*(?:https?:)?//", re.I | re.U),
    re.compile(r"<img[^>]+src\s*=\s*[\"']\s*(?:https?:)?//", re.I | re.U),
    re.compile(r"@import\s+url\(\s*[\"']?\s*(?:https?:)?//", re.I | re.U),
)

# Pinned vendor inline blocks (tagged by the fusion script) are excluded from the
# example-code quality checks below.
VENDOR_BLOCK_RES = (
    re.compile(r"<script data-vendor=\"[^\"]*\">[\s\S]*?</script>", re.I | re.U),
    re.compile(r"<style data-vendor=\"[^\"]*\">[\s\S]*?</style>", re.I | re.U),
)


def strip_vendor_blocks(text: str) -> str:
    for pattern in VENDOR_BLOCK_RES:
        text = pattern.sub("", text)
    return text


def audit_html(path: Path) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    text = path.read_text(encoding="utf-8", errors="replace")

    # 0. Full-document offline / host-contract checks.
    for source in PUBLIC_CDN_SOURCES:
        if source in text:
            errors.append(f"Public CDN source still present (vendor-inline it): {source}")
    for pattern in EXTERNAL_RESOURCE_RES:
        if pattern.search(text):
            errors.append("External resource tag found (host contract forbids external script/link/img/@import).")
            break

    # Example-code plane: pinned vendor bytes removed.
    code = strip_vendor_blocks(text)

    # 1. Single-screen 100vh + overflow hidden lock
    if not any(k in code for k in ("100vh", "100dvh", "h-screen", "height: 100%", "height:100%")):
        errors.append("Missing 100vh viewport height lock.")
    if "overflow: hidden" not in code and "overflow:hidden" not in code and "overflow-hidden" not in code:
        errors.append("Missing overflow: hidden single-screen lock.")

    # 2. Pure Map toggle
    if "纯净底图" not in code and "Pure Map" not in code:
        warnings.append("No '纯净底图' / 'Pure Map' toggle label detected.")

    # 3. Headless WebGL / Canvas performance traps
    if "feTurbulence" in code:
        errors.append("Forbidden SVG <feTurbulence> filter found (causes headless/Canvas render stall).")
    if "PMREMGenerator" in code:
        warnings.append("PMREMGenerator detected — prefer EquirectangularReflectionMapping Canvas IBL to avoid software-WebGL timeout.")
    if re.search(r"wireframe\s*:\s*true", code):
        errors.append("Forbidden wireframe: true found (use custom GLSL Fresnel/contour shader for X-Ray craft).")

    # 4. External keyless tile server trap
    for host in BLOCKED_TILE_HOSTS:
        if host in code:
            errors.append(f"Blocked external vector/raster tile host detected: {host}")

    # 5. Colorful system emojis check (ignore comments/SVG data URIs)
    visible_text = re.sub(r"data:image/[^\"'\s)]+", "", code)
    emojis = sorted(set(EMOJI_RE.findall(visible_text)))
    if emojis:
        warnings.append(f"System color emojis detected ({''.join(emojis[:8])}) — replace with monochrome bespoke SVGs.")

    # 6. Structural tag balance (example code only; vendor JS strings are not document tags)
    if code.lower().count("<script") != code.lower().count("</script>"):
        errors.append("Unbalanced <script> / </script> tags.")
    if code.lower().count("<style") != code.lower().count("</style>"):
        errors.append("Unbalanced <style> / </style> tags.")

    # 7. Real GeoJSON presence for 3D map cockpits
    if "ExtrudeGeometry" in code:
        has_geojson = ("FeatureCollection" in code) or ("geo.datav.aliyun.com" in code) or ("geojson.cn" in code)
        if not has_geojson:
            warnings.append("ExtrudeGeometry detected without inline FeatureCollection or official DataV/geojson.cn source.")

    return errors, warnings


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python3 audit_cockpit.py <file1.html> [file2.html ...]")
        return 2

    exit_code = 0
    for arg in sys.argv[1:]:
        p = Path(arg)
        if not p.exists():
            print(f"[MISSING] {p}")
            exit_code = 1
            continue
        errors, warnings = audit_html(p)
        status = "PASS" if not errors else "FAIL"
        size_kb = p.stat().st_size / 1024.0
        print(f"[{status}] {p.name} ({size_kb:.1f} KB)")
        for e in errors:
            print(f"  ERROR: {e}")
            exit_code = 1
        for w in warnings:
            print(f"  WARN : {w}")
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())