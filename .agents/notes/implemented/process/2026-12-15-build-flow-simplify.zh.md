# Agent Note：构建与发布流程简化

Status: implemented

[English](2026-12-15-build-flow-simplify.md) | 中文

## Problem

Plus 的构建和发布流程里同一件事有两份。发布前检查有两道（`registry-boot-smoke.mjs` 和 `registry-frozen-apply.mjs`），都安装候选包并跑同一套启动、问答和恢复检查，所以真发布要两份证据，预演每个版本要启动两次。发布入口有两条：Plus 专用链（`bump-plus.mjs`、`publish-plus.mjs`、`release-wave.mjs`、`rehearse-release.mjs`）和通用 family 链（`families.ts` 的 `--family plus`，`release-publish-plus.yml` 在用它），两边的检查不一样。`release-wave.mjs` 没把证据参数转给 `publish-plus.mjs`，plus 波过不了发布检查。`build-personal-release.sh` 在 registry 路旁边还留着一条本地 tarball 安装路。发布工具里还有些小毛病（`git add -A` 提交、预演计划编号跳号、文档写 `PlusFamily` 已删却指向退役重发布脚本、提升手册漏写证据参数）。

## Decision

frozen-apply 成为唯一的发布前检查。`publish-plus.mjs` 只要求 `--frozen-apply-evidence`（它的检查已经通过共享实现做了启动、问答和恢复）；`--boot-smoke-evidence` 参数删除，`registry-boot-smoke.mjs` 保留为独立工具。`rehearse-release.mjs` 只跑清单 specs 和逐版本的 frozen-apply，作为唯一的安装加启动检查，不再有 boot-smoke 和 packs-complete 阶段。

Plus 只留一条发布路：`families.ts` 删除 `PlusFamily`，`sync-plus-mirror.ts` 及其 spec、package 脚本项删除，`.github/workflows/release-publish-plus.yml` 删除。`release-wave.mjs` 把 `--frozen-apply-evidence` 转给 `publish-plus.mjs`。`build-personal-release.sh` 只保留 registry 分支，本地 `--dist-source` 打包改写分支删除。下游插件目录规则只由 `publish-plus.mjs` 维护，两道 registry 检查共用一份证据字段校验且不放松任何字段。`ship.ts` 用显式路径提交豁免改动并修正预演编号。无引用的 `scripts/release/promote-runtime.ts` 及 package 脚本项删除。发布 PR 技能文档、提升手册、部署 README 和升级说明都改成这一条带检查的路。

## Alternatives considered

**保留在线 boot-smoke 作为第二道发布要求。**否决：frozen-apply 已经证明装好的载体能启动、答一轮、恢复会话，还消费了随包锁文件；多留一条独立安装路只会让发布多等一轮，并没有多证明一种发布必须保证的消费路径。

**为旧版本保留通用 `--family plus` 链。**否决：它没有发布前检查，也没有 latest tag 同步和镜像同步步骤；专用链覆盖全部 Plus 成员和发行版。

**保留本地 `--dist-source` 构建分支。**否决：它在 shell 里重新打包改写发行版，重复发布器的逻辑，还绕开了 registry 分支走的随包锁文件校验路径。

## Consequences

真 Plus 发布每个版本等一份证据文件，预演每个版本只跑一次安装和启动。Plus 只有一套发布命令和一条宿主构建路线（从 registry 取已发布 tarball 暂存）。文档和代码一致。本次未动：镜像插件 pin 表与成员版本号 bump，另出方案报 lead。

## Testing

在隔离 worktree 里跑了 `families`、`publish-plus`、`release-wave`、`rehearse-release`、`registry-boot-smoke`、`registry-frozen-apply`、`registry-flow-inventory`、`build-release-scripts` 的聚焦 Vitest，全部通过；改动脚本过了 `node --check`／`bash -n`。搬迁和共用的辅助函数保留原有拒绝用例。

## Related

- [registry-frozen-apply 检查](2026-12-15-registry-frozen-apply-gate.zh.md) 拥有唯一的发布前检查。
- [发布预演编排](2026-12-14-release-rehearsal-conductor.zh.md) 拥有产出证据的预演流程。
- [release-wave E409 续跑](2026-12-14-release-wave-e409-idempotent-resume.zh.md) 拥有发布波脚本。
