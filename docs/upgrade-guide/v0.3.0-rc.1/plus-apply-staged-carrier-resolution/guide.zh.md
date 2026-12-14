---
kind: upgrade-guide
description: "dsh-plus apply 在 apply pass 内恢复暂存 carrier 并解析其 bundle 版本；frozen 宿主建需 285 carrier。"
---

# Plus apply：暂存 carrier 恢复与 bundle 解析

[English](guide.md) | 中文

## 变更

frozen registry release 建在 official build 后于 bundle lock 失败。随带 lockfile 排除 carrier @sparkelf/dsh-plus self-pin，frozen install 把构建器暂存的 node_modules/@sparkelf/dsh-plus 移到 node_modules/.ignored，projectBundleVersions 拒 carrier bundle（既非 manifest 依赖又非 official workspace 包）。构建器 apply 后 carrier 恢复太晚：apply 在 bundle lock 内抛、未返回。截至 0.2.9-alpha.284 各发布带 isolated-fetch 修但缺 apply 内 carrier 恢复与 bundle 解析；online 安装不受影响。

下一发布（0.2.9-alpha.285）在 dsh-plus apply 内恢复 carrier（frozen install 后、bundle lock 前），并对 manifest 排除 self-pin 的暂存 distribution carrier 从 node_modules/<name>/package.json 解析其 bundle 版本。

## 迁移

1. frozen 宿主 release 建需 @sparkelf/dsh-plus@0.2.9-alpha.285 或更新（apply 恢复并解析暂存 carrier 的 carrier）。从仓库同步部署工具（install-deploy-tools.sh --mode copy）。
2. 任何发布 online 安装（--no-frozen-lockfile）不受影响。
3. 自定义 frozen 流程须在解析 bundle 版本前恢复暂存 carrier；apply 后恢复太晚，因 apply 内部解析 bundle lock。
