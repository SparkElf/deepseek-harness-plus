---
kind: upgrade-guide
description: "Plus 随 tarball 的 profile lockfile 为 npm thirdPartyPatches 记录 patchedDependencies；截至 0.2.9-alpha.281 的各发布随带 lockfile 不可被 frozen 消费端使用。"
---

# Plus 随 tarball 的 profile lockfile：npm 补丁物化

[English](guide.md) | 中文

## 变更

`@sparkelf/dsh-plus` 随带各 edition `profile-lockfile` 供 `--frozen-lockfile --offline` 安装。发行版经 `dshPlus.thirdPartyPatches` 给 `@anysearch/anysearch-dsh` 打补丁，`dsh-plus apply` 把它物化为 profile `pnpm-workspace.yaml` 的 `patchedDependencies`。截至 0.2.9-alpha.281 的各发布生成随带 lockfile 时不物化这些 npm 补丁，lockfile 因此无 `patchedDependencies`，frozen 消费端安装一律以 `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`（点名 `patchedDependencies`）拒绝。缺陷在已发布 tarball 的 lockfile 内，无法撤回。

下一发布（0.2.9-alpha.282）以物化 npm 补丁重新生成 lockfile：`dsh-plus manifest` 调用 `materializeProfileNpmPatches`，它与 apply 共享 npm 补丁选择（`selectNpmPatchVariant`），写出一致的 `patchedDependencies` 与补丁载荷。对随带 lockfile 的 frozen 安装现在成功；宿主 release 构建的 apply 安装即回归门。

## 迁移

1. 从随带 lockfile 做 frozen 安装的消费者必须使用 `@sparkelf/dsh-plus@0.2.9-alpha.282` 或更新；不要对 281 及更早的 lockfile 做 frozen 安装。任何发布的 online 安装（`--no-frozen-lockfile`）不受影响。
2. 经 `build-personal-release.sh --dist-source registry` 的宿主发布构建无需手工步骤：随带 lockfile 现在与 apply 期 profile 配置一致，apply 前的 fetch 与 apply 的 frozen 安装均成功。
3. 用 `dsh-plus manifest` 投影 profile 的自定义流程现在同时收到 npm 补丁载荷与 `patchedDependencies`；无 npm 补丁的投影不变。
