# Agent Note: Fork gate machinery follows the release mirror

Status: implemented

English | [中文](2026-12-01-gate-machinery-mirror-alignment.zh.md)

## Problem

The repository's package sources and manifests sit on the official 0.2.3 base, while the fork's gate scripts enforce policies from before that base: the notices generator cannot load the aligned client build preset, the workspace constraints gate crashes on the current bundle manifest, and the release scripts branch on a retired experimental-publication list. A commit that passes the product still fails its own pre-commit machinery, so the last base alignment landed with `--no-verify`.

## Decision

The mirror release (`plus-123`) is the authority for the gate and release script chain; the fork's own release semantics are ported into that machinery rather than kept beside it.

- `scripts/experimental-package-policy.ts` carries the mirror's default-public policy. The fork's legacy prefixed directories (the agent-team family and `code-runtime-python`) join `LEGACY_PREFIXED_EXPERIMENTAL_PACKAGE_DIRECTORIES`; `code-runtime-python` is the one `PRIVATE_EXPERIMENTAL_PACKAGE_DIRECTORIES` entry because it publishes on the independent plus version line.
- The notices chain (`gen-third-party-notices` → `browser-bundled-externals` → `packages/client/tsdown.client.ts` → `bundle-input-isolation` → the policy) runs the mirror implementations, including `web-product-bundle-isolation` and `apps/web/product-isolation`. The generator reads `scripts/primary-runtime/lock.json` only when the runtime build ships one; the fork's pyproject-only runtime form discloses no bundled Python closure. The fork's copyleft authorization (`@huanlin/dsh-plugin-better-locale`), its `OVERRIDES` entries, and `MIT-0` stay in the generator.
- `check-workspace-constraints` takes the dsh family version from the plus distribution's `dshPlus.runtime.version` pin, the same authority `verify-plus-governance` checks the official source against; the root version tracks the plus line. `@sparkelf` manifests may name published versions of workspace members in every dependency section. Landlock packages keep the trusted-publishing repository URL. A package's `files` may declare either the mirror payload (with `src` and maps) or the legacy payload (without them) until the fork-owned packages align; the `./invariant` export pairing stays enforced.
- `publish-npm-baseline` discovers manifests through `npm-baseline-packages` and keeps the fork's `verify-built-package-invariants` worktree step. The `@sparkelf` patch packages publish through the plus family, whose patterns include `patches/npm/*`, not through the official baseline.
- `release/families`: `DshFamily` publishes every public experimental package and requires the installed entry's staged docs, upgrade guide, and source; `PlusFamily` keeps the fork's strict payload policy (`validateTarballPayload`).
- `translation-pairing-git` keeps the fork's blob helpers (`gitBlobHash`, `storeGitBlob`, `runGit`, `gitMergeInputPaths`, `readGitIndexBlobEntry`) as a superset of the mirror's content-read API. The merge driver fails closed on section-hash records: those records confirm translated blocks and name no recoverable owner blobs, so blob-triplet composition cannot read its inputs.
- The root manifest declares `vite` so repository-wide scripts resolve the inspector's devtools build configuration.

## Alternatives considered

**Relax the old gates in place.** Rejected: each relaxation would restate a policy the mirror already owns, and the next base alignment would diverge again.

**Migrate the adjacent subsystems in the same change.** The primary-runtime Python build form, the `build.ts` gate graph (aggregate tsconfigs and the desktop bundle step), and a section-hash merge-driver redesign each cascade past the gate machinery and need their own full-build or merge verification. They stay as they are, recorded here as the remaining divergence.

## Consequences

Pre-commit and the constraints gate pass on the aligned tree without `--no-verify`; the governance gate's only failure is the pre-existing `dshmarket` dual dependency owner. The payload transition is explicit: a fork-owned package may publish the legacy payload, and the gate accepts both consistent generations rather than silently dropping `src` and maps. The merge driver resolves no sidecar conflict until its redesign lands; every such conflict fails closed with a manual-resolution instruction.

## Verification

On 2026-12-01, on the aligned tree: `check-workspace-constraints` reports only the two `client-ui-agent-team` tsconfig face references owned by the concurrent agent-team work; `verify-plus-governance` fails only on `dshmarket must not have two dependency owners`; the notices, pairing, policy, baseline-discovery, isolation, build-environment, and release-family specs pass (629 tests across the focused lanes); `gen-third-party-notices` regenerates `THIRD_PARTY_NOTICES.md` cleanly; `check-vendor-manifest.sh`, the merge-driver probe, and `pnpm install` exit zero.
