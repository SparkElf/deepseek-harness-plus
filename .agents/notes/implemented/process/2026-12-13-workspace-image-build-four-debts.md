---
kind: process
status: implemented
date: 2026-12-13
---

# Workspace image build: four stall/drift root causes and their fixes

English | [中文](2026-12-13-workspace-image-build-four-debts.zh.md)

The Plus workspace image build (base 0.3.0-alpha.1, alpha.271) stalled repeatedly and shipped stale plugin pins. Four independent root causes were found and fixed together; each is a mechanism fact a future build must not regress.

## 1. DataOps plugin pins never reached the Plus build context

`build-workspace-final.sh` builds the Plus layer from the Plus checkout's `images/workspace/context/profile-defaults/plugin-pins.json` (Dockerfile.plus-cli-src COPYs it and `pin-plus-plugins.mjs` rewrites the tarball metadata from it). `build-dataops-workspace.sh` only copied `dataops-required-plugins.json` and the entrypoint into the DataOps overlay stage; it never propagated the DataOps `plugin-pins.json` into the Plus build context. The Plus context therefore kept stale pins (dataops-managed 0.4.8 / credential-manager 0.1.5 / proactive-agent 0.1.11) while the DataOps repo carried the reviewed edition pins (0.4.11 / 0.1.6 / 0.1.13 / knowledge-base 0.6.80 / data-insight 0.1.7). The install resolved the stale pins and the new base rejected them. Fix: `build-dataops-workspace.sh` copies the DataOps `plugin-pins.json` into the Plus context `profile-defaults/` before invoking `build-workspace-final.sh`, making the DataOps pin the single source. A manual copy was the accepted stopgap; this script change retires it.

## 2. alias-strip used the alias version instead of the official base

`build-personal-release.sh` stripped republished `npm:@sparkelf/...@<version>` aliases to `s.slice(s.lastIndexOf('@') + 1)` — the alias's own `-sparkelf.N` generation version — for the initial official install. A republish alias's generation version differs from the official base it was cut against, so the initial install resolved a version the official packages do not carry. The host fix reads the official base version from the mirror's `packages/bundle/web-app/package.json` and strips aliases to that official base (the overrides still redirect to the republished alias at its own generation). This repo syncs that host fix; the host-only drift is retired.

## 3. Domestic mirror registries are far slower than npmjs from this VM

The build defaulted `source_registry` to npmmirror and `plus_registry` to the Tencent mirror. Measured from the build network (`--network host`), npmmirror tarball downloads ran 1–46 KiB/s (pnpm WARN below 50 KiB/s) while npmjs ran ~560 KiB/s — a 10–50x gap that made a ~2020-package install look hung. npmjs/nodejs.org/github were all reachable (HTTP 200), so this was throughput, not a deadlock. Fix: default both registries to npmjs; a caller may still override via `DSH_SOURCE_REGISTRY` / `DSH_PLUS_INSTALL_REGISTRY`.

## 4. pnpm store cache-mount sharing=shared let a killed build hold the store lock

Dockerfile.plus-cli-src mounted the pnpm store (`dsh-pnpm-store`) and metadata (`dsh-pnpm-meta`) caches with `sharing=shared`. pnpm's content-addressable store is not concurrent-safe. A build killed mid-install left a held store lock; every later source/profile install then waited on it with no progress. `docker buildx du --verbose` showed the mount `Shared:false` while the install made no progress — the diagnostic for this stall. Fix: `sharing=locked` on the pnpm store and meta mounts serializes them (the source install releases the store before the profile install acquires it), matching the single-slot heavy build semantics. The npm cache mount stays `sharing=shared` (npm's cache is concurrent-safe). `build-workspace-image.spec.mjs` mechanically pins store/meta to `locked` and refuses a regression to `shared`. Pruning `exec.cachemount` clears a leftover lock before a retry.