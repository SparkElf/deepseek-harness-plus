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