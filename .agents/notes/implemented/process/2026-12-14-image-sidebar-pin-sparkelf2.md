# Agent Note: Workspace image better-sidebar pin raises to 0.33.0-sparkelf.2

Status: implemented

English | [中文](2026-12-14-image-sidebar-pin-sparkelf2.zh.md)

## Problem

The plus edition raises `dsh-better-sidebar` to `0.33.0-sparkelf.2` (web sandbox preview fetches the document same-origin, inlines resources, and uses an opaque blob, removing the `allow-same-origin` weakening). The workspace image pin surface — `profile-defaults/plugin-pins.json` in both repositories, the vendored byte-mirror ARGs in `Dockerfile.plus-cli-src`/`Dockerfile.runtime-cli`, the `inputs.lock.json` vendor row, and the `build-workspace-final.sh` vendored list — stays at `0.33.0-sparkelf.1`. An image built from the new edition with the old image pin rewrites the edition's sidebar pin back to the weakened-isolation version.

## Decision

The image batch that consumes a new edition raises the image pin in the same batch when the edition change is a security fix: both repositories' `plugin-pins.json` take the single line `npm:@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.2` (the file is a `check-parity.sh` mirrored file, so the raise lands in both repositories together), and the vendored byte mirror moves to the registry tarball of the same version (`npm pack`, sha256 `a5250f27b23aa423bd905214c5cd8ee4aa46117667163356336185b8638f7a6c`, 5847404 bytes) across the ARGs, the lock row, and the build list. Image pins must not lag the edition's security fixes; leaving the image on a weakened isolation surface is drift debt, not release cadence. The vendored tarball remains an inspection byte mirror — the install pin is the registry version in `plugin-pins.json`.

## Consequences

The workspace image ships the sandbox-isolation convergence fix with the edition that carries it. The cross-repo single-line sync keeps `check-parity` green; a one-sided raise drifts the parity gate until the other repository catches up (the managed 0.4.12 / data-insight 0.1.8 window is the recorded lesson in the vendor-assets note).

## Alternatives considered

**Keep the image pin at sparkelf.1 until a later image batch.** Rejected: the image would ship the weakened `allow-same-origin` sandbox while the edition carries the convergence fix; lagging a security fix is drift debt, not release cadence.

**Raise only the plus plugin-pins.** Rejected: `plugin-pins.json` is a `check-parity` mirrored file; a one-sided raise drifts the parity gate until the dataops copy catches up.

## Related

- Agent Note [Wanxiang vendor assets standalone line](../architecture/2026-12-14-vendor-assets-standalone-line.md) — the mirrored-pin cross-repo sync discipline.
- [better-sidebar web sandbox preview fix](https://github.com/SparkElf/deepseek-harness-plus/pull/981) — the edition-side isolation convergence this pin consumes.
