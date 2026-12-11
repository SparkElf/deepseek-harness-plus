# DataOps web profile

English | [中文](README.zh.md)

Assembled from `downstream/release-manifest.json`, the version authority; the current image flow generates its runtime profile through `dsh-plus install --edition`.

- `package.json` declares every dependency the profile mounts (bundles plus compatibility). Workspace members follow the constraints protocol: `workspace:*` for `@deepseek-ai/dsh-*`, `workspace:~` for vendor/native, any `workspace:` protocol for other members; `override=enabled` local packages use their declared `workspaceSpec` (default `workspace:*`); npm-only packages pin the exact manifest version. The personal-line pin table is a superset: pins this profile does not mount are absent by design.
- `profile.json` lists the bundle composition and the local package paths (all 35 manifest `localPackages`).
- Do not hand-edit dependency versions: update the release manifest first.
- The image builder must consume `profile.json` plus `release-manifest.json`; it must not read a running profile's `node_modules`.