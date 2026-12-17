# Workspace image Plus layer follows the native dsh-plus mechanism

English | [中文](workspace-image-new-mechanism.zh.md)

- Date: 2026-12-17 (Asia/Shanghai).
- Status: current build model for the `images/workspace` Plus layer.

## Old mechanism

The workspace Plus layer used the pre-alignment distribution shape. `@sparkelf/dsh-plus` pinned its plugin versions in `dshPlus.profile.dependencies`, the image edited the tarball to add `@anysearch/anysearch-dsh` and `@sparkelf/dsh-dataops-im` to `dshPlus.editions.team`, and the image repacked the tarball to expand `workspace:` ranges and pin CLI npm dependencies to the profile versions. The distribution was the carrier but not a profile dependency: the image ran `dsh-plus install --edition team --dry-run`, moved `profiles/plus` to `dataops-web`, and extracted the tarball into `profiles/dataops-web/node_modules/@sparkelf/dsh-plus` by hand. The source and profile halves ran as two phases through `apply-plus.sh --phase source` (`dsh-plus apply --source-only`) and `--phase profile` (`dsh-plus apply --skip-build`), copying the shipped per-edition lockfile into the profile before apply.

## New mechanism

The distribution now follows the native DSH profile model. `@sparkelf/dsh-plus` declares the personal plugins as caret ranges in its top-level `dependencies`; `dshPlus.profile.dependencies` holds the team extras; `dshPlus.editions.team` lists the team packages and bundles. A fresh profile manifest declares `@sparkelf/dsh-plus` itself, so pnpm installs the carrier. `dsh-plus install --edition team --dsh-root /opt/dsh-source` runs profile materialization and apply as one command: it writes the edition projection (including the carrier dependency), applies the patch set to the official source, runs the official build, installs the profile from its own manifest, relinks the source-built official packages, and records the baseline. `writeProfileRequirements` adds only dependencies the profile does not already declare, and a stale profile lockfile is refreshed with `pnpm install --lockfile-only`.

The image Plus layer becomes:

1. `source-deps` unpacks the official source tarball and runs the frozen source pnpm install, unchanged.
2. `plus-inputs` runs `npm install -g /tmp/sparkelf-dsh-plus.tgz` from the published tarball (`publish-plus` expands `workspace:` ranges before publishing) and rewrites the source `ui-sidebar-documentpreview` `xlsx` dependency from the unreachable `cdn.sheetjs.com` URL to the vendored `/opt/dsh-vendor/xlsx-0.20.3.tgz` tarball.
3. `plus-build` runs `apply-plus.sh prepare`, then `dsh-plus install --edition team --dsh-root /opt/dsh-source`, renames `profiles/plus` to the runtime's `dataops-web` directory, and runs `apply-plus.sh repair`. The repair adds the DataOps-only `@sparkelf/dsh-dataops-im` bundle row (its package comes from team.packages, but the reviewed team edition does not mount it), repairs the compiled chat bundle, flattens the slots copies, prunes build-only files, and optionally runs the runtime prune in the same layer.

## Removed steps and why

- **Tarball edits for anysearch and dataops-im.** `team.packages` and `team.bundles` already carry `@anysearch/anysearch-dsh`; `@sparkelf/dsh-dataops-im` is in `team.packages` and only the workspace-specific bundle row remains, added to the installed profile by `apply-plus.sh repair`. Editing the tarball duplicated the distribution manifest and hid drift.
- **Tarball repack and CLI dependency pin loop.** `publish-plus` expands `workspace:` ranges and the first-party dependency versions come from the released tarball; pinning CLI npm dependencies to profile exact versions belonged to the old version-ownership model.
- **Dry-run skeleton and manual carrier extraction.** The fresh profile manifest declares `@sparkelf/dsh-plus`, so a profile install puts the carrier in `node_modules/@sparkelf/dsh-plus` itself. Extracting the tarball by hand is redundant and contradicted the manifest.
- **Two-phase source/profile apply and shipped-lockfile copy.** The staged split existed so a profile-only change could reuse a prebuilt source marker, but it required a staged carrier and copied the legacy per-edition lockfile. The one-shot install owns the whole chain inside one build layer; `apply-plus.sh` keeps only the DataOps source edits and post-install repairs, and the build-only cleanup stays in the same layer as the build.
- **`@sparkelf/dsh-better-sidebar` tarball grep.** The published manifest already names the real scoped package, so the assertion guarded a condition that no longer exists.

## Kept runtime pieces

The runtime layer and the post-install steps remain unchanged: the `dataops-dsh-embedded.patch.yml` overlay, DataOps plugin required list, fonts, host panel patches, approval policy, cleanup of obsolete managed skills, IM variant setup, sidecars, and the runtime-boot stage gate. The xlsx source rewrite stays because image builds cannot reach `cdn.sheetjs.com`; the profile side resolves the same vendored tarball through the distribution's generated `.pnpmfile.cjs`.

## Related

- [dsh-plus plugin fusion](dsh-plus-plugin-fusion.md) — the profile-owned specifier and native-alignment direction.
