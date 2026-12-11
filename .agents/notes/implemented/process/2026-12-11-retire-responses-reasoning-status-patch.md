# Agent Note: Retire the responses-reasoning-status source patch after master absorbed the Responses compatibility switch

Status: implemented

English | [中文](2026-12-11-retire-responses-reasoning-status-patch.zh.md)

## Problem

The alpha.258 release advanced `dshPlus.sourceBase` to `plus258-source-base`. The `responses-reasoning-status` dsh-source patch carries the Responses input compatibility switch (`responsesCompatibility.omitReasoningInputStatus`), the settings-page toggle UI, its eight-language copy, and the toggle CSS. Monorepo master had already absorbed every addition: against `plus256-source-base` (the plus-197 source base) the patch reverse-applies cleanly. Between the two source bases, #822 (css-selectors baseline governance) changed `packages/client/ui-settings-models/src/client/ModelsSection.module.css` by four lines, breaking the reverse match; against `plus258-source-base` the patch neither applies forward nor reverse-applies, so `dsh-plus apply` refused the plus-198 mirror build at the classification step. A forward/reverse classification of all 63 patch files against the clean plus-198 checkout showed 1 forward-applying, 61 already-applied, and 2 stale: `anysearch-inject-agents` is an npm-class patch applied to the installed `@anysearch/anysearch-dsh@0.1.8` graph rather than the git tree, leaving `responses-reasoning-status` as the only stale source patch.

## Decision

Retire the patch instead of rebasing it: its `retireWhen` condition (「官方 llm-pi-ai 提供等价的 Responses 输入兼容开关后退役」) is satisfied because master's `llm-pi-ai` carries the `responsesCompatibility` schema and `omitReasoningInputStatus` validation in `config.ts`, the adapter hook in `adapter.ts`, and the settings UI, locale strings, and CSS classes are all present. Remove the `patchSet` entry, delete `patches/responses-reasoning-status.patch`, and drop `packages/client/ui-settings-models` from `PATCHED_WORKSPACES`; `packages/llm/llm-pi-ai` stays because `llm-pi-ai-transport-truncation` still targets it. Ship the retirement as alpha.259: the alpha.258 tarball already published with the stale patch and npm refuses a same-version republish. `sourceBase` and the `plus258-source-base` tag stay at `plus258-source-base`; only the distribution version moves.

## Alternatives considered

**Rebase the patch onto the drifted CSS.** Rejected: the increment is already in master, so the rebased diff is a no-op; an empty patch is not a valid patchSet entry, and keeping a no-op entry misrepresents the patch surface.

**Unpublish alpha.258 and republish the corrected tarball under the same version.** Rejected: unpublishing is destructive to any consumer that already pinned alpha.258, and the registry's version line moves forward (the alpha.231 and alpha.257 clean-line precedents).

**Revert #822's CSS governance so the reverse match holds again.** Rejected: it would regress reviewed selector governance to keep a patch whose content master already carries.

## Consequences

`@deepseek-ai/dsh-client-ui-settings-models` leaves the republish set: registry consumers resolve the official `0.2.3-alpha.4` package until the next dsh base release republishes the base packages (the same disclosed state as the #819 session-log-export retirement). Host mirrors build the package from the source base, which contains the full compatibility switch and toggle UI, so the personal release loses nothing. The declared patch count drops to 62 entries plus the one third-party npm patch; the governance and republish-derivation gates stay green because both sides of the derivation moved together.

## Verification

`git apply --check` and `git apply --reverse --check` over all 63 patch files against the clean plus-198 checkout (`plus258-source-base`): 1 forward-applying, 61 already-applied, `responses-reasoning-status` the sole stale source patch (retired here), `anysearch-inject-agents` npm-class. Master increment checks: `config.ts` `responsesCompatibility` schema and validation, `adapter.ts` `omitReasoningInputStatus` hook, `ModelsSection.module.css` `settingToggle`/`settingCheckbox` classes, and the locale strings all present. `node downstream/tools/downstream.mjs status` passes with plus `0.2.9-alpha.259` and source-base `plus258-source-base @ plus258-source-base` (79 pins, 0 mismatches). `verify-plus-governance`, `package-patched-official.spec.ts`, and `publish-plus.spec.ts` run green; the plus-198 mirror rebuild applies the remaining patch set without the retired entry.