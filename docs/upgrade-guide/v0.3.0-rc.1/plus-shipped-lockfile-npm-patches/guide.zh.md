---
kind: upgrade-guide
description: "Plus 随 tarball 的 profile 锁文件为 npm thirdPartyPatches 记录 patchedDependencies；截至 0.2.9-alpha.281 的各发布随包锁文件不能被冻结安装方使用。"
---

# Plus 随 tarball 的 profile 锁文件：npm 补丁写入磁盘

[English](guide.md) | 中文

## 变更

`@sparkelf/dsh-plus` 随带各 edition 的 `profile-lockfile`，供 `--frozen-lockfile --offline` 安装。发行版通过 `dshPlus.thirdPartyPatches` 给 `@anysearch/anysearch-dsh` 打补丁，`dsh-plus apply` 会把补丁文件写到磁盘，并写入 profile `pnpm-workspace.yaml` 的 `patchedDependencies`。截至 0.2.9-alpha.281 的各发布生成随包锁文件时没有写出这些 npm 补丁文件，锁文件因此没有 `patchedDependencies`，冻结安装一律以 `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`（点名 `patchedDependencies`）拒绝。缺陷位于已发布 tarball 的锁文件中，无法撤回。

下一发布（0.2.9-alpha.282）在生成锁文件时写出 npm 补丁文件：`dsh-plus manifest` 调用 `materializeProfileNpmPatches`，它与 apply 共用同一套 npm 补丁选择逻辑（`selectNpmPatchVariant`），写出一致的 `patchedDependencies` 和补丁内容。现在对随包锁文件的冻结安装可以成功；宿主 release 构建时的 apply 安装就是回归检查。

## 迁移

1. 从随包锁文件做冻结安装的使用方必须使用 `@sparkelf/dsh-plus@0.2.9-alpha.282` 或更新；不要对 281 及更早的锁文件做冻结安装。任何发布的在线安装（`--no-frozen-lockfile`）不受影响。
2. 经 `build-personal-release.sh --dist-source registry` 的宿主发布构建无需手工步骤：随包锁文件现在与 apply 时的 profile 配置一致，apply 前的 fetch 与 apply 的冻结安装都能成功。
3. 用 `dsh-plus manifest` 生成 profile 的自定义流程现在会同时收到 npm 补丁内容和 `patchedDependencies`；没有 npm 补丁的生成结果不变。
