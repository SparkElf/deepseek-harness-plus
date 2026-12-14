# Agent Note: dsh-host-webserver 钉到已评审 base，而非漂移的同日上游新代

Status: implemented

[English](2026-12-14-base-consistent-host-webserver-pin.md) | 中文

## Problem

pnpm 供应链策略（`minimumReleaseAge` 默认 24h，`minimumReleaseAgeExclude` 仅豁免治理评审过的精确同日版本）拒绝了 `@deepseek-ai/dsh-host-webserver@0.3.0-rc.2`（2026-12-14T08:33Z 发布，落在 cutoff 内）。每个 PR 的 immutable CI install 都因这条 master lockfile 条目变红，与 PR diff 无关。开放消费区间（`packages/plus/mcp-server`、`downstream/packages/plugins/knowledge-base` 的 `>=0.3.0-alpha.1`，及 `>=0.2.3-alpha.4` peer）把 npm 解析漂移到 rc.2；而已评审官方 base 是 `dsh-v0.3.0-rc.1`（`dshPlus.sourceBase` 在该 release tag、`dshPlus.runtime.version` 0.3.0-rc.1；workspace 源 `packages/host/webserver` 即 0.3.0-rc.1）。

## Decision

`pnpm-workspace.yaml` overrides 把 `@deepseek-ai/dsh-host-webserver` 钉到 `0.3.0-rc.1`（base runtime 版本）。`linkWorkspacePackages: true` 把该精确版本映射到 workspace 源，lockfile 因此承载 `link:packages/host/webserver`，不再有 dsh-host-webserver 的漂移 npm 快照（rc.2 与 rc.2 时代的 0.2.3-alpha.4 npm 条目均消失）。rc.1 发布超 24h，策略无需 exclude 即放行。lockfile 刷新到该解析。`scripts/base-consistent-host-webserver.spec.ts`  持久钉住不变量：workspace override 与 lockfile override 都等于 `dshPlus.runtime.version`，且 lockfile 无 npm 快照键 `@deepseek-ai/dsh-host-webserver@<version>`。

消费 `0.3.0-rc.2`（或更新 base）等待 base 升级批，经治理评审后同步移动 `dshPlus.sourceBase`、`dshPlus.runtime.version` 与本 override。不放宽策略、不把 rc.2 加进 `minimumReleaseAgeExclude`：未评审的同日消费会违背策略本意。

## Alternatives considered

**把 rc.2 加进 `minimumReleaseAgeExclude`。** 否决：exclude 集只命名治理评审过的精确版本；rc.2 是未评审上游代，豁免它会让任何同日 release 绕过 age 窗口。

**放宽 `minimumReleaseAge`。** 否决：为一个未评审 release 削弱所有包的供应链保证。

**保留漂移、重建 lockfile 盼其收敛 rc.1。** 否决：开放区间 admit rc.2， 新解析会再漂移；只有显式 base-consistent override 能把解析保持在已评审代。

## Consequences

每个 PR 的 immutable CI install 在已评审 base 上保持绿，且不削弱供应链策略：显式 override 把解析保持在 base runtime 版本，而非靠 age 窗口豁免。代价是消费更新的上游 webserver 代须等待经治理评审的 base 升级批，同步移动 `dshPlus.sourceBase`、`dshPlus.runtime.version` 与本 override；`scripts/base-consistent-host-webserver.spec.ts` 对未来 override 与 runtime 版本间的任何漂移、或包的任何重现 npm 快照判失败。

## Verification

`scripts/base-consistent-host-webserver.spec.ts`（3 测试）pass；`pnpm install --lockfile-only` 报「Lockfile passes supply-chain policies」；lockfile 零 `dsh-host-webserver@0.3.0-rc.2` 条目，包解析为 `link:packages/host/webserver`。
