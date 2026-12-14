---
kind: upgrade-guide
description: "The Plus shipped profile lockfile becomes frozen-installable: one CLI-owned pnpmfile template and one official roster source; releases up to 0.2.9-alpha.280 ship a lockfile frozen consumers must not use."
---

# Plus shipped profile lockfile: one pnpmfile source

English | [中文](guide.zh.md)

## Change

`@sparkelf/dsh-plus` ships a per-edition `profile-lockfile` inside its tarball so consumers install `--frozen-lockfile --offline`. Releases up to 0.2.9-alpha.280 generated that lockfile against a generator-owned `.pnpmfile.cjs` template and the fork repository's workspace roster, while `dsh-plus apply` writes the CLI's template with the official checkout's roster and a write-time-resolved vendored xlsx path. The bytes never match, so pnpm refuses every frozen install against the shipped lockfile with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` naming `pnpmfileChecksum`. The defect is in the published tarball's lockfile and cannot be retracted.

The next release (0.2.9-alpha.281) regenerates the lockfiles with a single pnpmfile source: `writeProfilePnpmfile` writes bytes deterministic in the official roster, the vendored xlsx path resolves inside the hook at pnpm runtime, `dsh-plus manifest --official-roster-from <checkout>` writes the pnpmfile from a checkout's official roster, and the generator passes a bare `git archive` of the pinned `sourceBase` revision. `dsh-plus install --dry-run --dsh-root <checkout>` seeds the skeleton pnpmfile with the live roster so a pre-apply `pnpm fetch` sees matching bytes. `manifest --check` refuses `--official-roster-from`. The `writeProfilePnpmfile(profileDirectory, vendoredXlsxPath, omittedOfficialPackages)` signature loses the middle parameter; it is an internal deploy surface, not a published export.

## Migration

1. Consumers that frozen-install from the shipped lockfile must use `@sparkelf/dsh-plus@0.2.9-alpha.281` or later; do not frozen-install the lockfile of 280 or earlier. Online installs (`--no-frozen-lockfile`) of any release are unaffected.
2. Host release builds through `build-personal-release.sh --dist-source registry` need no manual step: the skeleton install passes `--dsh-root`, and the pre-apply fetch and the apply frozen install see the generation-time pnpmfile bytes.
3. A custom flow that called `writeProfilePnpmfile(dir, xlsxPath, roster)` calls `writeProfilePnpmfile(dir, roster)`; set `DSH_PLUS_VENDORED_XLSX` in the installing environment to override the vendored tarball path.
4. Lockfile generation requires the fork repository to hold the official `sourceBase` revision (`git fetch` the official tag first); a distribution without `dshPlus.sourceBase.revision` is refused.
