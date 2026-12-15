---
kind: upgrade-guide
description: "publish-plus requires frozen-apply evidence together with boot-smoke evidence for a real publish; release:rehearse adds the frozen-apply phase."
---

# Plus publish: frozen-apply evidence requirement

English | [中文](guide.zh.md)

## Change

A real `publish-plus.mjs` publish previously required only `--boot-smoke-evidence`, whose online npm install resolves dependencies fresh and never uses the per-edition profile lockfile shipped inside the tarball. Shipped-lockfile defects (pnpmfile checksum mismatch, patchedDependencies not written to disk, wrong fetch order, carrier left in `.ignored`) reached users one production release at a time.

`publish-plus.mjs` now also requires `--frozen-apply-evidence` pointing to a passing `registry-frozen-apply.mjs` run for the same tarball: the full `dsh-plus apply` flow installs the shipped frozen lockfile in an isolated DSH_HOME mirror and checks the installation result, deploy pins, and boot/recovery. `release:rehearse` runs it as the `frozen-apply` phase (first the tests listed in the defect summary checklist once, then this check per edition); a failure blocks boot-smoke and publish-plan. `--dry-run` does not need either evidence file.

## Migration

1. Sync the deploy tools from the repository (`install-deploy-tools.sh --mode copy`) so `registry-frozen-apply.mjs` is present on the build host.
2. Pack the candidate (`publish-plus.mjs --dry-run --pack-out <tgz>`), then run `pnpm run release:frozen-apply -- --tarball <tgz> --edition <name> --evidence-out <json>`; mainland hosts pass `--registry https://registry.npmmirror.com`. Every edition pin must already be published. This check requests and locks its own heavy-tier resources, so do not wrap it in another `serial-heavy.sh --heavy`.
3. Publish with both evidence files: `--boot-smoke-evidence <boot.json> --frozen-apply-evidence <frozen.json>`. Both bind the tarball SHA-256; a mismatched digest or a failed check refuses the publish.
4. Or run `pnpm run release:rehearse -- --editions <list>` once: it produces both evidence files per edition and verifies the digest correspondence a real publish requires.
