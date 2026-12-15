---
kind: upgrade-guide
description: "dsh-plus apply 在 apply 执行过程中恢复暂存的 carrier 并解析它的 bundle 版本；冻结安装的宿主构建需要 285 及以上的 carrier。"
---

# Plus apply：暂存 carrier 恢复与 bundle 解析

[English](guide.md) | 中文

## 变更

基于 registry 的冻结发布构建在 official build 之后、bundle lock 阶段失败。随包锁文件排除了 carrier `@sparkelf/dsh-plus` 的 self-pin，冻结安装把构建器暂存的 `node_modules/@sparkelf/dsh-plus` 移进 `node_modules/.ignored`，`projectBundleVersions` 拒绝 carrier bundle（它既不是 manifest 依赖，也不是 official workspace 包）。构建器在 apply 之后恢复 carrier 太晚：apply 在 bundle lock 内抛错，没有返回。截至 0.2.9-alpha.284 各发布已带 isolated fetch 修复，但缺少 apply 内的 carrier 恢复和 bundle 解析；在线安装不受影响。

下一发布（0.2.9-alpha.285）在 `dsh-plus apply` 内恢复 carrier（冻结安装后、bundle lock 前），并对 manifest 排除 self-pin 的暂存 distribution carrier，从 `node_modules/<name>/package.json` 解析它的 bundle 版本。

## 迁移

1. 冻结安装的宿主 release 构建需要 `@sparkelf/dsh-plus@0.2.9-alpha.285` 或更新（该版本的 apply 负责恢复并解析暂存的 carrier）。从仓库同步部署工具（`install-deploy-tools.sh --mode copy`）。
2. 任何发布的在线安装（`--no-frozen-lockfile`）不受影响。
3. 自定义冻结安装流程必须在解析 bundle 版本前恢复暂存 carrier；在 apply 之后恢复太晚，因为 apply 内部会解析 bundle lock。
