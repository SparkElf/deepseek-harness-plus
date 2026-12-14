# Agent Note: 发布与工作区镜像闸门前移

Status: implemented

[English](2026-12-14-release-and-image-gates-shift-left.md) | 中文

## 问题

有两类验收事实只在各自管线的末端才被证明，因此缺陷会先熬过每一个昂贵步骤才被抓到。

一个通过了打包 tarball 载荷闸的 Plus bundle 仍可能启动后什么都没有：被延迟加载的插件、分裂的 typert 注册表、或重启后存不下来的会话，在 tarball 里都不留痕迹。base-rc1 批用隔离 registry 装、启动、真实 turn、恢复手工证明了这一点（`g3-install-registry.mjs`、`g3-boot-verify.sh`、`g3-turn-task.mjs`），但那套流程住在证据目录里、不在发布路径上，因此后续发布可以跳过它。

工作区镜像只对着成品镜像跑组合验收（`verify-workspace-image.mjs`，约 79 条断言）。源码装坏、bundle 行解析不到、插件 pin 漂移、或 profile 起不来，都要等完整多层构建加 DataOps 服务验收之后才被抓到，而不是在产生它的那一层。用户期望是每个阶段都有一个便宜的 verify 子集，最终组合验收仍持有执行级事实。

## 决策

**Registry boot smoke 是发布前置闸。** `scripts/deploy/registry-boot-smoke.mjs` 把候选从 registry 装进隔离 `DSH_HOME`，启动载体，经共享 verify kit（`registry-boot-smoke-turn.mjs`）跑一个真实模型 turn，重启，并断言会话存活、typert 归属错误为零、被跳过插件为零。它的 boot-health 扫描器复用 [boot-smoke.mjs](../../../../scripts/deploy/supervisor/boot-smoke.mjs) 的 `scanBootLog` 覆盖核心跳过形态，再补 typert 与 base-rc1 跳过形态；不另叉一份共享扫描器。它写出一份绿跑证据文件，命名 tarball 的 SHA-256。`publish-plus.mjs` 对真实（非 `--dry-run`）发布要求针对该确切 tarball 的 `--boot-smoke-evidence`，否则拒绝；`verifyBootSmokeEvidence` 拒绝摘要不符、boot 不干净、会话丢失、或 turn 既未通过也未显式跳过。`--skip-turn` 跑无 key 的 boot/恢复子集；`--packs` 把 profile override 重指向本地 `file:` tarball，供发布前 republish 集使用。`pnpm run release:boot-smoke` 暴露该闸，`scripts/PLUS_PROFILE_PROMOTION.md` 记录它为 publish 前必跑。hosted workflow job 暂缓：真实 turn 需要 model key 与 hosted runner 没有的 ego 载体，因此该闸是带发布脚本调用点的本地发布前置步骤，而非 CI job。

此闸正是 [registry-install reconciliation 注](2026-12-13-plus-registry-install-reconciliation.zh.md) 在拒绝以源码底座 mirror boot 作发布前置闸时所要求的 registry 口径发布前证明（「mirror 不是消费者解析的 registry 口径」）。它补充而非取代 [edition-projection 与 boot-smoke 闸门注](../bug-fix/2026-12-07-plus-edition-projection-boot-smoke-gates.zh.md)：那注持有 projection 闸与 mirror/switch boot 闸（`check-target.mjs`），本注持有 registry 发布前置闸。两者均保持活跃。

**工作区镜像 stage gates 把便宜子集移进每个构建层。** `images/workspace/context/stage-gates.mjs` 在镜像内用纯 Node 运行，遇首个缺陷即非零退出，使 `docker build` 停在产生它的那一层：`source-install` 在源码 pnpm install 之后（编译输入齐备、manifest 可解析、vendored core 在场、无悬空 official-scope 链接）；`apply` 在 `apply-plus.sh --phase source` 之后（每个声明的 bundle 行都解析到已装包）；`profile-install` 在 `--phase profile` 之后（经 `pin-plus-plugins.mjs --verify-profile` 的已审 pin-guard，加每个已挂载插件的 host face 与可解析 official/SparkElf peer）；`runtime-boot` 在 runtime 层之后（组装好的 profile 干净启动——token、typert 零、跳过零——不等 DataOps 服务）。每个闸都是最终验收的严格子集，最终验收不变、仍持有执行级 import、路由、服务断言。peer 检查用 `createRequire` 解析 `package.json`（无副作用）而非执行插件，因为完整 import 可能在构建内启动服务。

## 曾考虑的替代

**把隔离 verify 流程留在证据目录。** 拒绝：它不在发布路径上，发布可跳过；闸加发布证据守卫使其成为必跑。

**每层之后跑完整组合验收。** 拒绝：它需要 DataOps 服务与成品镜像；每层子集便宜且在源头停住缺陷，最终验收保留执行级事实。

**在 profile-install 闸里执行每个插件 import。** 拒绝：完整 host import 可能启动服务或定时器、挂住构建层；解析 host face 与 peer 即可抓住延迟插件类且无副作用，执行级 `loads-N` import 由最终验收持有。

**现在就加 hosted boot-smoke CI job。** 本批拒绝：真实 turn 需要 model key 与 hosted runner 没有的 ego 载体。无 key 的 boot/恢复子集日后可成为 hosted job；带发布调用点的本地闸是当下受支持的路径。

## 后果

真实 Plus 发布等待针对确切 tarball 的绿 registry boot-smoke 证据文件；`--dry-run` 打包仍豁免。工作区镜像构建停在首个便宜子集失败的层，最终约 79 条断言验收未触动。`registry-boot-smoke.spec.mjs`（17 测）与 `stage-gates.spec.mjs`（18 测）以负对照证明每个拒绝：坏 bundle、typert 错误、各插件跳过形态、丢会话、过期证据文件、坏源码装、解析不到的行、缺 host face、解析不到的 peer、不干净 boot。stage-gates spec 在剥离 `NODE_PATH` 的子 Node 里跑 peer 检查，因为 vitest 把 `NODE_PATH` 指向仓库自身的 `.pnpm/node_modules`，否则会从仓库解析到「缺失」peer 而掩盖缺陷。`runtime-boot` 闸的构建内执行由下一次真实镜像构建演练；其纯 boot-health helper 与 Dockerfile 接线由 spec 钉住。独立的 `build-workspace-final-tagging-iidfile` 任务已被 master 上的 #924 tar+load+sed 正治取代（`build-workspace-final.sh` 从 `docker load` 输出提取镜像 id，因为 docker-container driver 的 `-q`/`--iidfile`/`--load` 不产可靠 id）。