# Agent Note: Fork gate machinery follows the release mirror

Status: implemented

English | [中文](2026-12-01-gate-machinery-mirror-alignment.zh.md)

## Problem

The repository's package sources and manifests sit on the official 0.2.3 base, while the fork's gate scripts enforce policies from before that base: the notices generator cannot load the aligned client build preset, the workspace constraints gate crashes on the current bundle manifest, and the release scripts branch on a retired experimental-publication list. A commit that passes the product still fails its own pre-commit machinery, so the last base alignment landed with `--no-verify`.

## Decision

The mirror release (`plus-123`) is the authority for the gate and release script chain; the fork's own release semantics are ported into that machinery rather than kept beside it.

- `scripts/experimental-package-policy.ts` carries the default-public policy with an empty `PRIVATE_EXPERIMENTAL_PACKAGE_DIRECTORIES`. The fork's still-prefixed directories, including `code-runtime-python`, hold entries in `LEGACY_PREFIXED_EXPERIMENTAL_PACKAGE_DIRECTORIES` until promotion renames them; `code-runtime-python` publishes on the shared dsh family version ([baseline three-reds decision](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.md)).
- The notices chain (`gen-third-party-notices` → `browser-bundled-externals` → `packages/client/tsdown.client.ts` → `bundle-input-isolation` → the policy) runs the mirror implementations, including `web-product-bundle-isolation` and `apps/web/product-isolation`. The generator reads `scripts/primary-runtime/lock.json` only when the runtime build ships one; the fork's pyproject-only runtime form discloses no bundled Python closure. The fork's copyleft authorization (`@huanlin/dsh-plugin-better-locale`), its `OVERRIDES` entries, and `MIT-0` stay in the generator.
- `check-workspace-constraints` runs the official strict form the official-layer redo shipped: the dsh family version comes from the root manifest, every workspace-member range uses the workspace protocol (`workspace:*` for the dsh family, `workspace:~` for vendored and native members), release members carry the canonical publication payload, and Landlock manifests name the official public source home while the release packer projects the workflow repository only into pack staging. The [baseline three-reds decision](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.md) aligns the remaining consumers; the `./invariant` export pairing stays enforced.
- `publish-npm-baseline` discovers manifests through `npm-baseline-packages` and keeps the fork's `verify-built-package-invariants` worktree step. The `@sparkelf` patch packages publish through the plus family, whose patterns include `patches/npm/*`, not through the official baseline.
- `release/families`: `DshFamily` publishes every public experimental package and requires the installed entry's staged docs, upgrade guide, and source; `PlusFamily` keeps the fork's strict payload policy (`validateTarballPayload`).
- `translation-pairing-git` keeps the fork's blob helpers (`gitBlobHash`, `storeGitBlob`, `runGit`, `gitMergeInputPaths`, `readGitIndexBlobEntry`) as a superset of the mirror's content-read API. The merge driver fails closed on section-hash records: those records confirm translated blocks and name no recoverable owner blobs, so blob-triplet composition cannot read its inputs.
- The root manifest declares `vite` so repository-wide scripts resolve the inspector's devtools build configuration.

## Alternatives considered

**Relax the old gates in place.** Rejected: each relaxation would restate a policy the mirror already owns, and the next base alignment would diverge again.

**Migrate the adjacent subsystems in the same change.** The primary-runtime Python build form, the `build.ts` gate graph (aggregate tsconfigs and the desktop bundle step), and a section-hash merge-driver redesign each cascade past the gate machinery and need their own full-build or merge verification. They stay as they are, recorded here as the remaining divergence.

## Consequences

Pre-commit passes on the aligned tree without `--no-verify`; the governance gate's only failure is the pre-existing `dshmarket` dual dependency owner. Every release member publishes the canonical payload; the [baseline three-reds decision](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.md) aligned the fork-owned packages that still carried the legacy form. The merge driver resolves no sidecar conflict until its redesign lands; every such conflict fails closed with a manual-resolution instruction.

## Verification

The notices, pairing, policy, baseline-discovery, isolation, build-environment, and release-family specs pass (629 tests across the focused lanes); `gen-third-party-notices` regenerates `THIRD_PARTY_NOTICES.md` cleanly; `check-vendor-manifest.sh`, the merge-driver probe, and `pnpm install` exit zero. The constraints-gate verification belongs to the [baseline three-reds decision](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.md), which aligns the consumers to the official strict check.
