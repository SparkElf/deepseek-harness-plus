# Agent Note: Install the cockpit-3d-generator skill as a bundled carrier with intranet fusion

Status: implemented

English | [中文](2026-12-12-cockpit-3d-generator-skill-carrier.zh.md)

## Problem

The user uploaded the `cockpit-3d-generator` skill package (3D/2.5D digital-twin cockpit dashboards) and asked to install it into DSH Plus personal and team editions, with the team edition doing dependency hosting, default templates, component registration, and skill fusion. The package's own iron rule forbids verbatim unpacking into an intranet/real-business host: its reference examples load public CDNs (three r128 via cdnjs, echarts/chart.js/echarts-gl via jsdelivr, deck.gl/lucide via unpkg, Tailwind Play, Google Fonts, online DataV/geojson.cn upgrades), while the DataOps cockpit host contract (`assertCockpitHtml` + CSP) refuses ANY external script/link/img/@import and the host injects ECharts/runtime itself. Installing verbatim would produce cockpits the host rejects and that leak external requests on an air-gapped intranet.

## Decision

Own the capability as a first-party bundled skill carrier `@sparkelf/dsh-cockpit-3d-generator` (`downstream/packages/plugins/cockpit-3d-generator`), following the `@sparkelf/dsh-frontend-dev` precedent: one Cordis plugin (`inject=['skills']`) registers one bundled provider (`source:'bundled'`, `BUNDLED_SKILL_RANK`, absolute `SKILL.path`), resources ship via the `files` whitelist, mounted in the personal/team/intranet-team editions' `bundles`+`packages`+pin map. The police edition is deliberately not mounted (literal scope: the user named personal + team only; deferred).

Fuse rather than unpack. `scripts/provision-vendor.mjs` fetches pinned library bytes from npmmirror (three@0.128.0 UMD, echarts@5.5.0, echarts-gl@2.0.9, chart.js@4.4.1, deck.gl@8.9.36, lucide@0.460.0) into a committed `vendor/` with a sha256 manifest, mirroring the workspace image's `provision-vendor-assets` contract. `scripts/fuse-examples.mjs` inlines those bytes into all 11 examples, precompiles Tailwind for the one example that uses real utilities (celadon) and drops the vestigial Play CDN elsewhere, removes Google Fonts, disables online GeoJSON upgrades (the bundled inline fallback is authoritative), neutralizes police/real-business demo copy to 万相, and adds the cockpit host contract markers. Because the host injects ECharts, a `--hosted` variant strips inline echarts for the DataOps-registered templates. `references/intranet-local-profile.md` records the verified host mappings and is a mandatory team-mode pre-flight load; `scripts/audit_cockpit.py` gains public-CDN-leakage and external-resource-tag checks and excludes immutable vendor blocks from the example-code quality plane.

Register the team defaults in DataOps via the builtin seed path: `backend/src/artifact-template/builtin-cockpit3d.ts` + raw HTML in `builtin-cockpit3d/` (8 hosted templates: flagship + G1/G2/G3/P1/P2/P3/P4 representatives; 6 components: three-extrude-geo3d, tactical-perimeter-rings, director-tour, temporal-replay-24h, pure-map-toggle, hud-card-craft), seeded idempotently (append-only), copied to dist by `copy-runtime-assets.mjs`. The carrier reaches the intranet-team workspace image through the edition's bundles (`apply-plus.sh restore_edition_bundles`), exactly like frontend-dev — no image pin/translation/required-plugins change is needed.

## Alternatives considered

Bundling the skill inside `@sparkelf/dsh-client-ui-skill-center` was rejected: it bloats every edition's base package and violates the established independent-carrier precedent. Symlinking into the workspace `.agents/skills` or setting `customSkillDirs` was rejected: those are local discovery mechanisms, not versioned edition-shipped artifacts, and `writeCapabilityPatch` overwrites profile patch entries. Registering templates only via the runtime `POST /api/artifact-templates/package` was rejected: not versioned with the repo or carried by image rebuild. Migrating three to the host vendor pin 0.165.0 ESM now was rejected for this change: r128→r165 color-management/lighting/material API drift risks the tuned visual craft across 11 complex examples; r128 UMD is vendored for fidelity and the migration is a separate follow-up. Replacing chart.js/deck.gl/lucide with echarts/three/SVG was rejected as a large rewrite; original versions are vendored (host precedent: `nanning-geo3d` inlines echarts-gl).

## Consequences

All 11 fused examples are self-contained and offline: zero public CDN, zero external resource tag, and they carry the host contract markers so a personal prototype is publishable to the team cockpit without rework (one asset set, parity). Team default demo copy is 万相-neutral; P1–P4 policing styles remain opt-in skill modules; dark cockpit content is the host's existing layering (portal chrome keeps the white/blue token rule). Team default maps use only 450100/450000 with attribution; china/world GeoJSON is deferred pending 审图号 compliance review. The vendor bytes are immutable and attributed; a deck.gl documentation string containing an h3-js `<script src>` substring is neutralized to an inert same-origin path so it cannot trip the host contract regex, and the audit's quality plane strips vendor blocks (the runtime resource-timing check is the authority for actual external requests).

## Verification

`tests/resources.spec.ts` (3 tests) and `packages/bundle/plus/tests/cockpit-3d-editions.spec.ts` (5 tests) pass; `verify-plus-governance` passes; the extended `audit_cockpit.py` reports 11/11 PASS. DataOps `tests/unit/artifact-template-cockpit3d.test.ts` + the existing component suite pass (10 tests); backend `tsc --noEmit` passes. ego-browser renders the fused examples offline asserting zero external requests and 100vh zero-clipping at 1280x720 and 1920x1080 (evidence `/root/.dsh/evidence/cockpit-skill-install/`). The registration suite `tests/skill.spec.ts` imports the Host carrier entry and needs built workspace libs (CI builds them), like the frontend-dev carrier suite. Real-team seeding/portal-render acceptance is environment-pending; criteria recorded in the fusion profile.

## Related

- `downstream/packages/plugins/cockpit-3d-generator/` carrier, vendor, fusion/audit scripts, fusion profile.
- `downstream/packages/plugins/frontend-dev-skills/` the bundled-carrier precedent.
- Agent Note [skill-authoring meta-skill](2026-12-10-skill-authoring-meta-skill.md) (the skill-authoring rules this carrier follows).
- `downstream/packages/plugins/artifact-app/` the cockpit host contract (`templates.ts`, `api.ts`) and `artifact-app-authoring` publish-contract authority.
- DataOps `backend/src/artifact-template/builtin-cockpit3d.ts`, `artifact-template.service.ts` seed, `backend/scripts/copy-runtime-assets.mjs`.
- Deferred (fusion profile §6): authoritative coordinate system, GB28181/video drill-down, intranet tile server, china/world 审图号 review, three 0.165.0 ESM migration.