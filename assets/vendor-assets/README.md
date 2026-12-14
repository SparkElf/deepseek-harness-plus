# @sparkelf/dsh-vendor-assets

English | [中文](README.zh.md)

Pinned Wanxiang static vendor assets as one npm package: the frontend library bytes the team-edition report generators reference, with a sha256/SRI manifest and per-library provenance. DataOps host deploy (`deploy/source` `sync_vendor_assets`) extracts `vendor/` to `$DATAOPS_HOME/vendor`; host nginx serves it at `/static/vendor/`. The package carries no runtime code and has zero dependencies; consumers extract files, they do not import the package.

## Contents

- `vendor/<lib>@<ver>/` — immutable whitelisted distributables, one versioned directory per library.
- `vendor/manifest.json` — `schemaVersion` 1, `baseUrl` `/static/vendor/`, per-file `bytes`/`sha256`/`integrity` (SRI for online `<script integrity=...>`), plus a `provenance` section recording each library's source registry, tarball URL, `dist.integrity` (sha512), and `fetchedAt`.
- `THIRD_PARTY_NOTICES.md` — upstream license texts (or the upstream license statement when the source package ships no license file).

## Pinned libraries

| Library | Version | Files |
| --- | --- | --- |
| echarts | 5.5.0 | `echarts.min.js` |
| marked | 12.0.2 | `marked.min.js` |
| katex | 0.16.10 | `katex.min.js`, `katex.min.css`, `fonts/*.woff2` subset |
| gsap | 3.12.5 | `gsap.min.js`, `ScrollTrigger.min.js` |
| three | 0.165.0 | `three.module.min.js` (ESM; referenced with `<script type="module">` + importmap) |

## Ownership

The pins and the provision/verify contract live in one source: `assets/vendor-assets/scripts/provision-vendor-assets.mjs` in the deepseek-harness-plus repository. The workspace image build context carries a byte-identical derived copy (`images/workspace/context/provision-vendor-assets.mjs`); the `verify-vendor-assets-line` gate asserts the two copies and the `inputs.lock.json` digest row agree, and that the committed bytes match the manifest and the pins. The workspace image base layer also pre-provisions the same assets as a host fallback.

## Refresh and publish

1. Edit `VENDOR_LIBS` in the core script, then `pnpm run release:assets:provision` (fetches the pinned tarballs, refreshes `vendor/`, the manifest with provenance, and the notices).
2. `pnpm run release:assets:sync` (refreshes the workspace context copy and the lock row; `--dataops <dir>` also syncs the dataops `infra/docker-workspace` copy).
3. Bump `version` in this package's `package.json`.
4. `pnpm run release:assets` — content gate, pack, tarball re-verification, publish, registry readback, npmmirror sync. `--dry-run` stops before publish.

## Host extraction contract

- Offline (intranet): the deployment bundle carries the `npm pack` tarball of the pinned package version; sync extracts `package/vendor/` from it. Online: sync runs `npm pack @sparkelf/dsh-vendor-assets@<pinned version>` against the configured registry.
- Sync verifies every file against the manifest (existence/size/sha256) before landing; versioned directories land by same-filesystem rename, the previous manifest stays as `manifest.json.prev` for rollback, and older version directories are kept.
- nginx serves `location ^~ /static/vendor/` with one-year immutable caching; `manifest.json` is served separately with `no-cache`. Directory permissions stay traversable by the nginx worker (0755/0644).