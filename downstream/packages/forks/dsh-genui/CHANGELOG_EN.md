# Changelog

### 0.22.0-sparkelf.3 — 2026-12-30

- 🧩 **Extended the DSH compatibility range**: `engines.dsh` and all 20 DSH peers now append `>=0.4.1-alpha.1 <0.5.0`, covering the official `dsh-v0.4.1-alpha.1` baseline, with the peer-range test matrix updated to match.

### 0.22.0-sparkelf.2 — 2026-12-29

- 🩹 Fixed three client source imports that used package-root entries for `@deepseek-ai/dsh-client-ui-primitives` / `@deepseek-ai/dsh-client-ui-slots`; they now use `/client` and the local `primitive-adapter.ts`, satisfying the monorepo client-package gate.


### 0.22.0-sparkelf.1 — 2026-12-29

- ⬆️ **Synced upstream v0.18.2 → v0.22.0** by three-way merge (base `23b5a282`, ours `0.18.2-sparkelf.5`, theirs `c6185030`) in an isolated scratch repository; package version is now `0.22.0-sparkelf.1`.
- 🧩 **Adopted upstream v0.22.0**: DSH 0.4 support (`>=0.4.0-alpha.1 <0.4.1-0` for `engines.dsh` and all 20 DSH peers, covering `0.4.0-rc.1`), optional `dsh-settings` / `dsh-client-ui-settings` peers and `@deepseek-ai/schemastery`, `skillMode: compact` with `SKILL.compact.md`, settings-page/config forms, usage analytics and owner API/offline CLI (`docs/usage.md`, `scripts/genui-usage.mjs`), Mermaid sizing, template tabs, accessibility/chart/export/error-boundary hardening, and the expanded v0.19–v0.22 test suite.
- 🛠️ **Retired local adaptations now owned by upstream**: the fixed `GENUI_PROMPT_ORDER = 9900` in `src/plugin/prompt-order.ts` replaces the old inline `getSectionOrder('STRUCTURED_OUTPUT')` workaround; the upstream `qrcode` component and scan pipeline (owner-approved mint, scan-page POST confirmation, read-only HEAD/preview, 10-minute default TTL, live `publicOrigin`/`qrScanTtlMs`, bounded token table) replace the earlier fork-only implementation.
- 🧩 **Kept SparkElf fork features**: `@sparkelf/dsh-genui` name/module ID/asset route, monorepo repository metadata, React 19.3.1 line, pnpm 11.7.0, `workspace:` devDependencies and `tsc-compat` scripts (plus a `typecheck` script); tool-group gating (`group: 'genui'`, `disclosure` hidden until `skill:genui`, frontmatter `sections` metadata and `references/tools.md` unlock reference); mount-only input default registration plus the input-lag regression test; `adoptSingleItemEnvelope` single-item envelope repair with its regression test; `twitterTextPlugin` / `TWITTER_TEXT_PACKAGES` and the `check-client-externals.mjs` build gate including the `@deepseek-ai/dsh-client-ui-primitives/client` allowlist; monorepo `typescript-compiler` entry in `check-host-api.mjs`; vitest primitives aliases/30s timeout plus jsdom/setup annotations, `PKG_ROOT` path resolution, AnimationEvent polyfill and Mermaid `calc()` evaluation; bilingual `README.zh.md` + `README.i18n.yaml`, `i18n/zh.json`, `AGENTS.md`, `upstream.json` and `SYNC.md`.
- 🗂️ **Not restored**: deleted `README.zh-CN.md`, internal `assets/demo-thumb.png` and `docs/screenshots/*`, and upstream `pnpm-lock.yaml` / `pnpm-workspace.yaml` (this package consumes the monorepo workspace).
- 🔀 **Conflict resolution**: upstream v0.22 implementations were used as the base for source, config and tests; fork scope renames, tool unlock metadata, single-envelope repair, form mount fix and monorepo test/build adaptations were replayed per file. `tests/peer-range.spec.ts` now asserts the upstream 0.4 matrix (28 compatibility hosts, 0.4.0-alpha.1/beta.1/rc.1/final accepted, 0.4.1+ rejected). Docs were merged with the updated README pair and bilingual pairing record.

> The Chinese [CHANGELOG](./CHANGELOG.md) is the authoritative, item-by-item record; this file carries English summaries. Full upstream history from v0.1.1 onward remains in `CHANGELOG.md`.
