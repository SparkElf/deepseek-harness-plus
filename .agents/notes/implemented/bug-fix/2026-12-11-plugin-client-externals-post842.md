# Agent Note: post-#842 plugin client whitelists carry the /client face

Status: implemented

English | [中文](2026-12-11-plugin-client-externals-post842.zh.md)

## Problem

The mechanical import migration of [#842](https://github.com/SparkElf/deepseek-harness-plus/pull/842) (89 package-root references in downstream forks and plugins moved to `/client` subentries) left the hand-written plugin `tsdown` whitelists behind: nine plugin packages list only the `@deepseek-ai/dsh-client-ui-primitives` package root in `CLIENT_EXTERNALS` while their `src/client` value-imports `@deepseek-ai/dsh-client-ui-primitives/client`, and the plugin purity gates match specifiers exactly, so the client-face build fails with `client bundle cannot import non-platform package`. The release batch prepack builds every package, so the gap blocks publishing. `dataops-im` has no purity gate and measured accidentally green in an unbuilt worktree: rolldown reports `UNRESOLVED_IMPORT` and treats the unresolvable `/client` import as external; in a prepack environment whose dependency `lib/` is built, the same import resolves and inlines a private copy of the primitives row, duplicating module identity. The fork mirrors were already synced by [task-bus React 19 single copy and fork /client module-table entries](2026-12-11-taskbus-react19-and-fork-client-face-externals.md); the plugin face remained.

## Decision

Each of the nine whitelists (chart, dataops-account, dataops-im, dataops-managed, group-chat, knowledge-base, ocr, officecli, task-bus) gains `'@deepseek-ai/dsh-client-ui-primitives/client'` beside the root entry, the same judgment as the fork note: `/client` names the same module-table row as the root (the loader strips the suffix), so the whitelist gains the entry instead of rewriting import sites off the repository convention, and the purity gates keep exact-match semantics. Only value-imported subentries are added: the `@deepseek-ai/dsh-client-ui-slots/client` references in these packages are type-only imports and `declare module` augmentations, which the bundler erases, so no slots entry is added. mobile-bridge carries the same gap and is repaired by the in-flight bridge-fix change, not here. The knowledge-base whitelist doc comment gains the same-row fact so its subset-of-`PLATFORM_MODULES` claim stays accurate for the `/client` spelling.

## Alternatives considered

**Rewrite the plugin imports to the package-root spelling.** Rejected for the reason the fork note records: repository code names the hand-written package roots through `/client`; the root spelling is the compatibility face for code outside the repository.

**Teach every plugin gate a suffix-coverage predicate.** Rejected for this round: it changes gate logic in nine packages and needs its own rejection tests; explicit entries keep the hand-written gates exact-match and fail-closed with the smallest diff, and a future value import of another subpath fails the build loudly and gains its own entry.

**Add `slots/client` beside `primitives/client` for symmetry with the bridge fix.** Rejected: type-only references never reach the bundler, so the entry would be a dead whitelist line; the bridge change's extra entry is harmless and is not rolled back.

## Consequences

Every downstream client face builds green except mobile-bridge, which stays red on master until its own fix lands; the release batch prepack no longer hits the purity rejection for the nine packages. The built bundles `require("@deepseek-ai/dsh-client-ui-primitives/client")` and the loader answers with the same primitives row the root spelling uses. dataops-im's external is now declared: no `UNRESOLVED_IMPORT` warning and no environment-dependent inlining. The whitelists stay exact-match, so the next `/client` value import of a row without an entry fails its build at the gate, not at runtime.

## Verification

Worktree `dsh-plus-client-externals-post842`, base origin/master after [#866](https://github.com/SparkElf/deepseek-harness-plus/pull/866). A 20-package client-face matrix ran serially under the `--medium` resource gate, each package building only its browser configs: before the change nine packages red on the exact purity error (chart, dataops-account, dataops-managed, group-chat, knowledge-base, mobile-bridge, ocr, officecli, task-bus) and dataops-im green with `UNRESOLVED_IMPORT` warnings; after the change 19/20 green with `node --check` passing on every emitted bundle (better-sidebar's six bundles included), mobile-bridge red as the unfixed master state covered by the bridge fix. better-sidebar requires its build script's mermaid frame asset generation before tsdown; its first matrix run failed on the missing generated file, not on externals. Focused specs: root lane 7 files / 66 tests passed and package lane 4 files / 28 tests passed across the changed packages; 7 spec files carry pre-existing load failures in the fresh worktree (vendored cordis and installed-pin primitives resolution), proven identical with the change stashed.
