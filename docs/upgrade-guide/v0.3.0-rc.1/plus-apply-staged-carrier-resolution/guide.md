---
kind: upgrade-guide
description: "dsh-plus apply restores the staged carrier and resolves its bundle version inside the apply pass; frozen host builds need the 285 carrier."
---

# Plus apply: staged carrier restore and bundle resolution

English | [中文](guide.zh.md)

## Change

The frozen registry release build failed at the bundle lock after the official build. The shipped lockfile excludes the carrier `@sparkelf/dsh-plus` self-pin, so the frozen install moves the builder's staged `node_modules/@sparkelf/dsh-plus` to `node_modules/.ignored`, and `projectBundleVersions` refuses the carrier bundle (neither a manifest dependency nor an official workspace package). The builder's post-apply carrier restore ran too late: apply throws inside the bundle lock before returning. Releases through 0.2.9-alpha.284 ship the isolated-fetch fix but lack the apply-internal carrier restoration and bundle resolution; online installs are unaffected.

The next release (0.2.9-alpha.285) restores the carrier inside `dsh-plus apply` (after the frozen install, before the bundle lock) and resolves a staged distribution carrier's bundle version from `node_modules/<name>/package.json` when the manifest excludes its self-pin.

## Migration

1. Frozen host release builds need `@sparkelf/dsh-plus@0.2.9-alpha.285` or later (the carrier whose apply restores and resolves the staged carrier). Sync the deploy tools from the repository (`install-deploy-tools.sh --mode copy`).
2. Online installs (`--no-frozen-lockfile`) of any release are unaffected.
3. A custom frozen flow must restore the staged carrier before resolving bundle versions; a post-apply restore is too late because apply resolves the bundle lock internally.
