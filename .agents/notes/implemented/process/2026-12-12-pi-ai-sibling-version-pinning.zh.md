# Agent Note: 基线升级时把 pi-ai 兄弟包钉到补丁代际

Status: implemented

[English](2026-12-12-pi-ai-sibling-version-pinning.md) | 中文

## 问题

把 Plus 基线升级到官方 `dsh-v0.3.0-alpha.1` 时用 `pnpm install --no-frozen-lockfile` 再生了 `pnpm-lock.yaml`。override 把 `@earendil-works/pi-ai` 钉在 `1.9.0`（version-keyed `patchedDependencies` 补丁所针对的代际），但 pi-ai 的兄弟包（`pi-agent-core`、`pi-codemode`、`pi-coding-agent`、`pi-mcp`、`pi-schema`、`pi-telemetry`、`pi-tui`）走浮范围，解析到了 2026-12-11T22:17Z 发布的 `1.10.0`。供应链 `minimumReleaseAge` 策略（24 小时）在 CI 的 immutable install 拒了这六个条目，使 Dependency layout、Pack npm tarballs、contract gates、declarations-after 一起红。

## 决定

在 `pnpm-workspace.yaml` 的 `overrides` 里把七个 pi-ai 兄弟包全部钉到 `1.9.0`，与既有 `pi-ai` pin 并列，并经正规 `pnpm install` 再生 lockfile。这是确定性版本对齐，不是供应链策略变更：`minimumReleaseAge` 全局值不变，`minimumReleaseAgeExclude` 不新增条目。

## 理由

新基线从未要求 `1.10.0`。官方 `llm-pi-ai` 依赖 `pi-ai: ^1.9.0`；上游 committed lockfile 把兄弟包解析为 `1.9.0`；Plus 补丁 keyed 到 `1.9.0`；现有 `minimumReleaseAgeExclude` 已精确列这些 `1.9.0` 发布。`1.10.0` 解析是浮范围再生漂离既定代际的产物。钉住兄弟包消除漂移根因，对齐上游、补丁与豁免代际，而非豁免一个比上游所选更新的发布。

## 备选与否决

**经 `minimumReleaseAgeExclude` 豁免 1.10.0 兄弟包。** 否决：那是豁免一个比上游所选代际更新的发布，为漂移产物削弱供应链策略，且浮范围下次解析仍会再漂。

**兄弟包保持浮范围。** 否决：漂移根因仍在，每次再生 lockfile 都会解析漂离补丁代际，再次红掉 immutable install。

## 后果

教训：基线升级再生 lockfile 须对齐上游 committed lockfile 代际；浮范围会漂离它。提交再生 lock 前，须把 version-keyed 补丁家族的解析版本与上游 lock 核对。

新的 lockfile 再生不会再把 pi 家族漂离补丁代际。当基线推进到其 pi-ai 补丁针对更新发布的代际时，须同步更新 `pi-ai` pin、兄弟包 pin、version-keyed 补丁与 `minimumReleaseAgeExclude` 集合。本地 frozen install 通过供应链策略。
