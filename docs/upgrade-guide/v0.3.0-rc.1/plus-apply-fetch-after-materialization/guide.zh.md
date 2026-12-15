---
kind: upgrade-guide
description: "dsh-plus apply 在写出 npm 补丁文件后 fetch profile store；冻结安装的宿主构建需要 283 及以上的 carrier 加上宿主/team 脚本修复。"
---

# Plus apply：npm 补丁写盘后 fetch

[English](guide.md) | 中文

## 变更

冻结/离线 profile 安装读取 pnpm store，store 由 `pnpm fetch` 填充。宿主 release 构建器（`build-personal-release.sh`）和 team 镜像 `apply-plus.sh` 在 `dsh-plus apply` 写出 npm 补丁之前就运行了这次 fetch。随包锁文件记录 `patchedDependencies` 后，过早 fetch 会以 `ERR_PNPM_PATCH_FILE_PATH_MISSING` 拒绝（补丁内容还不在磁盘上）。截至 0.2.9-alpha.282 各发布随包锁文件正确，但构建流程的 fetch 早于补丁写盘；在线安装不受影响。

下一发布（0.2.9-alpha.283）把 fetch 移入 `dsh-plus apply`：`applySelectedPatches` 先写出 npm 补丁，冻结/离线安装时再 fetch store，然后安装。宿主构建器和 `apply-plus.sh` 删掉过早的 fetch，只在调用 apply 前复制随包锁文件。每个使用 apply 的地方都从这一处得到正确的执行顺序。

## 迁移

1. 冻结安装的宿主 release 构建需要 `@sparkelf/dsh-plus@0.2.9-alpha.283` 或更新（该版本的 apply 负责 fetch）加上更新后的 `build-personal-release.sh` / `apply-plus.sh`（不再过早 fetch）。从仓库同步部署工具（`install-deploy-tools.sh --mode copy`）。
2. 任何发布的在线安装（`--no-frozen-lockfile`）不受影响。
3. 自定义流程如果会在调用 apply 前 fetch profile store，须删掉这次 fetch；apply 在写出补丁后再 fetch。
