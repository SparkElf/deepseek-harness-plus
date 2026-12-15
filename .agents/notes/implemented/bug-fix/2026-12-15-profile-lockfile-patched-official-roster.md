# Agent Note: Profile lockfile roster includes source-patched official packages

Status: implemented

English | [中文](2026-12-15-profile-lockfile-patched-official-roster.zh.md)

## Problem

`generate-profile-lockfile.mjs` passed `--official-roster-from` a bare `git archive` of the pinned `sourceBase` revision. `dsh-plus apply --source-only` applies the distribution's `dsh-source` patches before enumerating the official workspace roster, and those patches create official packages: at 0.2.9-alpha.286 the residual patches add nine official packages (`dsh-code-runtime`, `dsh-code-runtime-worker-thread`, `dsh-e2b`, `dsh-experimental-code-runtime-python`, `dsh-fs-e2b`, `dsh-invariants`, `dsh-subprocess-e2b`, `dsh-web-search-exa`, `dsh-web-search-perplexity`). The bare archive roster has 477 official packages while the patched checkout roster has 486. `writeProfilePnpmfile` embeds the sorted roster in `.pnpmfile.cjs`, so the generated pnpmfile checksum (`sha256-6UE7K…` bare) differed from the checksum of the pnpmfile `apply` writes (`sha256-cnVuI3…` patched). Frozen profile installs on team mirrors refused with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` naming `pnpmfileChecksum` once `apply` owned fetch and frozen install.

## Decision

`applyOfficialSourcePatches()` in `scripts/release/generate-profile-lockfile.mjs` applies the distribution's applicable `dsh-source` patches to the materialized archive after `materializeOfficialCheckout()`. It selects entries with `target.kind === 'dsh-source'` whose `dsh` range matches the materialized checkout's version (the same range check as `apply`), applies them in patch-id order (the same group sort as `apply --source-only`), and fails loudly when a declared patch payload is missing. The patched tree is passed to `dsh-plus manifest --official-roster-from`; the product CLI's `readOfficialRoster` (`pnpm -r list --json --depth -1`) and `writeProfilePnpmfile` remain the single roster enumeration and pnpmfile writer shared with `apply`, so generation-time and consumer checksums are computed from the same roster and template.

## Alternatives considered

**Derive added packages from `patchSet` `target.packages` and union with the bare roster.** Rejected: a patch entry can create a package whose name is not listed in `target.packages`, or rename a manifest name; only enumerating the patched workspace matches what `apply` links.

**Replicate the pnpmfile writer inside the generator.** Rejected: a second template drifts from `writeProfilePnpmfile`, the same failure class retired by the pnpmfile single-source fix.

## Consequences

- Shipped lockfiles record `pnpmfileChecksum` over the patched official roster (486 at 0.2.9-alpha.286), matching frozen consumers; all four editions regenerate with that checksum.
- A future source patch that creates or removes an official workspace package is reflected automatically; the generator keeps no package list.
- Local regeneration still needs the edition's pinned `@sparkelf/*` versions published; the release wave publishes plus members before the distribution, and 0.2.9-alpha.286 pins are unpublished until that wave runs.

## Testing

`scripts/release/generate-profile-lockfile.spec.ts` adds a source patch that creates an official workspace package. The positive control verifies the shipped pnpmfile checksum equals the consumer-side checksum from a patched checkout enumerated through `readOfficialRoster` and written through `writeProfilePnpmfile`; the negative control verifies the bare roster without the patch yields a different checksum. Additional cases pin skipping patches outside the checkout's `dsh` range and failing loudly when a payload is missing. The focused file passes (21 tests). Regenerated `personal`, `team`, `intranet-team`, and `police` lockfiles against a published-version copy (286 pins rewritten to published 285 for local generation because 286 is not yet published) all record the 486-official checksum `sha256-cnVuI3FykOHMDoqkHhEgWtqg0QHErLhFEJa4/HZov5k=`, which differs from the bare 477-official checksum `sha256-6UE7KDEVaOzwBfHV69UIpHrcfP1Iy6YvVSO6Z9zZoR8=`. Evidence is in `/root/.dsh/evidence/lockfile-roster-fix/`.

## Related

[pnpmfile single-source Agent Note](2026-12-14-plus-shipped-lockfile-pnpmfile-single-source.md) and [npm-patch Agent Note](2026-12-14-plus-shipped-lockfile-npm-patches.md).
