# Agent Note：Plus 随 tarball 的 profile lockfile 物化 npm 补丁

Status: implemented

[English](2026-12-14-plus-shipped-lockfile-npm-patches.md) | 中文

## Problem

`@sparkelf/dsh-plus` tarball 内随带的各 edition `profile-lockfile` 缺 `patchedDependencies` 段。发行版的 npm 补丁住在 `dshPlus.thirdPartyPatches`（re-fork 恢复的 `anysearch-inject-agents` 补丁，作用于 `@anysearch/anysearch-dsh`），不在 `patchSet.entries`。`dsh-plus apply` 经 `readPatchSet` 读 `thirdPartyPatches`、选中适用的 npm 补丁、把 `patchedDependencies` 写进 profile `pnpm-workspace.yaml`；而 lockfile 生成器只投影 manifest＋写 pnpmfile，`pnpm install --lockfile-only` 前从不物化这些 npm 补丁。frozen 消费端对随带 lockfile 安装因此以 `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`（点名 `patchedDependencies`）拒绝。截至 0.2.9-alpha.281 的各发布都带此缺陷；registry frozen 路径从未跑通（宿主构建不带随带 lockfile 走 online、隔离 boot-smoke 也 online 安装，二者都在安装时现生成一致 lockfile，掩盖了缺陷）。

## Decision

**CLI `manifest` 投影以与 apply 完全相同的方式物化发行版 npm 补丁，共用同一选择路径。** `src/apply.ts` 的 `selectNpmPatchVariant` 为 profile 依赖图选中一个 npm 补丁 variant；apply 选择与导出的 `materializeProfileNpmPatches` 都调用它，再经 `materializePatchFiles` 拷贝补丁载荷、`profilePatchConfiguration` 写 `patchedDependencies`。`dsh-plus manifest` 在写完投影与 pnpmfile 后调用 `materializeProfileNpmPatches`，使 lockfile 生成器的 `pnpm install --lockfile-only` 记录与 frozen 消费端安装所需一致的 `patchedDependencies`。

## Alternatives considered

**在生成器里复刻 npm 补丁选择。** 拒绝：第二份选择逻辑会偏离 apply，与已退役的生成器自有 pnpmfile 模板同一失效类。

**frozen 安装前从 profile 剥掉 patchedDependencies。** 拒绝：那会丢掉发行版随带的 npm 补丁、改变安装字节，而不是让生成期与 apply 一致。

**宿主发布弃随带 lockfile 走 online。** 被部署所有者拒绝：丢失 frozen-offline 可复现证并登记漂移债。

## Consequences

- 截至 0.2.9-alpha.281 的各发布随带 lockfile 对 frozen 消费端不可用；0.2.9-alpha.282 以含 `patchedDependencies` 重新生成，`latest` 移至 282。
- `dsh-plus manifest` 现在把 npm 补丁载荷与 `patchedDependencies` 写进投影 profile；无 npm 补丁的投影不变。
- frozen 消费端回归门＝对随带 lockfile 的 frozen 安装（宿主 release 构建的 apply 安装），生成期与 apply 分叉时即拒绝。

## Testing

`packages/bundle/plus/tests/npm-patch-materialization.spec.ts` 把真实发行版的 `anysearch` npm 补丁物化进投影 profile，断言 `patchedDependencies` 条目与拷贝载荷；负对照表明不物化的投影缺 `patchedDependencies`（缺陷本体）；并钉幂等与无 npm 补丁情形。`scripts/release/generate-profile-lockfile.spec.ts` 的 mock CLI 调用 `materializeProfileNpmPatches`，使生成路径行使共享物化。`apply.spec.ts` 与 `install-merge.spec.ts` 守卫重构后的选择。

## Related

[pnpmfile 单一源 Agent Note](2026-12-14-plus-shipped-lockfile-pnpmfile-single-source.zh.md) 拥有随带 lockfile frozen 契约的 pnpmfile checksum 一半；本 note 拥有 `patchedDependencies` 一半。
