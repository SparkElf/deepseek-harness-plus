# Downstream monorepo 脚手架

[English](README.md) | 中文

本目录是 DSH Plus downstream 工作区的迁移目标。

```text
upstream.lock.json    monorepo source-base tag/revision (= dshPlus.sourceBase)
release-manifest.json exact Plus/profile image inputs
packages/plugins/     first-party SparkElf plugins (to be migrated)
packages/forks/       maintained third-party forks (to be migrated)
patches/core/         official-source-only patches
patches/packages/     single-package patches (pnpm patchedDependencies)
profiles/dataops-web/ DataOps web profile composition (generated from release-manifest.json)
tools/downstream.mjs  sync/build-packages/apply/verify/image/publish entry point
```

运行 `node downstream/tools/downstream.mjs profile` 部署 profile，`node downstream/tools/downstream.mjs doctor` 检查 clean-fork 前置条件。

当前状态：迁移中（26 已迁移，1 排除，0 阻塞）。lock、release manifest、治理 verify、包构建、`apply` 委托、生成 profile 与本地冒烟镜像都是真实的；包迁移为 26/27 加 1 个排除的遗留包；release-manifest.localPackages 标识镜像构建器必须优先的工作区 override；`verify --strict-local` 只拒绝活动的 local/profile pin 不匹配；标记 `override=disabled` 的包保持 registry pin；publish --dry-run 校验已迁移产物；远程 publish 仍 fail-closed。见 `PLUS-MONOREPO-GOVERNANCE.md` 与 `BUILD.md`。

## Host release 构建 vs. DataOps 工作区 profile

`downstream/tools/downstream.mjs profile` 为工作区镜像构建 `dataops-web` profile 产物。对于 host `3080` release 镜像（`personal` / `team` edition），使用 host 构建序列（`/root/.dsh/build-personal-release.sh` + `/root/.dsh/dsh-plus-build`），它自动化：

1. 在 release home 中 `dsh-plus manifest` / `dsh-plus install`（带大陆 registry 与 `.pnpmfile.cjs` `xlsx` 处理），
2. `dsh-plus apply --dsh-root <release>`（写 `patchedDependencies` 并应用源码 patch），
3. `dsh-plus-build <release>`（两次 `pnpm install` + release 链接完整性门禁 + `pnpm run build --profile official` + scope 链接修复）。

手动逐步运行时：

1. 在 profile 中 `pnpm install`（物化依赖树），
2. `dsh-plus apply --dsh-root <release>`（写 `patchedDependencies`），
3. 再次在 profile 中 `pnpm install`——没有它声明的 patch 绝不应用，
4. `node scripts/deploy/supervisor/repair-release-links.mjs --release <release>`——profile 安装会修剪 `packages/`、`vendor/`、`apps/` 的嵌套 `node_modules`，包括交付包的嵌套安装副本，这使启动联锁以 `Cannot find package @deepseek-ai/cordis-plugin-loader` 拒绝。`dsh-plus-build` 与 `preflight-start.mjs` 自动运行此门禁；手动命令是回退。它替代已退役的 `scripts/release/repair-release-links.py`，后者跳过 `node_modules` 下的嵌套副本。

在 plus 0.2.9-alpha.120 实测：跳过步骤 3 使 `@anysearch/anysearch-dsh` 失去其 `agents` inject 且 `web_search` 失败；跳过步骤 4 使 release 无法启动。

profile 用户层从源 profile 复制，并在 bundle patch 之后应用，因此那里陈旧的 `searchProvider` 行会覆盖分发。provider 变更时保持该源层最新。
