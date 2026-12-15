---
kind: upgrade-guide
description: "Plus 冻结安装的 fetch 使用 isolated linker，registry 构建器恢复暂存的 carrier；冻结安装的宿主构建需要 284 及以上的 carrier 加上构建器修复。"
---

# Plus frozen fetch：isolated linker 与 carrier 恢复

[English](guide.md) | 中文

## 变更

随包锁文件携带 `patchedDependencies` 后，两个缺陷阻塞了基于 registry 的冻结发布构建。`dsh-plus apply` 在 profile 的 hoisted `nodeLinker` 下 fetch store；hoisted `pnpm fetch` 一边布置 `node_modules` 一边打补丁，会进入一个还不存在的包目录（ENOENT，exit 254）。另外，registry 构建器手工把 carrier `@sparkelf/dsh-plus` 暂存进 `node_modules`，但随包锁文件排除了 carrier self-pin，冻结安装把暂存的 carrier 移进 `node_modules/.ignored`，`check-deploy-pins` 就找不到它。在线 boot-smoke 发现不了这两个问题：在线安装会把 carrier 解析进锁文件，也从不运行 hoisted fetch。

下一发布（0.2.9-alpha.284）在 `--config.node-linker=isolated` 下 fetch（isolated fetch 只填充按内容寻址的 store；hoisted 冻结安装再从 store 建立链接，并在自己的安装过程中打补丁），`build-personal-release.sh` / `apply-plus.sh` 在 apply 后从 `.ignored` 恢复 carrier，重复执行结果相同。

## 迁移

1. 冻结安装的宿主 release 构建需要 `@sparkelf/dsh-plus@0.2.9-alpha.284` 或更新（该版本的 apply 使用 isolated fetch）加上更新后的 `build-personal-release.sh` / `apply-plus.sh`（恢复暂存 carrier）。从仓库同步部署工具（`install-deploy-tools.sh --mode copy`）。
2. 任何发布的在线安装（`--no-frozen-lockfile`）不受影响。
3. 自定义冻结安装流程必须在 isolated linker 下 fetch，并在安装后恢复暂存 carrier；带 `patchedDependencies` 的 hoisted fetch 会以 ENOENT 失败。
