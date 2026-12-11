# Agent Note: 构建链重建、pre-push 与部署 pin 守卫

Status: implemented

[English](2026-12-07-build-chain-rebuild-prepush-deploy-pin-guards.md) | 中文

## Problem

四处构建/部署链缺陷会让陈旧或错误产物进入发行版，并使本地门禁重于它所检查的改动：

- 共享 client tsdown 预设保持 `clean: false`，因为浏览器半区与独立发射的 Node 半区共用 `lib/`，且 tsc 产物 `lib/types` 入口也在那里。因此定向重建从不清除改名的 chunk、删除的 asset 或上一次失败构建的输出，`lib/` 可能在新字节旁携带陈旧字节。
- [rebuild-client.mjs](../../../../scripts/rebuild-client.mjs) 注入官方构建 env，但在文件缺失时跳过产物检查：一个没有发射 `lib/client.js` 的构建仍报 `OK`，且它从不刷新 `lib/types`，源码改动可能 bake 陈旧声明。
- lefthook pre-push 钩子对每次推送都跑全仓 `pnpm run typecheck`（两个 face aggregate 及全部被引用项目），包括纯文档推送和单叶子包改动。
- [check-deploy-pins.mjs](../../../../scripts/deploy/check-deploy-pins.mjs) 读取开发检出的 `packages/bundle/plus/cordis.patch.yml`，当该 working tree 缺关键 insert 行时拒绝切换。开发检出可能落后于已发布发行版，于是正确的 mirror 因无关 working tree 落后而被拒。

配套的发行门禁（[publish-plus.mjs](../../../../scripts/release/publish-plus.mjs) 中打包 tarball 的 `lib/` 内容门，即空 `lib` 的 alpha.169 包根因）已在 #540 落地；本 note 覆盖其余重建、钩子与部署守卫缺陷。

## Decision

**这些配置不能用 `clean: true`；改由重建 wrapper 清除陈旧产物。** tsdown 0.22 把 `clean: true` 解析为对整个 `outDir` 的 glob，并在构建前删除其下每个文件。对 [packages/bundle/plus/tsdown.config.ts](../../../../packages/bundle/plus/tsdown.config.ts)，入口是 tsc 产物 `lib/types/*.js`，故 `clean: true` 会删掉自己的输入；对 client 预设它会抹掉独立发射的 Node 半区。bundle 配置改用 `clean: ['lib/*.js', 'lib/*.map']`，只清除顶层 bundle 输出并保留 `lib/types`。client 预设保持 `clean: false`（其注释已记录原因），由 `rebuild-client.mjs` 负责定向重建的新鲜度。

**`rebuild-client.mjs` 刷新 types、带备份清除陈旧产物、并对每个声明产物设门。** 它先对目标包跑 `tsc-compat -b`，把 `lib/` 备份到临时目录，删除 `lib/` 下除 `types/` 外的全部内容，再以官方 env 跑 tsdown。内容门读取 `package.json` `exports` 声明的 `lib/*.js` 目标，逐一断言存在、非空、通过 `node --check`；浏览器 `client*` 产物额外不得含未 bake 的 `process.env.DSH_CLIENT_BUILD_PROFILE`。声明产物缺失即失败，而非跳过。manifest 驱动的目标列表覆盖动态（`lib/client.js`）、静态（`lib/index.js`）与 dual-client 包，无需从目录布局猜测。

**pre-push 只检查 outgoing 改动触及的项目。** [typecheck-changed.ts](../../../../scripts/typecheck-changed.ts) 经 [change-scope.ts](../../../../scripts/change-scope.ts) 对 `origin/master` 解析已提交范围，再分类：纯文档改动跳过编译器；限于 package/app 项目的改动跑 Typert 生成加对这些项目自身 `tsconfig.json` 的 `tsc -b`（其 references 构建依赖）；触及构建基础设施（根配置、`scripts/`、`vendor/`、`native/`、`python/`、`benchmarks/`）或 base ref 不可解析的改动回退到全量 `pnpm run typecheck`。CI 仍拥有穷尽的全仓门禁。

**部署 pin 守卫限定于被部署的树。** `check-deploy-pins.mjs` 不再读取开发检出。mirror 内已安装的 `@sparkelf/dsh-plus` 是部署 pin 权威，其 `cordis.patch.yml` 关键 insert 检查已针对该已安装副本运行。源码与发行版对齐是发布时由 `verify-plus-governance` 负责的事项，不是切换时守卫。这细化了[构建/部署对账 note](../process/2026-12-06-build-deploy-cli-and-docs-reconciliation.zh.md) 新增的切换时强制，该 note 对其余部署脚本契约仍然有效。

## Alternatives considered

**在 client 预设与 bundle 配置设 `clean: true`。** 实测 tsdown 0.22 的 `cleanOutDir` 后否决：它 glob 解析后的 `outDir` 并删除其下每个文件，包括构建消费的 `lib/types` 入口，会删掉构建自己的输入。外科手术式 glob（bundle）与 wrapper 负责的清理（client）在不这么做的前提下实现新鲜度。

**保留全量 pre-push typecheck。** 否决：它是最重的本地门禁，连纯文档推送也跑。focused 脚本保持钩子窄，契合仓库「钩子窄、CI 穷尽」模型，并在改动触及基础设施时回退全量。

**把守卫漂移检查改源到已安装 plus 而非删除。** 作为冗余否决：已安装 plus 的 `bundlePatch` 检查已校验相同关键 insert 行。从同一文件再取一份相同检查不增覆盖；删除开发检出读取消除误拒。

## Consequences

定向 client 重建从干净输出开始，并在声明产物缺失、为空、不可解析或未 bake 时响亮失败。bundle 构建每次清除上一轮顶层输出。纯文档与叶子包推送不再触发全仓 typecheck。切换只因被部署树的缺陷被拒，绝不因无关开发检出落后。临时 `lib/` 备份路径会打印，供失败重建恢复。

## Testing

- [typecheck-changed.spec.ts](../../../../scripts/typecheck-changed.spec.ts) 钉住分类：空/纯文档跳过，package/app 源码聚焦项目目录，manifest/tsconfig 改动聚焦，基础设施路径强制全量，混合改动由基础设施主导，Windows 分隔符归一化，未识别顶层目录回退全量。
- `node --check` 通过 `rebuild-client.mjs` 与 `check-deploy-pins.mjs`；修改后的守卫对在服务中的 `plus-130` profile 实跑报 `PASS`，覆盖 34 个 `@sparkelf` 包且无开发检出依赖。
- bundle `clean` glob 已对 tsdown 0.22 `cleanOutDir` glob 语义验证：`lib/*.js` 匹配顶层输出而不匹配 `lib/types/*.js`。
