# Agent Note: Wanxiang vendor assets ship as a standalone managed package

Status: implemented

English | [中文](2026-12-14-vendor-assets-standalone-line.zh.md)

## Problem

The workspace image base layer provisions the pinned Wanxiang frontend libraries into `/opt/dataops/vendor`, and DataOps host deploy filled `$DATAOPS_HOME/vendor` by `docker create` + `docker cp` from that image (`sync_vendor_assets` in `deploy/source/lib/common.sh`). The host's static assets therefore depended on building, shipping, and loading a multi-GB workspace image, and the pins lived in a provision script duplicated byte-for-byte across the plus build context and dataops `infra/docker-workspace`. User direction (approved): 「应该拆出来，单独做一个托管资源的构建线；从镜像再拷出来没有这种做法」.

## Decision

The assets ship as `@sparkelf/dsh-vendor-assets` (`assets/vendor-assets/`, outside the pnpm workspace, zero dependencies, no runtime code): committed pinned bytes under `vendor/`, `vendor/manifest.json` in the core provision schema plus a `provenance` section (source registry, tarball URL, `dist.integrity`, `fetchedAt`), and `THIRD_PARTY_NOTICES.md` carrying the upstream license texts. The publication files whitelist is exactly `vendor/`, `README.md`, `README.zh.md`, `README.i18n.yaml`, `THIRD_PARTY_NOTICES.md` (npm auto-includes the README-family pairing record, as the cockpit carrier's published tarball does); consumers extract files, they do not import the package. The cockpit skill's committed vendor bytes are the precedent for this carrier form and stay untouched.

The pins and the provision/verify contract have one source: [provision-vendor-assets.mjs](../../../../assets/vendor-assets/scripts/provision-vendor-assets.mjs). The `verify-vendor-assets-line` gate asserts byte/manifest/pins consistency, provenance and notices coverage, and the exact whitelist with zero dependencies; the core behavior contracts (whitelist selection, version-directory layout, permissions, atomic manifest write, tree self-verification) are tested in [provision-vendor-assets.spec.ts](../../../../scripts/provision-vendor-assets.spec.ts). The workspace image carries no vendor production: the base-layer `vendor-assets` stage, the context provision copy, and the `verify-workspace-image` vendor assertion are retired, and `check-parity.sh` registers the provision script in `absent_expectations` so it cannot re-enter the mirror.

The build line is the independent `release:assets` command ([publish-assets.mjs](../../../../scripts/release/publish-assets.mjs)): assets-line gate, pack, tarball content gate (whitelist, required files, manifest equality, extracted-tree sha256 verification, no `workspace:` protocol), publish, registry readback (versions, dist-tag, downloaded-tarball byte equality), npmmirror sync. Asset cadence is independent of Plus releases (unchanged pins publish nothing), and the release-wave conductor's member derivation covers plugins, plus members, and the distribution — not payload packages.

DataOps host sync extracts the package: offline from the `npm pack` tarball carried with the deployment bundle (`--vendor-assets-tar`), online via `npm pack @sparkelf/dsh-vendor-assets@<VENDOR_ASSETS_VERSION pin>`; every file is verified against the manifest before landing, and the versioned-directory/`manifest.json.prev` rollback contract is unchanged. Image extraction (`docker create` + `docker cp`) is retired as the sync source, and the workspace image no longer provisions `/opt/dataops/vendor`: the package is the only host asset source, the host no longer requires a workspace image to obtain static assets, and offline delivery carries a ~0.9 MB tarball (2.4 MB of vendor bytes).

## Alternatives considered

**An `assets` wave inside release-wave.** Rejected: it couples asset publication to the Plus release conductor, whose member derivation does not cover payload packages, and edits a surface the in-flight distribution publish chain runs.

**Retire the context provision script inside the asset-line change.** Rejected: retirement removes the base-layer production and changes the base Dockerfile, which triggers an image rebuild; it rides the image batch instead, keeping the asset-line change free of image rebuilds.

**Keep the pins duplicated in an image provision script.** Rejected: two sources drift; the single core script plus the package gate gives one source, and the image carries no provision script at all.

**Provision at pack time instead of committed bytes.** Rejected: committed bytes make the tarball reproducible without a network fetch and reviewable in git, the form the cockpit skill vendor already uses.

## Consequences

Host asset sync is decoupled from the workspace image: offline delivery carries a ~0.9 MB tarball (2.4 MB of vendor bytes), the pins have one source, and no duplicate provisioning path remains — the image carries no vendor assets, and `check-parity.sh`'s `absent_expectations` guards the retired provision script against re-entry. Asset cadence is independent of Plus releases (unchanged pins publish nothing), and the release-wave member derivation covers plugins, plus members, and the distribution — not payload packages. Mirrored build-context files change in both repositories in one wave: `profile-defaults/plugin-pins.json` is a `check-parity` mirrored file, so a pin raise (e.g. cockpit 0.1.2) lands in the plus context and dataops `infra/docker-workspace` together; a one-sided raise drifts the parity gate until the other repository catches up (observed with the managed 0.4.12 / data-insight 0.1.8 raise).

## Related

- Agent Note [cockpit-3d-generator skill carrier](../feature/2026-12-12-cockpit-3d-generator-skill-carrier.md) — the committed-vendor-bytes carrier precedent.
- [Package README](../../../../assets/vendor-assets/README.md) — contents, pins, refresh/publish, host extraction contract.
- [Upgrade guide](../../../../docs/upgrade-guide/v0.3.0-rc.1/vendor-assets-sync-source/guide.md) — the deploy-operator migration for the sync source change.
