---
kind: upgrade-guide
description: "publish-plus requires a frozen-apply evidence beside the boot-smoke evidence for a real publish; release:rehearse gains the frozen-apply phase."
---

# Plus publish: frozen-apply evidence gate

English | [中文](guide.zh.md)

## Change

A real `publish-plus.mjs` publication required only `--boot-smoke-evidence`, whose online npm install re-resolves dependencies and never consumes the per-edition profile lockfile the tarball ships. Shipped-lockfile defects (pnpmfile checksum mismatch, unmaterialized patchedDependencies, fetch ordering, carrier left in `.ignored`) reached consumers one production wave at a time.

`publish-plus.mjs` now also requires `--frozen-apply-evidence` naming a green `registry-frozen-apply.mjs` run for the same tarball: the full `dsh-plus apply` chain consuming the shipped frozen lockfile in an isolated DSH_HOME mirror, with consumption assertions, deploy-pin verification, and boot/recovery. `release:rehearse` runs it as the `frozen-apply` phase (the consolidated defect-inventory specs once, then the gate per edition) and blocks boot-smoke and publish-plan on failure. `--dry-run` is exempt from both evidence gates.

## Migration

1. Sync the deploy tools from the repository (`install-deploy-tools.sh --mode copy`) so `registry-frozen-apply.mjs` is present on the build host.
2. Pack the candidate (`publish-plus.mjs --dry-run --pack-out <tgz>`), then run `pnpm run release:frozen-apply -- --tarball <tgz> --edition <name> --evidence-out <json>`; mainland hosts pass `--registry https://registry.npmmirror.com`. Every edition pin must already be published. The gate gates its own heavy steps, so run it without an outer `serial-heavy.sh --heavy` wrapper.
3. Publish with both evidences: `--boot-smoke-evidence <boot.json> --frozen-apply-evidence <frozen.json>`. Both bind the tarball SHA-256; a mismatched digest or a red assertion refuses the publish.
4. Or run `pnpm run release:rehearse -- --editions <list>` once: it produces both evidence files per edition and verifies the digest joins a real publish enforces.
