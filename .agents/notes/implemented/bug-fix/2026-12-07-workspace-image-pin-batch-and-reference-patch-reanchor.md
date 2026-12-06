# Agent Note: Workspace image pin batch and file-reference symlink patch re-anchor

Status: implemented

English | [中文](2026-12-07-workspace-image-pin-batch-and-reference-patch-reanchor.zh.md)

## Problem

The workspace image pin overlay (`images/workspace/context/profile-defaults/plugin-pins.json`) lagged the published plugin fixes: plugins #77 republished eight packages (per-tab baseURI repair and task-bus 401/403 localization — api-client 0.5.4, credential-manager 0.1.4, dataops-im 0.1.3, group-chat 0.5.13, kb-citation 0.1.7, office-viewer-fonts 0.1.10, ssh-manager 0.7.6, task-bus 0.2.2) and #76 published knowledge-base 0.6.44, while the overlay held the previous versions and kept dataops-im/group-chat in the vendored-tarball form after both became registry-published.

The `dsh-file-reference-local` symlink patch in `host-panel-patches.sh` anchored its classifier insertion on the JSDoc line `/** Default maximum file and directory candidates rendered for one query. */`. Base 0.2.3-alpha.4 renames that comment to `/** Default maximum entries retained in one workspace search index. */`. The patch is optional, so it skipped silently: `scanWorkspace` classifies `Dirent`s with `isDirectory()`/`isFile()` and `resolveDisplayDirectory` refuses `isSymbolicLink()`, so the `@` picker dropped the workspace's symlinked `kb` and `group-shared` directories. The `workspace-dev.sh check` assertion on `classifyEntry` correctly reported the missing patch.

## Decision

The pin overlay carries the eight reviewed versions plus knowledge-base 0.6.44 and office-viewer-fonts 0.1.10. dataops-im and group-chat switch to registry pins, and their `vendorTarballs` rows leave `inputs.lock.json`: the vendored form is reserved for packages the registry does not serve yet.

`host-panel-patches.sh` edit 1 re-anchors to the current base comment; the `classifyEntry` injection and the walk/drill edits are unchanged, and the check assertions stay as they are.

The `workspace-dev.sh check` caliber (DataOps repository) resolves the sidebar directory under either the alias or the scoped spelling, and reads the expected genui version from the installed distribution's `profile.dependencies` pin instead of a sibling source checkout that lags the published version.

## Alternatives considered

- **Keep the vendored tarballs for dataops-im/group-chat.** The pin file's contract reserves that form for packages not yet registry-published; both are published now, and a registry pin keeps the tarball, the projection and the installed tree on one reviewed version.
- **Relax the file-reference check to accept the unpatched base.** The base genuinely drops symlinked directories; relaxing the guard would hide the picker regression instead of fixing it.
- **Retire the symlink patch as native base behavior.** 0.2.3-alpha.4's `scanWorkspace` and `resolveDisplayDirectory` still refuse symlink `Dirent`s, so the patch remains the carrier of the behavior.

## Consequences

The next image carries the #77/#76 fixes, the picker follows symlinked shared directories again, and the check remains a real guard on both patched trees. The genui caliber compares the staged version against the distribution pin the image actually installs, so a lagging source checkout cannot produce a false failure.

## Testing

All seven `REFERENCE_EDITS` anchors match the installed 0.2.3-alpha.4 `dsh-file-reference-local` lib byte-for-byte after the re-anchor (static verification against the installed artifact). The container-side `workspace-dev.sh check` and the picker behavior are verified against the built image at adopt time.