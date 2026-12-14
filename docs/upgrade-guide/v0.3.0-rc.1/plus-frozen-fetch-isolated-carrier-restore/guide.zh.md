---
kind: upgrade-guide
description: "Plus frozen fetch 用 isolated linker，registry 构建器恢复暂存 carrier；frozen 宿主建需 284 carrier＋构建器修。"
---

# Plus frozen fetch：isolated linker 与 carrier 恢复

[English](guide.md) | 中文

## 变更

随带 lockfile 携带 patchedDependencies 后，两个缺陷阻塞 frozen registry release 建。dsh-plus apply 在 profile hoisted nodeLinker 下 fetch store；hoisted pnpm fetch 边布局 node_modules 边打补丁，chdir 进尚未存在的包目录（ENOENT，exit 254）。且 registry 构建器手工暂存 carrier @sparkelf/dsh-plus，但随带 lockfile 排除 carrier self-pin，frozen install 把暂存 carrier 移到 node_modules/.ignored，check-deploy-pins 解析不到。截至 0.2.9-alpha.283 各发布随带 lockfile 正确但 carrier fetch 仍 hoisted、registry 建丢失暂存 carrier；online 安装不受影响。

下一发布（0.2.9-alpha.284）以 --config.node-linker=isolated fetch（isolated fetch 填 content-addressable store；hoisted frozen install 从 store 链接、在自己_pass 打补丁），build-personal-release.sh / apply-plus.sh apply 后从 .ignored 幂等恢复 carrier。

## 迁移

1. frozen 宿主 release 建需 @sparkelf/dsh-plus@0.2.9-alpha.284 或更新（apply isolated fetch 的 carrier）＋更新后的 build-personal-release.sh / apply-plus.sh（恢复暂存 carrier）。从仓库同步部署工具（install-deploy-tools.sh --mode copy）。
2. 任何发布 online 安装（--no-frozen-lockfile）不受影响。
3. 自定义 frozen 流程须以 isolated linker fetch 并在 install 后恢复暂存 carrier；hoisted fetch 带 patchedDependencies 以 ENOENT 失败。
