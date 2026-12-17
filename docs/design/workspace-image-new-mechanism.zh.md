# 工作区镜像 Plus 层改走 dsh-plus 原生机制

[English](workspace-image-new-mechanism.md) | 中文

- 日期：2026-12-17（Asia/Shanghai）。
- 状态：`images/workspace` Plus 层的当前构建模式。

## 旧机制

工作区 Plus 层此前使用未对齐的发行包形态。`@sparkelf/dsh-plus` 把插件版本钉在 `dshPlus.profile.dependencies` 里，镜像会改写 tarball，把 `@anysearch/anysearch-dsh` 和 `@sparkelf/dsh-dataops-im` 加进 `dshPlus.editions.team`，并重新打包 tarball 来展开 `workspace:` 范围、把 CLI 的 npm 依赖对齐到 profile 里的精确版本。发行包是载体却不是 profile 依赖：镜像先跑 `dsh-plus install --edition team --dry-run`，把 `profiles/plus` 改名为 `dataops-web`，再手工把 tarball 解压到 `profiles/dataops-web/node_modules/@sparkelf/dsh-plus`。源码与 profile 两半经 `apply-plus.sh --phase source`（`dsh-plus apply --source-only`）和 `--phase profile`（`dsh-plus apply --skip-build`）分相执行，并在 apply 前把随包的分版锁文件拷进 profile。

## 新机制

发行包改为遵循 DSH 原生 profile 模型。`@sparkelf/dsh-plus` 在顶层 `dependencies` 里以 ^ 范围声明个人版插件；`dshPlus.profile.dependencies` 放团队版额外插件；`dshPlus.editions.team` 列出团队版包和 bundle。新建的 profile manifest 自己声明 `@sparkelf/dsh-plus`，因此 pnpm 会安装载体。`dsh-plus install --edition team --dsh-root /opt/dsh-source` 一条命令完成 profile 物化与 apply：写出含载体依赖的 edition 投影、对官方源码应用补丁集、执行官方构建、按 profile 自己的 manifest 安装依赖、重链源码构建的官方包并记录基线。`writeProfileRequirements` 只补 profile 尚未声明的依赖，过期的 profile 锁文件用 `pnpm install --lockfile-only` 刷新。

镜像 Plus 层由此变成：

1. `source-deps` 解包官方源码 tarball 并执行冻结的源码 pnpm install，保持不变。
2. `plus-inputs` 用发布 tarball 执行 `npm install -g /tmp/sparkelf-dsh-plus.tgz`（`publish-plus` 在发布前展开 `workspace:` 范围），并把源码里 `ui-sidebar-documentpreview` 的 `xlsx` 依赖从构建网不可达的 `cdn.sheetjs.com` 地址改为仓库自带的 `/opt/dsh-vendor/xlsx-0.20.3.tgz`。
3. `plus-build` 依次执行 `apply-plus.sh prepare`、`dsh-plus install --edition team --dsh-root /opt/dsh-source`，把 `profiles/plus` 改名为运行时沿用的 `dataops-web`，再执行 `apply-plus.sh repair`。repair 追加 DataOps 专用的 `@sparkelf/dsh-dataops-im` bundle 行（包已来自 team.packages，但评审过的团队版并不挂载它）、修复编译后的聊天 bundle、拍平 slots 副本、清理仅构建期文件，并按需在同一层内执行运行期裁剪。

## 删掉的步骤及原因

- **anysearch 与 dataops-im 的 tarball 改写。** `team.packages` 与 `team.bundles` 已包含 `@anysearch/anysearch-dsh`；`@sparkelf/dsh-dataops-im` 在 `team.packages` 中，只保留工作区专用的 bundle 行，由 `apply-plus.sh repair` 写进已安装 profile。改写 tarball 等于复制发行清单并掩盖漂移。
- **tarball 重打包与 CLI 依赖钉版循环。** `publish-plus` 会展开 `workspace:` 范围，一方依赖版本来自已发布 tarball；把 CLI 的 npm 依赖对齐到 profile 精确版本属于旧的版本归属模型。
- **dry-run 骨架与手工搬运载体。** 新建 profile manifest 自己声明 `@sparkelf/dsh-plus`，profile 安装会把载体装进 `node_modules/@sparkelf/dsh-plus`。手工解压 tarball 既冗余又与 manifest 矛盾。
- **分相的 source/profile apply 与随包锁文件复制。** 分相原本是为了只改 profile 时复用已构建源码的 marker，但需要手工暂存载体并复制旧分版锁文件。一条命令的 install 在同一构建层内拥有整条链；`apply-plus.sh` 只保留 DataOps 源码修改与安装后修复，仅构建期文件的清理与构建留在同一层。
- **`@sparkelf/dsh-better-sidebar` 的 tarball grep。** 已发布 manifest 已使用真实 scoped 包名，该断言守护的情况不存在了。

## 保留的运行时部分

runtime 层和安装后的既有步骤不变：`dataops-dsh-embedded.patch.yml` overlay、DataOps 必需插件表、字体、host panel 补丁、审批策略、过期托管技能清理、IM 变体装配、sidecar 以及 runtime-boot 阶段闸。xlsx 源码改写保留，因为镜像构建访问不了 `cdn.sheetjs.com`；profile 侧由发行包生成的 `.pnpmfile.cjs` 解析到同一个仓库自带 tarball。

## 相关文档

- [dsh-plus 插件融合设计](dsh-plus-plugin-fusion.zh.md) — profile 拥有 specifier 与原生对齐方向。
