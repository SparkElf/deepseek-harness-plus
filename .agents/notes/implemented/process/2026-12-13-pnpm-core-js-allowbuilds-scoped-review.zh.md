# Agent Note: 显式 reviewed 拒绝 core-js build，而非关掉 pnpm strictDepBuilds 守卫

Status: implemented

[English](2026-12-13-pnpm-core-js-allowbuilds-scoped-review.md) | 中文

## Problem

rc.1 工作区镜像 source install（`dsh-plus apply` 在官方树跑 `pnpm install --no-frozen-lockfile`）报 `ERR_PNPM_IGNORED_BUILDS: core-js@3.51.0`。pnpm 11 `strictDepBuilds` 默认 true：任何带 install/build script 的依赖若未在官方 `pnpm-workspace.yaml` `allowBuilds` map 显式 reviewed，即硬 install 错误。core-js 带 funding-banner postinstall（no-op 广告非 build），官方发布未列。两修无效：export `npm_config_strict_dep_builds=false` 与写 source `.npmrc` `strict-dep-builds=false`。pnpm 11 仅从 `pnpm-workspace.yaml` 或 CLI `--config` 读 `strictDepBuilds`，不从 env 或 `.npmrc` 读。

## Decision

residual source patch 在官方 `allowBuilds` map 加 `core-js: false`，显式 reviewed core-js 为拒绝 build（其 postinstall 是无害 no-op）。deny-by-default `strictDepBuilds` 守卫对其余每个未列 install script 保留。patch 注册为 source-carried patchSet entry（`republish: false`）target `pnpm-workspace.yaml`，distribution republish 使 registry 消费者获得。source install 全局 `--config.strictDepBuilds=false` 被拒：它对每个未列依赖关掉 supply-chain 守卫，静默跑任何 postinstall。

## Alternatives considered

经 install CLI 全局关 `strictDepBuilds` 被拒，因它对所有依赖移除 reviewed-build 守卫而非仅 core-js。经 env 或 `.npmrc` 设该 flag 已试且实证 pnpm 11 无效。把 core-js 加 `onlyBuiltDependencies`（允许其 postinstall 跑）被拒，因 funding banner 是 build 不需要的 no-op；显式拒绝是更窄 review。

## Consequences

scoped `allowBuilds` review 保 supply-chain 守卫同时让 source install 成功。实证结论：pnpm 11 `strictDepBuilds` 仅从 `pnpm-workspace.yaml` 或 CLI honored，故 context 脚本不能经 env 或 `.npmrc` 放松它；reviewed allowlist 须随 source patchSet。负对照断言 patch 仅加 core-js 且绝不关守卫，故未来未列 install script 仍红。