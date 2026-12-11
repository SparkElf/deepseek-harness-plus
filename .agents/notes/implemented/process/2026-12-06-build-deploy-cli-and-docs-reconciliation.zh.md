# Agent Note: 统一 Plus 构建、发布与部署脚本及文档

Status: implemented

[English](2026-12-06-build-deploy-cli-and-docs-reconciliation.md) | 中文

## Problem

构建与 3080 端口部署反复失败，核心原因在于 CLI、发布门禁、技能/文档与宿主工具链长期存在四类漂移：

1. [`registryOrder`](../../../../packages/bundle/plus/src/profile.ts) 只检查 `LANG`、`LC_ALL` 与 `Intl.DateTimeFormat().resolvedOptions().locale`，在容器默认 `LANG=C.UTF-8` 且无 `npm_config_registry` 处理的环境下仍优先访问官方源，导致冷安装耗时或超时；同时 [`ensureProfile`](../../../../packages/bundle/plus/src/profile.ts) 缺少 `dsh-plus apply` 写入的 `.pnpmfile.cjs` `xlsx` 重定向，触发 SheetJS CDN 超时。
2. [`package-patched-official.mjs`](../../../../scripts/release/package-patched-official.mjs) 仍保留已退役的 `packages/bundle/web-app` 和 `packages/client/connection`，而 [`package-patched-official.spec.ts`](../../../../scripts/release/package-patched-official.spec.ts) 仍读取已退役的 `dshPlus.patchPackages` 与 `patches/npm/*`。
3. [`publish-plus.mjs`](../../../../scripts/release/publish-plus.mjs) 发布前既不构建 `lib/` 也不检查 tarball 载荷与 `workspace:` 残留，也没有 `--dry-run`；[`bump-plus.mjs`](../../../../scripts/release/bump-plus.mjs) 在缺失 `patches/npm/*` 时直接报错；[`verify-plus-mirror-promotion.ts`](../../../../scripts/verify-plus-mirror-promotion.ts) 仍指向退役目录且根 `package.json` 缺少 `verify:plus-mirror-promotion`。
4. 技能与文档内部自相矛盾或记录已废弃参数（如对 `release:ship`/`bump.ts` 传 `--family plus`、保留 `dsh-3080-restart --unit`、`dsh-promote-deployment/SKILL.md` 大段重复 pre-0.2.9 内容），同时 `/root/.dsh/` 热修未回流到 `scripts/deploy/` 且仍硬编码 Node `v24.18.0`、过期 `.22`/`plus-rc*` 校验以及不兼容 `--trusted-host localhost:3080` 的裸 `127.0.0.1` 探活。

## Decision

- 抽离共享的 [`.pnpmfile.cjs` 生成 helper](../../../../packages/bundle/plus/src/profile-pnpmfile.ts) 供 `ensureProfile` 与 `apply.ts` 复用（仅当本地存在 vendor `xlsx` 包时写出并在 hook 内做 `existsSync` 防护）；更新 `registryOrder` 以优先识别 `npm_config_registry` / `NPM_CONFIG_REGISTRY` 及中国大陆时区（如 `Asia/Shanghai`、`PRC`）。
- 从 `PATCHED_WORKSPACES` 移除已退役的 `packages/bundle/web-app` 与 `packages/client/connection`，并改写 `package-patched-official.spec.ts`，以 `dshPlus.patchSet.entries` 与各 `.patch` 的 `diff --git` 声明为唯一真源做双向校验。
- 为 [`publish-plus.mjs`](../../../../scripts/release/publish-plus.mjs) 补齐 `--dry-run`、`--skip-build`、`tsc-compat` + `tsdown` 构建、`npm pack` 解包校验（必需载荷文件、全部补丁文件、`lib/**/*.js` 的 `node --check`、禁止 `workspace:` 残留）；修复 `bump-plus.mjs` 与 `verify-plus-mirror-promotion.ts` 路径并在根 `package.json` 补齐 `verify:plus-mirror-promotion`。
- 同步更新 `.agents/skills/{dsh-repo-release-pr,dsh-base-upgrade,dsh-promote-deployment,dsh-supervisor-restart}/SKILL.md`、[`scripts/PLUS_PROFILE_PROMOTION.md`](../../../../scripts/PLUS_PROFILE_PROMOTION.md)、[`BUILD.md`](../../../../BUILD.md) 与 `downstream/README.md`，清理重复章节、移除 `--family plus` 与 `--unit` 误导并明确工作区容器镜像与宿主 3080 release 的边界。
- 双向对齐 [`scripts/deploy/`](../../../../scripts/deploy/README.zh.md) 与 `/root/.dsh/`：统一 Node `v24.22.3`，为 `ws-check.mjs`、`dsh-plus-status`、`dsh-plus-switch` 与 `dsh-3080-restart` 增加 `Host: localhost:<port>` / `Origin: http://localhost:<port>` 兼容探活，在 `dsh-plus-switch` 接入 `check-deploy-pins.mjs` 并去掉失效 `plus-rc*` 与 `.22` 硬编码，新增参数化 `build-personal-release.sh`（使用离线 `dsh-plus manifest` 并校验 `origin/master` 对齐）。

## Alternatives considered

**仅修 `/root/.dsh/` 宿主脚本而不回流仓库。** 否定：宿主 `/root/.dsh/` 已与 `scripts/deploy/` 出现多处漂移（如 `worker.cjs` 门禁与 supervisor-only 改动），不回流会导致下次安装工具重新覆盖热修。

**在 `scripts/release/families.ts` 恢复 `PlusFamily`。** 否定：0.2.9 单仓收口已明确以 `@sparkelf/dsh-plus`、`dshPlus.patchSet` 与 `republish-patched-official.mjs` 替代旧式 standalone 家族，完善既有专用发布脚本并对齐技能更符合当前架构。

## Consequences

- 国内/容器化环境的冷安装 profile 默认命中 `npmmirror` 并自动挂载 `/opt/dsh-vendor/xlsx-0.20.3.tgz`。
- `package-patched-official.spec.ts`、`publish-plus.mjs --dry-run`、`bump-plus.mjs` 与 `verify:plus-mirror-promotion` 均可正常通过并在发布前拦截空产物或协议泄漏。
- 文档、技能、仓库 `scripts/deploy/` 与 `/root/.dsh/` 恢复单一可信真源（可用 `install-deploy-tools.sh --check --mode copy` 验证零漂移）。

## Verification

2026-12-06 于 `/root/projects/fix-build-deploy-wt` 验证通过：`packages/bundle/plus/tests/*.spec.ts`、`scripts/release/package-patched-official.spec.ts`、`pnpm run verify:plus-governance`、`node scripts/release/bump-plus.mjs ... --dry-run`、`node scripts/release/publish-plus.mjs --dry-run`、`pnpm run doc-sync`、`pnpm run hygiene`、`pnpm run typecheck`、`install-deploy-tools.sh --check --mode copy` 及 `scripts/deploy/` 语法校验。
