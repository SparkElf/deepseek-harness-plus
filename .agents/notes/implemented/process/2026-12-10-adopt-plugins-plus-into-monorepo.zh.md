# Agent Note：将 dsh-plugins-plus 各包收编进 monorepo

Status: implemented

[English](2026-12-10-adopt-plugins-plus-into-monorepo.md) | 中文

## 问题

SparkElf 维护的 DSH 插件在独立仓 `SparkElf/dsh-plugins-plus` 开发，而 `downstream/packages/plugins/` 停留在 2026-11-26 的 27 包迁移快照。两条线漂移：运行中的个人版安装独立仓的 npm 构建（knowledge-base 0.6.78、proactive-agent 0.1.8、artifact-app 0.1.15），monorepo 副本却停在旧版本，且缺 data-insight、dolphinscheduler、frontend-dev、proactive-agent、system-patrol 五包。所有权、发布所有权与事实源不一致。

## 决策

把独立仓 `fa2d435` 提交的 `packages/*` 同步进 `downstream/packages/plugins/<name>` 作为唯一事实源：author `SparkElf`，repository `SparkElf/deepseek-harness-plus` 加包目录，逐包在 commit message 记录 provenance。只复制 git tracked 文件；保留 monorepo 适配（双语 README、包级 vitest 配置、tsconfig 纪律与 base 解析 paths、monorepo 布局的 test 脚本）。把 `release-manifest.json`（`packages.plugins`、`localPackages`）与 `migration-inventory.json` 对齐到同步版本；镜像 pin（`profileDependencies`）与已发布的 `dshPlus.profile.dependencies` 不动，因为 bump 它们是从 monorepo 重发布的发布步骤。`image-hoist` 保持在册 `excluded`（无 `src`、不在任何 shipped profile，见 [退役 image-hoist](../simplification/2026-11-28-retire-dsh-image-hoist.zh.md)）；`wechat-miniprogram` 作为纯内容目录同步。

四个包在本轮同步中刻意不覆盖：`artifact-app`、`credential-manager`、`dataops-managed`、`supervisor`。它们各自带 monorepo 独有、独立仓从未有过的团队功能——external cockpit 凭据 broker、workspace 品牌设置、supervisor recovery 端点。用独立仓线覆盖会静默移除 dataops-web 镜像里已提交的团队功能。专门合并已在[四包源线合并](../architecture/2026-12-10-four-package-source-line-merge.zh.md)中实现：以独立仓最新为底、重新接线 monorepo 功能并跑其自有测试。

## 备选方案

**用独立仓最新覆盖每个包。** 对上述四包否决：monorepo 副本不只是 stale，而是持有分叉的已提交功能，移除会使团队版回归。

**在本同步内修 downstream 独立 `tsc` 构建。** 作为超范围否决：红是 pre-existing 声明互操作债（slot 增广在 `/client` 子路径模块、base built `.d.ts` 用 `.ts` 扩展重导出、React JSX brand 不一致），未同步的暂缓包同样红。它需要独立的 base 解析基础设施改动。

## 后果

monorepo 成为 29 个插件的事实源，四个暂缓合并已在[四包源线合并](../architecture/2026-12-10-four-package-source-line-merge.zh.md)中实现。独立仓已归档；从 monorepo 重发布仍是移动 edition pin 的那一步。downstream 独立 `tsc` 构建在独立基础设施改动解决 downstream 层的 base client 源解析前，仍红于 pre-existing 互操作债；`tsdown` 打包与功能 vitest 门禁不受影响。`verify-config-catalog` 在 master 上因无关的 ui-skill-center 行号漂移而 stale。

## 验证

`pnpm run verify:plus-governance`、`verify-plugin-packages`、`verify-dependency-catalog` 通过。base `typecheck`（5/5）与 `artifacts`（8/8）构建通过。逐包 sweep 显示 32 包中 17 构建、19 功能测试套件中 11 绿；其余每个红都归因到暂缓包、在册 excluded 包、独立仓 stale 测试、或 pre-existing downstream 声明债，并各以未变更包佐证。
