# Agent Note: 工作区 Plus 镜像构建改走 dsh-plus 原生机制

状态：已实现

[English](2026-12-17-workspace-image-native-plus-mechanism.md) | 中文

## 问题

工作区 Plus 镜像此前沿用未对齐的 `@sparkelf/dsh-plus` 形态：镜像改写已发布 tarball，把 anysearch 与 dataops-im 加进 team edition；重新打包 tarball 来展开 `workspace:` 范围并把 CLI 的 npm 依赖钉到 profile 版本；跑 `dsh-plus install --edition team --dry-run`，改走骨架 profile 后手工把 tarball 载体解压进 `node_modules`；并把 apply 拆成 `apply-plus.sh --phase source` 与 `--phase profile` 两相，同时在 apply 前把旧的分版锁文件拷进 profile。原生对齐后的发行包改为在顶层 `dependencies` 里以范围声明个人版插件、在 `dshPlus.profile.dependencies` 声明团队版额外插件，并投影出自己声明 `@sparkelf/dsh-plus` 的新 profile manifest；随后 `dsh-plus install --edition team` 一条命令完成 profile 物化与 apply。

## 决定

镜像用 `npm install -g /tmp/sparkelf-dsh-plus.tgz` 安装已发布 tarball 作为 CLI，执行 `dsh-plus install --edition team --dsh-root /opt/dsh-source`，把 `profiles/plus` 改名为 `profiles/dataops-web`，只保留围绕它的 DataOps 专属部分：`apply-plus.sh prepare` 应用构建前的源码文本补丁；`apply-plus.sh repair` 追加 `@sparkelf/dsh-dataops-im` bundle 行、修复编译后的聊天 bundle、拍平 slots 副本、清理仅构建期文件，并在同一层内按需执行运行期裁剪。源码侧 `xlsx` 的 CDN→`file:/opt/dsh-vendor/xlsx-0.20.3.tgz` 改写保留，因为镜像构建访问不了该 CDN；profile 侧通过生成的 `.pnpmfile.cjs` 解析到同一个仓库自带 tarball。tarball 改写、重打包/钉版循环、dry-run 加手工搬运载体、分相 apply 与锁文件复制全部删除；过期的 `APPLY-SPLIT.md`、`PROFILE-SPEEDUP.md` 与 `build-plus-staged.sh` 拆分说明和测量入口也删除。

`packages/bundle/plus/src/apply.ts` 的 `writeProfileRequirements` 现在把发行包自身名称（`readDistributionFacts(distributionDirectory).name`）加入过期依赖保留集，与 `ensureProfile` 的自有依赖集对齐，使新建 profile 在 apply 后仍在 manifest 保留 `@sparkelf/dsh-plus`，pnpm 因而会安装载体。另有两条新建 profile 路径修复：`resolveProfileDistribution` 在 profile 已声明载体但尚未首次安装时返回 undefined 而不是抛错，`runApply` 用 `resolveDistributionFromProfileOrPackage`（已安装 CLI 的包目录）作为回退；尚未安装 node_modules 的 profile 范围依赖版本先从发行包的安装图解出，直到 apply 安装好 profile。工作区专用的 `@sparkelf/dsh-dataops-im` bundle 行由 `apply-plus.sh repair` 写进已安装 profile，而不是改写 `dshPlus.editions.team.bundles`，已发布团队版保持不变；runtime-cli 与验收脚本对该行的检查保留。`DSH_SOURCE_REVISION` 默认值与当前 `dshPlus.sourceBase` revision 对齐，发行包/镜像/bake 版本默认值统一为 `0.2.9-alpha.293`（包含新建 profile 修复的发布）。

## 考虑过的替代方案

**保留 tarball 改写与载体搬运。** 否决：它们在复制 edition 投影、掩盖漂移；profile manifest 自己声明发行包、已发布 manifest 已负责范围/workspace 展开后不再需要。

**在发行包的 `editions.team.bundles` 里加入 dataops-im。** 本次否决：评审过的团队版有意只安装该包而不挂载它，只有 DataOps 需要这个管理设置页；镜像在安装后的自己的 profile 里补这一行。

**保留分相 source/profile apply。** 否决：分相机制依赖手工暂存载体与旧锁文件，原生机制已去掉这两者；一条命令的 install 在同一层内同时拥有 profile 与源码 apply。`--skip-build` 仍留给宿主发布构建。

## 后果

镜像构建不再改写或重打包发行 tarball，不再跑 dry-run 骨架或手工搬运载体，也不再复制分版锁文件。profile 经公开 install 路径物化，载体是普通 manifest 依赖。干净 clone 仍需 `prepare-inputs.sh` 提供未纳入版本控制的源码/Plus/vendor 输入。

## 验证

- `packages/bundle/plus/tests/install-count.spec.ts`（10 项）通过，含「keeps the distribution self-pin in the profile manifest after apply」「resolves a fresh profile range dependency from the distribution install graph」以及新建 profile 解析检查；无载体负向路径仍通过。
- `scripts/deploy/build-workspace-image.spec.mjs`、`scripts/deploy/stage-gates.spec.mjs`、`scripts/deploy/build-release-scripts.spec.ts` 与 `scripts/deploy/registry-flow-inventory.spec.ts` 钉住新的 Dockerfile/apply-plus 形态并通过。
- 在临时 `DSH_HOME` 中用已发布 0.2.9-alpha.292 负载（测试副本打上三处最小 `apply` 修复）运行一条命令的 `dsh-plus install --edition team --dsh-root <fixture> --skip-build` 成功：profile 44 个依赖（含 `@sparkelf/dsh-plus`）、36 个 bundle、载体已安装、203 个补丁已应用并写出 patchset 锁文件。本机未跑 Docker 构建（多 GB 重构建）；详见变更报告。

## 相关

- [dsh-plus 插件融合设计](../../../../docs/design/dsh-plus-plugin-fusion.zh.md) — 原生对齐设计。
- [工作区镜像新机制](../../../../docs/design/workspace-image-new-mechanism.zh.md) — 构建差异与删除的步骤。
