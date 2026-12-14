# Agent Note: Wanxiang vendor assets ship as a standalone managed package

Status: implemented

English | [中文](2026-12-14-vendor-assets-standalone-line.zh.md)

## Problem

The workspace image base layer provisions the pinned Wanxiang frontend libraries into `/opt/dataops/vendor`, and DataOps host deploy filled `$DATAOPS_HOME/vendor` by `docker create` + `docker cp` from that image (`sync_vendor_assets` in `deploy/source/lib/common.sh`). The host's static assets therefore depended on building, shipping, and loading a multi-GB workspace image, and the pins lived in a provision script duplicated byte-for-byte across the plus build context and dataops `infra/docker-workspace`. User direction (approved): 「应该拆出来，单独做一个托管资源的构建线；从镜像再拷出来没有这种做法」.

## Decision

The assets ship as `@sparkelf/dsh-vendor-assets` (`assets/vendor-assets/`, outside the pnpm workspace, zero dependencies, no runtime code): committed pinned bytes under `vendor/`, `vendor/manifest.json` in the image-provision schema plus a `provenance` section (source registry, tarball URL, `dist.integrity`, `fetchedAt`), and `THIRD_PARTY_NOTICES.md` carrying the upstream license texts. The publication files whitelist is exactly `vendor/`, `README.md`, `README.zh.md`, `README.i18n.yaml`, `THIRD_PARTY_NOTICES.md` (npm auto-includes the README-family pairing record, as the cockpit carrier's published tarball does); consumers extract files, they do not import the package. The cockpit skill's committed vendor bytes are the precedent for this carrier form and stay untouched.

The pins and the provision/verify contract have one source: [provision-vendor-assets.mjs](../../../../assets/vendor-assets/scripts/provision-vendor-assets.mjs). The workspace build context copy is a byte-identical derived artifact refreshed by `release:assets:sync`, which also updates the `inputs.lock.json` digest row and, with `--dataops`, the dataops `infra/docker-workspace` copy. The `verify-vendor-assets-line` gate asserts copy/core/lock agreement, byte/manifest/pins consistency, provenance and notices coverage, and the exact whitelist with zero dependencies.

The build line is the independent `release:assets` command ([publish-assets.mjs](../../../../scripts/release/publish-assets.mjs)): assets-line gate, pack, tarball content gate (whitelist, required files, manifest equality, extracted-tree sha256 verification, no `workspace:` protocol), publish, registry readback (versions, dist-tag, downloaded-tarball byte equality), npmmirror sync. Asset cadence is independent of Plus releases (unchanged pins publish nothing), and the release-wave conductor's member derivation covers plugins, plus members, and the distribution — not payload packages.

DataOps host sync extracts the package: offline from the `npm pack` tarball carried with the deployment bundle (`--vendor-assets-tar`), online via `npm pack @sparkelf/dsh-vendor-assets@<VENDOR_ASSETS_VERSION pin>`; every file is verified against the manifest before landing, and the versioned-directory/`manifest.json.prev` rollback contract is unchanged. Image extraction (`docker create` + `docker cp`) is retired as the sync source: the host no longer requires a workspace image to obtain static assets, and offline delivery carries a ~0.9 MB tarball (2.4 MB of vendor bytes) instead. The workspace image base layer keeps provisioning the same assets as a host fallback; removing that production, the context copy, and the `verify-workspace-image` vendor assertion belongs to the next image batch, so this change triggers no image rebuild.

## Alternatives considered

**An `assets` wave inside release-wave.** Rejected: it couples asset publication to the Plus release conductor, whose member derivation does not cover payload packages, and edits a surface the in-flight distribution publish chain runs.

**Retire the context provision script in this change.** Rejected: the Dockerfile still COPYs it for the base-layer fallback; retirement belongs to the image batch that removes the production, keeping this change free of image rebuilds.

**Keep the pins duplicated in the image script.** Rejected: two sources drift; the derived-copy plus parity gate gives one source without touching the Dockerfile or the lock semantics.

**Provision at pack time instead of committed bytes.** Rejected: committed bytes make the tarball reproducible without a network fetch and reviewable in git, the form the cockpit skill vendor already uses.

## Consequences

Host asset sync is decoupled from the workspace image: offline delivery carries a ~0.9 MB tarball (2.4 MB of vendor bytes), and the pins have one source with a parity gate over the derived copies. The trade-off keeps a duplicate provisioning path alive by design: the workspace image base layer still provisions the same assets as a host fallback, and the context copy plus the `verify-workspace-image` vendor assertion remain until the next image batch removes that production. Asset cadence is independent of Plus releases (unchanged pins publish nothing), and the release-wave member derivation covers plugins, plus members, and the distribution — not payload packages.

## Related

- Agent Note [cockpit-3d-generator skill carrier](../feature/2026-12-12-cockpit-3d-generator-skill-carrier.md) — the committed-vendor-bytes carrier precedent.
- [Package README](../../../../assets/vendor-assets/README.md) — contents, pins, refresh/publish, host extraction contract.
- [Upgrade guide](../../../../docs/upgrade-guide/v0.3.0-rc.1/vendor-assets-sync-source/guide.md) — the deploy-operator migration for the sync source change.
