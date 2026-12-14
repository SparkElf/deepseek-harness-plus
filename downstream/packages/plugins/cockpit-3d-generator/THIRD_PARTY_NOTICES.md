# Third-Party Notices

`@sparkelf/dsh-cockpit-3d-generator` bundles two categories of third-party material:
the pinned vendor libraries inlined into the fused examples, and the user-provided
upstream skill content. The carrier code (`src/`, `tests/`, `scripts/`, build
configs, README, Chinese i18n) and every packaging adaptation are Copyright 2026
SparkElf contributors, licensed under the Apache License, Version 2.0 (full text in
[LICENSE](LICENSE)).

## 1. Pinned vendor libraries (`skills/cockpit-3d-generator/vendor/`)

Fetched from npmmirror at provisioning time by `scripts/provision-vendor.mjs`;
bytes and sha256 are recorded in `vendor/manifest.json`. The fused examples inline
these bytes; nothing is fetched at render time. Each library remains under its
authors' license:

| Library | Version | License | Upstream |
|---|---|---|---|
| three | 0.128.0 | MIT | https://github.com/mrdoob/three.js |
| echarts | 5.5.0 | Apache-2.0 | https://github.com/apache/echarts |
| echarts-gl | 2.0.9 | MIT | https://github.com/ecomfe/echarts-gl |
| chart.js | 4.4.1 | MIT | https://github.com/chartjs/Chart.js |
| deck.gl | 8.9.36 | MIT | https://github.com/visgl/deck.gl |
| lucide | 0.460.0 | ISC | https://github.com/lucide-icons/lucide |

The vendor bytes are unmodified upstream distributables. The only in-example
neutralization is on a deck.gl documentation string that contains an h3-js
`<script src>` substring (pointed at an inert same-origin path so it cannot trip
the cockpit host contract regex); the `vendor/` source bytes stay pristine.

## 2. Upstream skill content (user-provided `cockpit-3d-generator` package)

The skill body (`SKILL.md`, `INSTALL.md`, `references/`, `assets/geojson/`, and the
original reference `examples/`) is user-provided material imported from the uploaded
`cockpit-3d-generator.zip`. No upstream license file accompanied the package; the
content is redistributed here as part of the user's own DSH Plus installation at the
user's direction. The GeoJSON boundaries are AliCloud DataV-derived administrative
data (GCJ-02); team-default use is restricted to city/province levels (450100/450000)
with attribution, and national/world boundaries are deferred pending 审图号
compliance review.

Packaging adaptations (not upstream), all Apache-2.0 SparkElf contributors:
- `scripts/provision-vendor.mjs`, `scripts/fuse-examples.mjs`: vendor provisioning
  and the fusion transform (inline vendor, precompile/drop Tailwind Play, remove
  Google Fonts, disable online GeoJSON upgrades, neutralize police/real-business
  demo copy to 万相, add the cockpit host contract markers).
- The fused `examples/*.html` (derived from the upstream reference HTML by the above
  transform) and `examples/README.md`.
- `scripts/audit_cockpit.py`: extended with the public-CDN-leakage and external-
  resource-tag checks and the vendor-block exclusion for the example-code quality
  plane; the original visual/engineering checks are upstream's.
- `references/intranet-local-profile.md`: authored from verified host source.
- `SKILL.md` frontmatter `summary` line and the team-mode routing in Step 0/Step 3;
  `i18n/zh.json`; `assets/README.md` coordinate/compliance corrections.
- Carrier `src/index.ts`, `tests/`, build configs, bilingual README.

## 3. Map engine vendor libraries (`skills/cockpit-3d-generator/vendor/`)

The five pinned map-engine libraries below were ported byte-for-byte from the
standalone `cockpit-3d-generator` skill package's vendor set (unmodified upstream
distributables); their bytes, sha256, and licenses are recorded in
`vendor/manifest.json` alongside the section 1 libraries. The ported `components/`
map adapters and the ported `component_preview.html` / `tile_map_preview.html` /
`map_preview.html` previews use these bytes offline (vendor bytes are inlined into
generated single-file pages); nothing is fetched at render time. Each library
remains under its authors' license:

| Library | Version | License | Upstream |
|---|---|---|---|
| maplibre-gl | 5.24.1 | BSD-3-Clause | https://github.com/maplibre/maplibre-gl-js |
| leaflet | 1.9.4 | BSD-2-Clause | https://github.com/Leaflet/Leaflet |
| esri-leaflet | 3.0.19 | Apache-2.0 | https://github.com/Esri/esri-leaflet |
| proj4 | 2.23.0 | MIT | https://github.com/proj4js/proj4js |
| proj4leaflet | 1.0.2 | MIT | https://github.com/kartena/Proj4Leaflet |

## 4. Optional hosted engine: @arcgis/core (not distributed)

`@arcgis/core` (ArcGIS Maps SDK for JavaScript) is proprietary Esri material,
licensed under the Esri Master License Agreement (MLA) with the copyright notice
shipped in the package's `LICENSE.md`; it is not open-source software. It is
deliberately not vendored into this repository and not included in the npm
package (`package.json` `files` whitelist). Operators who need the
complex-interaction map engine provision it at build/hosting time with
`scripts/provision-arcgis.mjs`: it downloads the pinned `@arcgis/core@5.2.13`
tarball from npmmirror, verifies its sha256, unpacks the package, and fills the
node_modules dependency closure with `npm install --omit=dev --ignore-scripts`.
Run it once on a networked machine and copy the whole directory to the intranet
static host; `components/map-arcgis.js` injects a scoped import map at runtime
and loads the engine over http(s) (never `file://`). Use of the SDK remains
subject to the Esri MLA and the operator's own ArcGIS entitlements.
