# Agent Note：master 收编 Responses 兼容开关后退役 responses-reasoning-status 源补丁

Status: implemented

[English](2026-12-11-retire-responses-reasoning-status-patch.md) | 中文

## Problem

alpha.258 把 `dshPlus.sourceBase` 推进到 `plus258-source-base`。`responses-reasoning-status` dsh-source 补丁携带 Responses 输入兼容开关（`responsesCompatibility.omitReasoningInputStatus`）、设置页 toggle UI、8 语言文案与 toggle CSS。monorepo master 早已收编全部增量：对 `plus256-source-base`（plus-197 源基线）该补丁反向 apply 干净。两个 sourceBase 之间，#822（css-selectors 基线治理）改了 `packages/client/ui-settings-models/src/client/ModelsSection.module.css` 4 行，破坏反向匹配；对 `plus258-source-base` 补丁正向与反向均不 apply，`dsh-plus apply` 在分类步拒绝 plus-198 mirror 构建。对干净 plus-198 checkout 全量 63 个补丁做正向/反向分类：1 个正向可 apply、61 个 already-applied、2 个 stale——`anysearch-inject-agents` 为 npm 类补丁（对已安装的 `@anysearch/anysearch-dsh@0.1.8` 包图打，非 git 树），唯一 stale 源补丁即 `responses-reasoning-status`。

## Decision

退役不 rebase：其 `retireWhen` 条件（「官方 llm-pi-ai 提供等价的 Responses 输入兼容开关后退役」）满足——master 的 `llm-pi-ai` 在 `config.ts` 有 `responsesCompatibility` schema 与 `omitReasoningInputStatus` 校验、`adapter.ts` 有 hook，设置 UI、locale 文案、CSS 类逐项核对全在。删 `patchSet` entry、删 `patches/responses-reasoning-status.patch`、`PATCHED_WORKSPACES` 移除 `packages/client/ui-settings-models`；`packages/llm/llm-pi-ai` 保留（`llm-pi-ai-transport-truncation` 仍 targeting 它）。退役随 alpha.259 发布：alpha.258 tarball 已发含 stale 补丁，npm 禁同版重发。`sourceBase` 与 `plus258-source-base` tag 停在 `plus258-source-base` 不动；只前进分布版本。

## Alternatives considered

**对漂移后的 CSS rebase 补丁。** 拒绝：增量已在 master，rebase 后的 diff 是空操作；空补丁不是合法 patchSet entry，保留 no-op entry 会虚报补丁面。

**unpublish alpha.258 再同版重发修正 tarball。** 拒绝：unpublish 对已 pin alpha.258 的消费方是破坏性的，registry 版本线只前进（alpha.231 与 alpha.257 干净线先例）。

**回退 #822 的 CSS 治理让反向匹配重新成立。** 拒绝：为保留一个内容已被 master 收编的补丁而回退已评审的选择器治理，得不偿失。

## Consequences

`@deepseek-ai/dsh-client-ui-settings-models` 退出 republish 集：registry 消费方解析官方 `0.2.3-alpha.4` 包，直到下次 dsh base 发行重发 base 包（与 #819 session-log-export 退役相同的已披露状态）。宿主 mirror 从 sourceBase 源构建该包，源含完整兼容开关与 toggle UI，个人版发行无损。声明补丁数降为 62 条目加 1 个第三方 npm 补丁；治理与 republish 派生门保持绿，因为派生两侧同步移动。

## Verification

对干净 plus-198 checkout（`plus258-source-base`）全量 63 个补丁跑 `git apply --check` 与 `git apply --reverse --check`：1 正向可 apply、61 already-applied、`responses-reasoning-status` 为唯一 stale 源补丁（本注退役）、`anysearch-inject-agents` npm 类。master 增量核对：`config.ts` `responsesCompatibility` schema 与校验、`adapter.ts` `omitReasoningInputStatus` hook、`ModelsSection.module.css` `settingToggle`/`settingCheckbox` 类、locale 文案全在。`node downstream/tools/downstream.mjs status` 通过：plus `0.2.9-alpha.259`、source-base `plus258-source-base @ plus258-source-base`（79 pins、0 mismatches）。`verify-plus-governance`、`package-patched-official.spec.ts`、`publish-plus.spec.ts` 绿；plus-198 mirror 重建对剩余补丁集 apply 不含退役条目。