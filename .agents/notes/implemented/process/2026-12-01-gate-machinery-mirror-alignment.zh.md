# Agent Note：fork 闸门机器以发行 mirror 为权威

Status: implemented

[English](2026-12-01-gate-machinery-mirror-alignment.md) | 中文

## 问题

仓库的包源码与 manifest 已落在官方 0.2.3 基线上，而 fork 的闸门脚本仍执行该基线之前的政策：notices 生成器加载不了对齐后的 client 构建预设，workspace constraints 闸门在当前 bundle manifest 上崩溃，发行脚本仍按已退役的实验性公开名单分支。产品上通过的提交过不了自己的 pre-commit 机器，上一次基线对齐因此靠 `--no-verify` 落地。

## 决策

mirror 发行版（`plus-123`）是闸门与发行脚本链的权威；fork 自有的发行语义移植进这套机器，而不是留在它旁边。

- `scripts/experimental-package-policy.ts` 承载默认公开政策，`PRIVATE_EXPERIMENTAL_PACKAGE_DIRECTORIES` 为空。fork 仍带前缀的目录（含 `code-runtime-python`）在 `LEGACY_PREFIXED_EXPERIMENTAL_PACKAGE_DIRECTORIES` 持有条目，直到晋升改名；`code-runtime-python` 按共享 dsh 家族版本发行（[基线三红决策](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.zh.md)）。
- notices 链（`gen-third-party-notices` → `browser-bundled-externals` → `packages/client/tsdown.client.ts` → `bundle-input-isolation` → 政策）运行 mirror 实现，含 `web-product-bundle-isolation` 与 `apps/web/product-isolation`。生成器仅在运行时构建交付共享锁时读取 `scripts/primary-runtime/lock.json`；fork 的 pyproject-only 运行时形态不披露捆绑 Python 闭包。fork 的 copyleft 授权（`@huanlin/dsh-plugin-better-locale`）、`OVERRIDES` 条目与 `MIT-0` 留在生成器中。
- `check-workspace-constraints` 运行官方层重做发布的官方严格形态：dsh 家族版本取自根 manifest，每个 workspace 成员范围使用 workspace 协议（dsh 家族 `workspace:*`，vendored 与 native 成员 `workspace:~`），release 成员携带规范发布载荷，Landlock manifest 指向官方公开源码主页，而 release packer 仅把 workflow 仓库投影进打包 staging。[基线三红决策](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.zh.md)对齐剩余消费者；`./invariant` 导出配对仍受强制。
- `publish-npm-baseline` 经 `npm-baseline-packages` 发现 manifest，并保留 fork 的 `verify-built-package-invariants` worktree 步骤。`@sparkelf` patch 包经 plus 家族发行（其 patterns 含 `patches/npm/*`），不经官方基线。
- `release/families`：`DshFamily` 发行每个公开实验性包，并要求安装入口携带暂存的 docs、升级指南与源码；`PlusFamily` 保留 fork 的严格 payload 政策（`validateTarballPayload`）。
- `translation-pairing-git` 保留 fork 的 blob helpers（`gitBlobHash`、`storeGitBlob`、`runGit`、`gitMergeInputPaths`、`readGitIndexBlobEntry`），作为 mirror 内容读取 API 的超集。merge driver 对 section-hash 记录 fail-closed：这类记录确认翻译块，不命名可恢复的 owner blob，blob-triplet 合成读不到输入。
- 根 manifest 声明 `vite`，使仓库级脚本能解析 inspector 的 devtools 构建配置。

## 考虑过的替代方案

**就地放宽旧闸门。** 拒绝：每次放宽都在重述 mirror 已拥有的政策，下一次基线对齐会再次分叉。

**在同一变更中迁移相邻子系统。** primary-runtime Python 构建形态、`build.ts` 闸门图（聚合 tsconfig 与 desktop bundle 步骤）、section-hash merge driver 重设计，各自的级联都超出闸门机器，且需要各自的完整构建或 merge 验证。它们保持原样，作为剩余分叉记录于此。

## 后果

pre-commit 在对齐后的树上无需 `--no-verify` 即通过；治理闸门唯一的失败是既有的 `dshmarket` 双重依赖 owner。每个 release 成员发行规范载荷；[基线三红决策](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.zh.md)对齐了仍携带 legacy 形态的 fork 自有包。merge driver 在其重设计落地前不解析任何 sidecar 冲突；每个这类冲突都 fail-closed 并给出手动解决指引。

## 验证

notices、pairing、政策、基线发现、隔离、构建环境与发行家族 spec 通过（focused lanes 共 629 个测试）；`gen-third-party-notices` 干净地重生成 `THIRD_PARTY_NOTICES.md`；`check-vendor-manifest.sh`、merge-driver probe 与 `pnpm install` 均以零退出。constraints 闸门的验证属于[基线三红决策](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.zh.md)，它把消费者对齐到官方严格检查。
