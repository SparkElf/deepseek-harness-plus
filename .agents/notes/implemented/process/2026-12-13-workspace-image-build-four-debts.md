# Agent Note: Workspace image build four stall/drift root causes and their fixes

Status: implemented

English | [中文](2026-12-13-workspace-image-build-four-debts.zh.md)

## Problem

The Plus workspace image build (base 0.3.0-alpha.1, alpha.271) stalled repeatedly and shipped stale plugin pins. Four independent root causes were found and fixed together; each is a mechanism fact a future build must not regress.

1. DataOps plugin pins never reached the Plus build context. `build-workspace-final.sh` builds the Plus layer from the Plus checkout's `images/workspace/context/profile-defaults/plugin-pins.json` (Dockerfile.plus-cli-src COPYs it and `pin-plus-plugins.mjs` rewrites the tarball metadata from it). `build-dataops-workspace.sh` only copied `dataops-required-plugins.json` and the entrypoint into the DataOps overlay stage; it never propagated the DataOps `plugin-pins.json` into the Plus build context. The Plus context therefore kept stale pins (dataops-managed 0.4.8 / credential-manager 0.1.5 / proactive-agent 0.1.11) while the DataOps repo carried the reviewed edition pins (0.4.11 / 0.1.6 / 0.1.13 / knowledge-base 0.6.80 / data-insight 0.1.7). The install resolved the stale pins and the new base rejected them.
2. alias-strip used the alias version instead of the official base. `build-personal-release.sh` stripped republished `npm:@sparkelf/...@<version>` aliases to `s.slice(s.lastIndexOf('@') + 1)` — the alias's own `-sparkelf.N` generation version — for the initial official install. A republish alias's generation version differs from the official base it was cut against, so the initial install resolved a version the official packages do not carry.
3. Domestic mirror registries are far slower than npmjs from this VM. The build defaulted `source_registry` to npmmirror and `plus_registry` to the Tencent mirror. Measured from the build network (`--network host`), npmmirror tarball downloads ran 1–46 KiB/s (pnpm WARN below 50 KiB/s) while npmjs ran ~560 KiB/s — a 10–50x gap that made a ~2020-package install look hung. npmjs/nodejs.org/github were all reachable (HTTP 200), so this was throughput, not a deadlock.
4. pnpm store cache-mount `sharing=shared` let a killed build hold the store lock. Dockerfile.plus-cli-src mounted the pnpm store (`dsh-pnpm-store`) and metadata (`dsh-pnpm-meta`) caches with `sharing=shared`. pnpm's content-addressable store is not concurrent-safe. A build killed mid-install left a held store lock; every later source/profile install then waited on it with no progress. `docker buildx du --verbose` showed the mount `Shared:false` while the install made no progress — the diagnostic for this stall.

A fifth, related discipline gap: disposable acceptance webs (verify-271-personal:3084, verify-271-team:3085, verify-269-gate:3086) left listening after acceptance kept MemAvailable below the serial-heavy `--heavy` admission gate. The full typecheck spawned by `typecheck-changed` (and by the pre-push hook) then waited on that gate with a CPU-0 worker: the 5.25h "marathon" and the later solo runs were starvation, not swap thrash.

## Decision

`build-dataops-workspace.sh` copies the DataOps `plugin-pins.json` into the Plus context `profile-defaults/` before invoking `build-workspace-final.sh`, making the DataOps pin the single source. The host alias-strip fix reads the official base version from the mirror's `packages/bundle/web-app/package.json` and strips aliases to that official base (the overrides still redirect to the republished alias at its own generation); the repo syncs that host fix. Both registries default to npmjs; a caller may still override via `DSH_SOURCE_REGISTRY` / `DSH_PLUS_INSTALL_REGISTRY`. The pnpm store and meta mounts use `sharing=locked`, serializing them (the source install releases the store before the profile install acquires it), matching the single-slot heavy build semantics; the npm cache mount stays `sharing=shared` (npm's cache is concurrent-safe). `build-workspace-image.spec.mjs` mechanically pins store/meta to `locked` and refuses a regression to `shared`. Acceptance targets stop immediately after use; before any `--heavy` task the admission reading is checked (`serial-heavy.sh --status`) and disposable targets / page cache cleared first.

## Alternatives considered

**Manual pin copy as the propagation mechanism.** A manual copy of `plugin-pins.json` into the Plus context was the accepted stopgap; it leaves the DataOps pin and the Plus context free to drift again on the next build, so the script propagation retires it.

**Stripping aliases to their own generation version.** `s.slice(s.lastIndexOf('@') + 1)` is simpler but resolves the `-sparkelf.N` generation the official packages do not carry; stripping to the official base version read from the mirror is the correct initial-install caliber.

**Keeping the domestic mirror defaults.** npmmirror/Tencent are the usual mainland choice, but measured from this build network they are 10–50x slower than npmjs and make a large install look hung; npmjs is reachable here, so it is the default and the mirrors remain caller overrides.

**`sharing=shared` on the pnpm store.** Shared cache mounts let concurrent builds reuse one store, but pnpm's store is not concurrent-safe and a killed build holds the lock; `sharing=locked` trades that reuse for correctness. Pruning `exec.cachemount` clears a leftover lock before a retry.

**Leaving acceptance webs running for reuse.** Keeping disposable verify webs listening saves a restart but holds MemAvailable below the heavy admission gate and starves every later heavy task; stopping them immediately is the discipline. Killing the three verify webs (pid ownership checked: DSH_HOME=verify-*, ports 3084/3085/3086, not production 3080/3101/3000) raised MemAvailable 6.49G→7.07G and the solo typecheck passed in 191s.

## Consequences

The DataOps pin is the single source for the Plus build context, the initial official install resolves the official base version, large installs run at npmjs throughput, and a killed build no longer holds the pnpm store lock against later installs. The image post-build freeze chain (VM pnpm metadata throttled/lost; frozen-offline and even pre-materialized node_modules still re-resolve online inside dsh-plus apply; the export buildkit→docker-store write freezes) is recorded in the batch REPORT; A2 COPY-only (zero pnpm / zero apply in the image) is wired but disabled this batch pending a node:24-trixie base rebuild (host Node24 ABI137 vs base Node26 ABI147 would reject host-built native addons).
