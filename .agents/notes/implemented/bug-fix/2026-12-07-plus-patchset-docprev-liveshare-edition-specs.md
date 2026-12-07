# Agent Note: Register the document-preview and LiveShare fork edits and sync three edition specs

Status: implemented

English | [中文](2026-12-07-plus-patchset-docprev-liveshare-edition-specs.zh.md)

## Problem

The [stale-pair registration note](2026-12-07-plus-patchset-permission-workspace-stale.md) deferred two more covered-but-stale republished packages, and three edition-projection specs were red on `origin/master`. A mirror rebuild from official base + patch set would drop the fork edits, and the red specs masked real projection drift.

- `packages/client/ui-sidebar-documentpreview`: neither `client-ui-sidebar-documentpreview-plus` (diagram files) nor `office-preview-stable-load` (`OfficeBody.tsx`) carried #606's render-RPC deadline fix, leaving eight files (README×2, `src/client/office/index.ts`, `src/defaults.ts`, `src/index.ts`, `src/types.ts`, two tests) differing from master.
- `packages/experimental/liveshare`: `liveshare-share-ui`'s `package.json` segment predated #584's dependency alignment (`dsh-session`, `dsh-agent` moved into `dependencies`).
- `super-assistant-editions` pinned skill-center 137 while the manifest carries 138; `review-env-editions` asserted an npm redirect for `official-bundles`, which is now source-linked (`republish: false`); `edition-bundles-resolve`'s negative case assumed a scoped bundle row is refused, but #561 made `projectEdition` normalize it to the alias install key.

## Decision

**Regenerate each package's last-sorting sibling as the post-sibling diff.** `client-ui-sidebar-documentpreview-plus.patch` becomes diff(base + `office-preview-stable-load` → master) and `liveshare-share-ui.patch` becomes diff(base + `experimental-liveshare-plus` → master), each restricted to its package. The disjoint sibling files drop out, so the catch-all carries the remainder (document-preview: diagram + the eight #606 files; LiveShare: its UI delta with the corrected `package.json`) without double-covering the focused sibling. Republish semantics are unchanged.

**Sync the three specs to current manifest semantics, preserving each negative intent.** skill-center expectation 137→138; `official-bundles` asserts no redirect/redirectId plus `republish: false` with a reason and the unchanged HIDDEN_BUNDLES payload; `edition-bundles-resolve` keeps a refusal case for a scoped row no key or alias resolves (`@sparkelf/dsh-ghost`) and adds a positive case documenting that an aliased scoped row now normalizes (#561, the former #553 defect).

## Alternatives considered

**Full base→master diff for each catch-all.** Rejected: it re-covers the focused sibling's file (`OfficeBody.tsx`; LiveShare tests), double-covering it. The post-sibling diff composes without overlap.

**Delete the obsolete `edition-bundles-resolve` negative case.** Rejected: the safety net still refuses an unresolvable row; only the aliased-scoped-row premise changed, so the negative intent is preserved with a row that has no alias.

## Consequences

The mirror rebuild reproduces master for `ui-sidebar-documentpreview` and `liveshare`. The full `--3way` audit applies all 64 source entries with zero failures; the only remaining mismatch is `packages/skill/skill`, where `skill-plus.patch` still adds the eight compiled artifacts #614 deleted from master — a separate, newly-introduced staleness that would re-break cordis entry resolution on rebuild, listed for a follow-up. All 137 plus-bundle tests pass.

## Testing

- `verify-plus-governance` passes; `packages/bundle/plus/tests` — 137 passed, 5 skipped.
- Byte-for-byte: after the real `--cached --3way` sequence, `ui-sidebar-documentpreview` and `liveshare` match `origin/master`; both regenerated patches pass naive `git apply --check` on a fresh base checkout.
