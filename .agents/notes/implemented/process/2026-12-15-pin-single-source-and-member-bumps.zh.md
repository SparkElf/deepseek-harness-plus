# Agent Note：镜像插件版本单一来源与只升真改动的包

Status: implemented

[English](2026-12-15-pin-single-source-and-member-bumps.md) | 中文

## Problem

同一批插件版本被手抄在两处：镜像的 `images/workspace/context/profile-defaults/plugin-pins.json`（dataops 仓还有一份镜像副本）和发行版的 `packages/bundle/plus/package.json` 里的 `dshPlus.profile.dependencies`。抬一个插件版本要改两个仓，还要刷新 `inputs.lock.json` 的摘要行。`pin-plus-plugins.mjs` 用这张表重写 tarball 元数据，装完再拿它对一遍，可表里每一行本来就等于发行版自己的依赖版本。

另外，`bump-plus.mjs` 每次发版都把发行版和 9 个 `packages/plus/*` 成员一起升到同一个版本，哪怕只改了一个成员。没有治理检查要求这些成员同版本；只有官方 `@deepseek-ai` 包钉在运行时版本上。

## Decision

`packages/bundle/plus/package.json` 的 `dshPlus.profile.dependencies` 是插件版本唯一来源。两仓的 `plugin-pins.json` 和 `pin-plus-plugins.mjs` 都删掉；Dockerfile 不再复制或重写 tarball 元数据，装完的 pin 校验和 stage-gate 的 pin 检查调用也删掉。`build-workspace-final.sh` 直接从打好的 tarball 的 `dshPlus.profile.dependencies` 读出 `version_pins` 传给 `verify-workspace-image.mjs`，后者改为从 `--version-pins` 生成预期版本表（不再读 pin 文件）。`build-dataops-workspace.sh` 不再往 Plus 构建上下文拷 pin 文件，`box-build-arm-repro.sh` 删掉 pin 表预检，`inputs.lock.json` 里两项已删文件的摘要行删掉。

`bump-plus.mjs` 只升发行版和自上次发布提交以来 `packages/plus/<成员>` 下有改动的成员（也可用 `--since` 指定基准或 `--members` 明确列出）。没改的成员保持原版本；只有改动成员的发行版依赖范围和 profile pin 跟着升到新版本。

## Alternatives considered

**由一份自动生成另一份签入文件。**否决：仍然多一个文件和摘要行要刷新；构建时直接读 tarball 自带元数据就把重复去掉了。

**为 DataOps 单独抬插件版本保留覆盖表。**否决：插件修复走正常 Plus 发布（`bump-plus` + `publish-plus`）即可，镜像和已评审包版本一致，不需要第二张表。

**继续把所有成员升到同一个版本。**否决：这会让没改的包也跟着发新版本并推动全部 profile pin；没有任何检查要求它们共用版本线。

## Consequences

插件版本只在 Plus bundle 清单改一次；两仓镜像构建都从 tarball 元数据读取，`inputs.lock.json` 不再记录 pin 文件。一次发布只发发行版和真正改过的成员，没改成员的 pin 继续有效。`bump-plus.mjs` 找不到上次发布提交时会直接报错而不是悄悄升全部成员，可用 `--since` 或 `--members` 给出基准。

## Testing

`scripts/release/bump-plus.spec.ts` 证明没改成员不动、改动成员及其 pin/范围跟着升、预演不写文件、未知成员名拒绝；`scripts/verify-workspace-image-dynamic-pins.spec.mjs` 证明预期版本来自 `--version-pins` 且镜像不再带签入的 pin 覆盖表。镜像构建脚本过了 `node --check` / `bash -n`；dataops 镜像改动在其独立 worktree 里完成。

## Related

- [构建与发布流程简化](2026-12-15-build-flow-simplify.zh.md) 删除了重复的发布入口和发布前检查。
