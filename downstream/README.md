# Downstream monorepo scaffold

English | [中文](README.zh.md)

This directory is the migration target for the DSH Plus downstream workspace.

```text
upstream.lock.json    monorepo source-base tag/revision (= dshPlus.sourceBase)
release-manifest.json exact Plus/profile image inputs
packages/plugins/     first-party SparkElf plugins (to be migrated)
packages/forks/       maintained third-party forks (to be migrated)
patches/core/         official-source-only patches
patches/packages/     single-package patches (pnpm patchedDependencies)
profiles/dataops-web/ DataOps web profile composition (generated from release-manifest.json)
tools/downstream.mjs  sync/build-packages/apply/verify/image/publish entry point
```

Run `node downstream/tools/downstream.mjs profile` to deploy the profile and `node downstream/tools/downstream.mjs doctor` to check clean-fork prerequisites.

Current status: migration (26 migrated, 1 excluded, 0 blocked). The lock, release manifest, governance verify, package build, `apply` delegation, generated profile, and local smoke image are real; package migration is 26/27 plus 1 excluded legacy package; release-manifest.localPackages identifies the workspace overrides the image builder must prefer; `verify --strict-local` rejects only active local/profile pin mismatches; packages marked `override=disabled` keep the registry pin; the publish --dry-run validates migrated artifacts; remote publish remains fail-closed. See `PLUS-MONOREPO-GOVERNANCE.md` and `BUILD.md`.

## Host release build vs. DataOps workspace profile

`downstream/tools/downstream.mjs profile` builds the `dataops-web` profile artifact for workspace images. For host `3080` release mirrors (`personal` / `team` edition), use the host build sequence (`/root/.dsh/build-personal-release.sh` + `/root/.dsh/dsh-plus-build`), which automates:

1. `dsh-plus manifest` / `dsh-plus install` in the release home (with mainland registry & `.pnpmfile.cjs` `xlsx` handling),
2. `dsh-plus apply --dsh-root <release>` (writes `patchedDependencies` & applies source patches),
3. `dsh-plus-build <release>` (`pnpm install` twice + the release link integrity gate + `pnpm run build --profile official` + scope link repair).

When running manually step-by-step:

1. `pnpm install` in the profile (materialise the dependency tree),
2. `dsh-plus apply --dsh-root <release>` (writes `patchedDependencies`),
3. `pnpm install` in the profile again — without it the declared patch is never applied,
4. `node scripts/deploy/supervisor/repair-release-links.mjs --release <release>` — a profile install
   prunes the nested `node_modules` of `packages/`, `vendor/` and `apps/`, including the nested
   installed copies of shipped packages, which makes the boot interlock refuse with `Cannot find
   package @deepseek-ai/cordis-plugin-loader`. `dsh-plus-build` and `preflight-start.mjs` run this
   gate automatically; the manual command is the fallback. It replaces the retired
   `scripts/release/repair-release-links.py`, which skipped the nested copies under `node_modules`.

Measured on plus 0.2.9-alpha.120: skipping step 3 left `@anysearch/anysearch-dsh` without
its `agents` inject and `web_search` failed; skipping step 4 left the release unbootable.

The profile user layer is copied from a source profile and is applied AFTER the bundle
patches, so a stale `searchProvider` row there overrides the distribution. Keep that
source layer current when a provider changes.
