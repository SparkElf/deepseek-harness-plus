# Agent Note：仓库卫生批——防漂源码 pin、上下文 parity 归属、profile pin 对齐

Status: implemented

[English](2026-12-11-repo-hygiene-batch-source-pin-parity-profile.md) | 中文

## 问题

工作区镜像构建链与 Plus profile 带有三处相互独立的漂移。（1）`dshPlus.sourceBase` 已迁到合并后的 monorepo 再 fork 基线 `plus253-source-base`，但 `downstream/upstream.lock.json` 与所有 `DSH_SOURCE_REVISION` 默认值仍写纯官方 `dsh-v0.2.3-alpha.4`（tag `dsh-v0.2.3-alpha.4`），它甚至不是 monorepo master 的祖先；`dsh-plus apply` 拒绝 HEAD 不等于源码基线的 checkout，故默认构建失败。（2）`images/workspace/context` 镜像 `dataops/infra/docker-workspace`，但两侧双向分叉：DataOps 带有 2026-12-10 镜像重建实证的运营修复（monorepo xlsx/Exa 兼容、抬高的插件 pin、启用 `ui-plugin-manager`、AnySearch `agents` inject、本地模型 env 参数化、单一 SDK 网关），而 Plus 镜像带有 DataOps 从未有过的构建结构（分相 apply、两阶段 Dockerfile、可选 runtime prune）。（3）`ensureProfile` 仅在创建 profile 时写入分布的依赖 pin；升级的 profile 永远保留自己发行版的 pin。

## 决策

把源码 pin 对齐到 `dshPlus.sourceBase` 并使其防漂：`upstream.lock.json` 记录 monorepo 仓库、tag `plus253-source-base` 与 revision `plus253-source-base`；两侧 shell 构建入口（`build-workspace-final.sh`、`build-plus-staged.sh`）动态读 `dshPlus.sourceBase.revision` 并与 lock 交叉校验，故源码基线推进时默认值随之移动。`downstream/tools/downstream.mjs` 把过时的 `tag == dsh-v<compatibility>` 校验换成对 lock revision 的 `git rev-parse <tag>^{commit}` 解析，`sync --fetch` 从 `origin` 取源码基线 tag。

按归属而非整体择一来化解上下文分叉：DataOps 拥有被镜像的文件，故 `scripts/check-parity.sh` 仍逐字节比对它们，DataOps 运营修复被复制进镜像；Plus 构建结构（`Dockerfile.plus-cli-src`、`apply-plus.sh`、`runtime-prune.sh`、`workspace-web-gateway-protocol/` 输入）与双语文档对登记为 `is_owned_here` 例外，DataOps 修复并入这些结构文件。已退役的 combined/split 网关（`workspace-gateway.mjs`、`workspace-platform-sidecars.mjs`、`workspace-web-gateway-agent.mjs`）在两侧删除；运行时 sidecar 是单一逐字节镜像的 `workspace-sdk-gateway.mjs`。

让 `ensureProfile` 在两条路径上组合同一张分布自有依赖表（`@sparkelf/dsh-plus`、`@deepseek-ai/dsh` 与投影的插件 pin）：fresh 路径写入它，upgrade 路径把它并入既有 manifest，保留任何额外的 workspace 依赖，仅在变化时重写。

## 曾考虑的替代

**把 Plus 分相/runtime-prune 回灌 DataOps。** 否决：`dataops/infra/docker-workspace/DEPRECATED.md` 把该目录留作 rollback/reference，扩它与其退役矛盾；结构留作 Plus 自有。

**把 Plus 镜像回退到 DataOps 扁平 Dockerfile。** 否决：会丢掉 Plus 构建入口（`build-plus-staged.sh`、bake）驱动的分相 source/profile 重建与可选 runtime prune；归属例外保留它们，逐字节 parity 覆盖每个被复制文件。

**单独 bump `release-manifest.json` plus.version 以平息 `assertConsistent`。** 否决：其 `profileDependencies` 落后当前分布 43 个 pin，单独 bump 版本会误报 manifest；再生成属发布列车（`publish-plus`），非本卫生批。

## 后果

默认工作区构建从分布 manifest 解析源码基线，lock 不一致即响亮失败，故 `dsh-v0.2.3-alpha.4` 漂移无法再静默复发。`check-parity.sh` 绿，Plus 自有结构与双语文档登记为例外；对任一被镜像文件的编辑仍须同时落两侧直到 B-10。升级的 Plus profile 在每次物化时收到当前分布 pin。本批还退役了一次性 `home-diag*.mjs` Playwright 诊断（kit flows 覆盖其登录/导航），把 sidechat 图片 composer 测试的固定 15ms sleep 换成等待 `sidechat.prompt` wire 握手，并修复 better-sidebar fork 的纯 `*.css` 副作用声明及其 `MessageId` 导入（未导出的 `@deepseek-ai/dsh-llm/brand` 子路径→主入口，其 re-export `./brand`）。`workspace-web-gateway-protocol/` 输入作为 Plus 结构保留，但 sidecar 退役后已无运行时消费方；移除它是 follow-up，因为会级联到构建入口与 `prepare-inputs.sh`。

## 验证

`images/workspace/scripts/check-parity.sh` 对 DataOps checkout 报 58 个镜像文件一致、0 缺失。`lock.revision == dshPlus.sourceBase.revision` 与 `git rev-parse plus253-source-base^{commit}` 均解析到 `plus253-source-base`。`packages/bundle/plus/tests/profile.spec.ts` 覆盖 fresh 与 upgrade 两路径 pin 对齐。better-sidebar fork typecheck 与 sidechat 图片 composer spec 在修复后跑绿。
