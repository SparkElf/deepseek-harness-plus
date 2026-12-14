---
kind: upgrade-guide
description: "@sparkelf/dsh-plus retires the republish layer: apply owns the edition projection and a single install, official packages are source-linked, and the republish redirect exports are removed."
---

# `@sparkelf/dsh-plus` republish layer retired

English | [中文](guide.zh.md)

## Change

Before this release, `dsh-plus apply` rewrote a profile from the distribution's base bundle list, and the republish layer redirected patched official packages to `npm:@sparkelf/<pkg>@<version>-sparkelf.N` aliases. Promoting a base ran `scripts/release/republish-patched-official.mjs` first, and the host builder rewrote the aliases back to the official version, projected the edition offline, and installed the profile in several passes. `@sparkelf/dsh-plus` exported the redirect helpers `isRedirectAlias` (apply), `deriveRedirects`, `republishedName`, `assertRedirectsPublished` (manifest), `alignOfficialVersions`, `realignedOverride` (profile), and the generated `official-closure.generated` module.

The next release retires that layer. `dsh-plus apply --edition <id> [--exclude <pkg>] [--profile <dir>]` projects the edition itself, writes the profile requirements without any `@deepseek-ai/*` dependency, applies the source patches, runs one source install and `build:official`, and links the official packages from the patched source checkout. The profile `.pnpmfile.cjs` strips official edges from third-party manifests so the install never fetches a duplicate registry copy. A present profile `pnpm-lock.yaml` freezes the install offline through CLI flags. The exports `isRedirectAlias`, `deriveRedirects`, `republishedName`, `assertRedirectsPublished`, `alignOfficialVersions`, `realignedOverride`, and the `official-closure.generated` module are removed; the `release:republish-patched`, `gen-official-closure`, and `verify-official-closure` scripts are removed. Consumers of those internal exports and scripts are affected; deployments that only run `dsh-plus install`/`apply` are not.

## Migration

1. Replace any call to `dsh-plus apply` followed by a separate edition-bundle restore with `dsh-plus apply --dsh-root <checkout> --edition <id>`; apply now writes the edition's own bundle list.
2. Remove imports of `isRedirectAlias`, `deriveRedirects`, `republishedName`, `assertRedirectsPublished`, `alignOfficialVersions`, `realignedOverride`, and `official-closure.generated` from `@sparkelf/dsh-plus`; official packages resolve from the source checkout `apply` links, not from republish aliases.
3. Remove `release:republish-patched`, `gen-official-closure`, and `verify-official-closure` from any promotion runbook; a promotion builds the mirror and runs `dsh-plus-build --post-apply` to reuse the `build:official` artifacts.
4. Run `dsh-plus apply --dsh-root <checkout> --edition <id>` and confirm the profile `package.json` carries no `@deepseek-ai/*` dependency, `node_modules/@deepseek-ai/*` are symlinks into the source checkout, and `.dsh-plus/patchset.lock.json` records the edition's bundles.
