---
kind: upgrade-guide
description: "dsh-plus apply restores the staged carrier and resolves its bundle version while apply runs; frozen host builds need the 285-or-later carrier."
---

# Plus apply: staged carrier restore and bundle resolution

English | [中文](guide.zh.md)

## Change

The registry-based frozen release build failed during the bundle lock after the official build. The shipped lockfile excludes the carrier `@sparkelf/dsh-plus` self-pin, so the frozen install moves the builder's staged `node_modules/@sparkelf/dsh-plus` to `node_modules/.ignored`, and `projectBundleVersions` refuses the carrier bundle (it is neither a manifest dependency nor an official workspace package). The builder's restore after apply runs too late: apply throws inside the bundle lock before returning. Releases through 0.2.9-alpha.284 ship the isolated-fetch fix but lack carrier restoration during apply and bundle resolution; online installs are unaffected.

The next release (0.2.9-alpha.285) restores the carrier inside `dsh-plus apply` (after the frozen install, before the bundle lock) and resolves the bundle version of a staged distribution carrier from `node_modules/<name>/package.json` when the manifest excludes its self-pin.

## Migration

1. Frozen host release builds need `@sparkelf/dsh-plus@0.2.9-alpha.285` or later (the release whose apply restores and resolves the staged carrier). Sync the deploy tools from the repository (`install-deploy-tools.sh --mode copy`).
2. Online installs (`--no-frozen-lockfile`) of any release are unaffected.
3. A custom frozen install flow must restore the staged carrier before resolving bundle versions; restoring after apply is too late because apply resolves the bundle lock internally.
