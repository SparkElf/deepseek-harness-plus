# dsh-plus plugin version ownership: profile-owned plugin specifiers

English | [中文](dsh-plus-plugin-fusion.zh.md)

- Date: 2026-12-16 (Asia/Shanghai).
- Status: **final** — profile owns plugin specifiers; `dsh-plus plugin update`; patch governance tiers.
- Context: bumping one plugin (`@sparkelf/dsh-wechat` 0.1.0 → 0.1.1) in a running Plus deployment required a full Plus release: bump the plugin, publish it, bump the distribution pin, bump Plus, run `release:rehearse`, `publish-plus`, rebuild the release mirror, and switch.

## Problem

The plugin set of a Plus deployment is written twice.

- The DSH-native owner is the **profile**: `profiles/<name>/package.json` lists the plugin dependencies, `dsh.profile.bundles` lists the bundle layers, and `dsh plugin --profile <name> add <pkg>` (or the plugin manager) changes both with pnpm.
- The Plus layer adds `dshPlus.editions.<edition>.{bundles,packages}` and exact `dependencies` pins in `@sparkelf/dsh-plus`, and ships `profile-lockfile/<edition>/pnpm-lock.yaml`. `dsh-plus manifest` / `apply` project the edition into the profile, and `writeProfileComposition` rewrites the profile dependency specifiers from that projection.

Because the shipped lockfile pins every plugin exactly, a single plugin version change re-runs the whole distribution release chain. `release:rehearse` then packs every plus-line member and builds the full distribution, so it fails on defects unrelated to the changed plugin (for example a checkout that was never built, or a sibling `file:` source that is absent).

## Fusion design

The profile owns the plugin specifiers after it is created. The edition is the baseline, not a lock.

1. **Baseline only on absence.** Edition projection writes a dependency specifier when the profile does not already declare the package. An existing explicit specifier in the profile is preserved across `manifest` / `apply`; `writeProfileComposition` must not overwrite a profile dependency whose specifier differs from the edition pin.
2. **One command updates one plugin.** `dsh-plus plugin update <name>[@<specifier>]` changes the profile's own dependency specifier, refreshes the profile lockfile, installs, edits nothing else, and reports the restart step. No new `@sparkelf/dsh-plus` release is needed.
3. **The release flow stays for the baseline.** A fresh profile still gets the edition's bundles, packages, patches and lockfile. The next distribution release refreshes the baseline; profiles that already carry an explicit specifier keep it.

### Command contract

`dsh-plus plugin update <name>[@<specifier>] [--profile <name>] [--dsh-root <dir>]`

- Resolve the profile (default `plus`), read its `package.json`, and require `<name>` to already be a dependency; adding a new plugin stays with `dsh plugin --profile <name> add`.
- Set the dependency specifier to the requested one. Without `@<specifier>`, use the newest registry version above the installed one.
- Refresh `pnpm-lock.yaml` with `pnpm install --lockfile-only`, then install with `pnpm install --frozen-lockfile` in the profile directory so the profile's pnpm workspace and `.pnpmfile.cjs` official roster apply unchanged.
- On failure restore the previous `package.json` and `pnpm-lock.yaml` before exiting non-zero.
- Print the restart step; the command never restarts the service itself.

### Invariants

- The profile manifest stays the DSH-native profile: `dependencies` plus `dsh.profile.bundles`.
- A profile-owned specifier survives `dsh-plus manifest` and `dsh-plus apply`.
- A failed `plugin update` leaves the profile byte-identical to before the command.

## Non-goals

- The official-package patch set, source base alignment, and omission rules stay owned by `apply`.
- Fresh-install baseline lockfile generation stays with distribution publication.

## Verification

- Unit tests cover specifier rewriting, missing dependency refusal, lockfile pnpm arg construction, and rollback of both files on install failure.
- An end-to-end acceptance runs `dsh-plus plugin update @sparkelf/dsh-wechat@0.1.1` against a copy of a release profile, then `dsh-plus manifest` to prove the specifier survives, and `check-profile-scope` to prove the profile tree stays healthy.

## Patch governance

Enhancements to the official base source are not owned by the profile model. They follow four tiers, in order:

1. **Official extension point** — a bundle `cordis.patch.yml` configuration layer, or a standalone plugin package, expresses the enhancement without touching official source. This is the first choice for any new enhancement.
2. **Upstream** — a generic enhancement goes to the official repository as an issue or pull request. An accepted change removes the patch.
3. **Fork patch set** — only when upstream will not take it. Each entry stays small, applies with `git apply --check` to official source, is pinned to `sourceBase`, and is re-checked on every base upgrade.
4. **pnpm `patchedDependencies`** — small fixes to third-party npm packages, pinned to the version; a stopgap, not a destination.

`dshPlus.patchSet` remains owned by `apply` and runs on base installation and upgrades, never on `dsh-plus plugin update`.

## Phases

1. `dsh-plus plugin update` plus profile-owned specifier preservation in `writeProfileComposition` (this change).
2. Patch classification audit: move configuration-layer patches to `cordis.patch.yml`, standalone-plugin candidates to their own packages, and file upstream links for the rest.
