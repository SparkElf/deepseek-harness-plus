---
kind: upgrade-guide
description: "dsh-plus apply 在物化 npm 补丁后 fetch profile store；frozen 宿主建需 283 carrier＋宿主/team 脚本修。"
---

# Plus apply：npm 补丁物化后 fetch

[English](guide.md) | 中文

## 变更

frozen/offline profile 安装读 pnpm store，由 `pnpm fetch` 填充。宿主 release 构建器（build-personal-release.sh）与 team 镜像 apply-plus.sh 在 dsh-plus apply 物化 npm 补丁前跑该 fetch。随带 lockfile 记录 patchedDependencies 后，过早 fetch 以 ERR_PNPM_PATCH_FILE_PATH_MISSING 拒绝（补丁载荷尚未在盘）。截至 0.2.9-alpha.282 各发布随带 lockfile 正确但构建链 fetch 先于物化；online 安装不受影响。

下一发布（0.2.9-alpha.283）把 fetch 移入 dsh-plus apply：applySelectedPatches 物化 npm 补丁，frozen/offline 安装时 fetch store，再安装。宿主构建器与 apply-plus.sh 删过早 fetch，仅在调 apply 前复制随带 lockfile。每个 apply 消费者从一处获得正确序。

## 迁移

1. frozen 宿主 release 建需 @sparkelf/dsh-plus@0.2.9-alpha.283 或更新（apply 拥有 fetch 的 carrier）＋更新后的 build-personal-release.sh / apply-plus.sh（不再过早 fetch）。从仓库同步部署工具（install-deploy-tools.sh --mode copy）。
2. 任何发布 online 安装（--no-frozen-lockfile）不受影响。
3. 自定义流程若在调 apply 前 fetch profile store，须删该 fetch；apply 在物化补丁后 fetch。
