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

## Native alignment (final direction, 2026-12-17)

What DSH already does natively: `npx dsh` installs a package whose dependencies are bundle packages; a profile is `package.json` (`dependencies` + `dsh.profile.bundles`) plus `pnpm-lock.yaml`; `dsh plugin --profile <name> add <pkg>` runs pnpm in the profile and appends the bundle; a plugin upgrade is a specifier change plus pnpm.

The final direction is to let the Plus plugin layer follow that model:

- `@sparkelf/dsh-plus` becomes a standard bundle package (`dsh.bundle.patch` -> `cordis.patch.yml`) whose `dependencies` are the personal-edition plugins as ranges.
- A Plus profile is a standard DSH profile; it lists `@sparkelf/dsh-plus` (and its bundles) in `dsh.profile.bundles`.
- Installing is `dsh plugin --profile plus add @sparkelf/dsh-plus` (or a pre-listed bundle); pnpm installs the plugin closure.
- Updating a plugin is `dsh plugin --profile plus add @sparkelf/dsh-wechat@<version>` (pnpm); no Plus distribution release.
- Plus keeps only the piece DSH does not have: official-source patches (`patchSet`, `sourceBase`) applied and built by `apply` during install/base upgrades.
- Retired for the plugin layer: the edition package projection as authority and the shipped frozen `profile-lockfile` that pins plugin versions; `dsh-plus plugin update` may remain as a thin convenience wrapper around the pnpm path.

Current implementation: `@sparkelf/dsh-plus` declares the personal-edition plugins in its `dependencies` as caret ranges; a fresh profile takes its dependency specifiers from that table plus the bundle's runtime dependencies. `apply` preserves existing profile specifiers, refreshes a profile lockfile whose importer specifiers differ from the manifest before a frozen install, and records `.dsh-plus-baseline.json`. `dsh-plus update` installs the target version with pnpm, merges the new baseline dependencies (following the baseline unless the user changed the specifier), replaces `dsh.profile.bundles`, refreshes the lockfile, writes the baseline, and reruns `apply` only when `sourceBase` or the patch-set digest changed. The shipped per-edition `profile-lockfile` remains the release-gate baseline; a changed profile manifest is re-resolved instead of failing the frozen install. Removing that shipped lockfile and the remaining edition package lists from the release pipeline is the remaining follow-up.

## Whole-distribution upgrade (dsh-plus itself)

A `@sparkelf/dsh-plus` version carries more than plugin versions: its bundle `dependencies` (plugin ranges), its `dsh.profile.bundles`, its `cordis.patch.yml`, and `dshPlus.patchSet` + `dshPlus.sourceBase` (official source patches). Upgrading the distribution is a different flow from upgrading one plugin.

**Applied-baseline record.** The profile stores `.dsh-plus-baseline.json`: the applied plus version, `sourceBase`, a digest of the applied `patchSet`, and a snapshot of the baseline dependency specifiers. It is what tells an upgrade (a) whether official patches changed, and (b) whether a profile specifier still follows the baseline or was changed by the user.

**Case A — manifest/config-only upgrade (patchSet and sourceBase unchanged).**
1. Install the new `@sparkelf/dsh-plus` into the profile (pnpm: `dsh plugin --profile plus add @sparkelf/dsh-plus@<new>` or `dsh-plus update`).
2. Merge the new bundle dependencies into the profile `package.json`: add new packages; remove packages dropped from the baseline (only those whose specifier matched the old baseline); for an existing package, follow the new baseline specifier when the profile specifier still equals the old baseline specifier, otherwise keep the user's override.
3. Replace `dsh.profile.bundles` with the new bundle's list; pnpm refreshes `pnpm-lock.yaml`.
4. Write the new baseline record. No official source apply or build; restart.

**Case B — patch upgrade (patchSet or sourceBase changed).**
Do steps 1–4 of A, then run `apply` again against `sourceBase`: fetch the official source, apply the new patchSet, build, relink official packages into the profile, then rewrite the baseline record and restart. A `sourceBase` change is the official base upgrade: it needs the new official checkout the existing apply flow already handles.

**Manifest updates.** `package.json` dependencies and `dsh.profile.bundles` are merged as above; `pnpm-lock.yaml` is refreshed by pnpm; the user's own `cordis.patch.yml` layer is untouched; the bundle layers come from `dsh.profile.bundles`.

The profile baseline lives at `.dsh-plus-baseline.json` and is written by `apply` and by a manifest-only `update`; `dsh-plus update --to <version>` selects an explicit target for an upgrade test.
