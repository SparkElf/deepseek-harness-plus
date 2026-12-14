---
kind: upgrade-guide
description: "DataOps host vendor sync extracts the npm package @sparkelf/dsh-vendor-assets, and the workspace image no longer carries /opt/dataops/vendor."
---

# DataOps vendor sync extracts `@sparkelf/dsh-vendor-assets`, not the workspace image

English | [中文](guide.zh.md)

## Change

DataOps source deploy (`deploy/source/install.sh` and `upgrade.sh`) filled `$DATAOPS_HOME/vendor` by `docker create` + `docker cp` of `/opt/dataops/vendor` from the workspace image. The pinned Wanxiang frontend libraries (echarts, marked, katex, gsap, three) now ship as the npm package `@sparkelf/dsh-vendor-assets`: immutable `vendor/<lib>@<ver>/` bytes plus `vendor/manifest.json` (bytes/sha256/SRI and per-library provenance). `sync_vendor_assets` extracts `package/vendor/` from that package — offline from a tarball carried with the deployment bundle, online via `npm pack @sparkelf/dsh-vendor-assets@<pinned version>` from the configured registry — and verifies every file against the manifest before landing. The workspace image no longer carries vendor assets: the base-layer `vendor-assets` stage and `/opt/dataops/vendor` are removed, and the package is the only asset source. The nginx contract is unchanged: `location ^~ /static/vendor/` with one-year immutable caching, `manifest.json` with `no-cache`, versioned directories kept for rollback via `manifest.json.prev`. Operators of source deployments observe the new asset source and, offline, a new required delivery artifact.

## Migration

1. Online hosts: confirm the configured registry serves `@sparkelf/dsh-vendor-assets` at the version pinned by `VENDOR_ASSETS_VERSION` in `deploy/source/lib/common.sh` (the publish line syncs npmmirror).
2. Offline/intranet hosts: produce the tarball with `npm pack @sparkelf/dsh-vendor-assets@<pinned version>` on a connected machine, carry it with the deployment bundle, and pass `--vendor-assets-tar <path>` to `install.sh`/`upgrade.sh`.
3. Run install/upgrade. Confirm the sync log names the package source (no `docker create`/`docker cp`), then `curl -s http://<host>/static/vendor/manifest.json` returns the manifest with `Cache-Control: no-cache`, and a library URL such as `/static/vendor/echarts@5.5.0/echarts.min.js` returns 200 with `immutable` caching.