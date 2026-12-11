# Agent Note: Retire the session-export-chinese source patch after the export picker unified its copy

Status: implemented

English | [中文](2026-12-11-retire-session-export-chinese-patch.zh.md)

## Problem

The alpha.256 release advanced `dshPlus.sourceBase` to `plus256-source-base`, whose history includes #811 — the session-log export mode picker. #811 rewrote `packages/session-query/session-log-export/src/client/locales.ts`, adding the picker keys and adopting the unified 「会话」 wording. The `session-export-chinese` dsh-source patch carried exactly that copy: one `header.action` key per locale across eight languages and the zh 「Session」→「会话」 wording unification. Against the new source base the patch neither applies forward nor reverse-applies, so `dsh-plus apply` refused the plus-197 mirror build at the classification step. A forward/reverse classification of all 65 patch files against `plus256-source-base` showed this was the only stale source patch: 63 classify as already-applied (their content is absorbed into monorepo master) and `anysearch-inject-agents` is an npm-class patch applied to the installed `@anysearch/anysearch-dsh@0.1.8` graph, not the git tree.

## Decision

Retire the patch instead of rebasing it: its `retireWhen` condition (「官方简体中文导出文案统一后退役」) is satisfied because every addition it carries is already in the master source. Remove the `patchSet` entry, delete `patches/session-export-chinese.patch`, and drop `packages/session-query/session-log-export` from `PATCHED_WORKSPACES` so the republish set stays equal to the set derived from `dshPlus.patchSet`. Ship the retirement as alpha.257: the alpha.256 tarball already published with the stale patch and npm refuses a same-version republish. `sourceBase` and the `plus256-source-base` tag stay at `plus256-source-base`; only the distribution version moves.

## Alternatives considered

**Rebase the patch onto the new locales.ts.** Rejected: the rebased diff is empty because #811 already carries every addition; an empty patch is not a valid patchSet entry, and keeping a no-op entry misrepresents the patch surface.

**Unpublish alpha.256 and republish the corrected tarball under the same version.** Rejected: unpublishing is destructive to any consumer that already pinned alpha.256, and the registry's version line moves forward (the alpha.231 clean-line precedent).

**Restore the pre-#811 wording so the old patch applies again.** Rejected: it would regress the picker's unified locale copy that #811 shipped and reviewed.

## Consequences

`@deepseek-ai/dsh-session-log-export` leaves the republish set: registry consumers resolve the official `0.2.3-alpha.4` package until the next dsh base release republishes the base packages (the same disclosed state as every other base-layer change, including the #792 trim ladder). Host mirrors build the package from the source base, which contains the #811 picker and the unified copy, so the personal release loses nothing. The patch file count drops to 63 declared entries plus the one third-party npm patch; the governance and republish-derivation gates stay green because both sides of the derivation moved together.

## Verification

`git apply --check` and `git apply --reverse --check` over all 65 patch files against a clean `plus256-source-base` checkout: 63 already-applied, `session-export-chinese` the sole stale source patch (retired here), `anysearch-inject-agents` npm-class. `node downstream/tools/downstream.mjs status` passes with plus `0.2.9-alpha.257` and source-base `plus256-source-base @ plus256-source-base`. `verify-plus-governance`, `package-patched-official.spec.ts` (PATCHED_WORKSPACES ↔ patchSet derivation), and `publish-plus.spec.ts` run green; the plus-197 mirror rebuild applies the remaining patch set without the retired entry.
