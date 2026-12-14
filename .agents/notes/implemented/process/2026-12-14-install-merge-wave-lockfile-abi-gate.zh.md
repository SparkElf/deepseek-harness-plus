# Agent Note：install 合并发布单 wave、随 tarball 的 profile lockfile、镜像 ABI 门

Status: implemented

[English](2026-12-14-install-merge-wave-lockfile-abi-gate.md) | 中文

## 问题

一次 Plus 发布过去是四条手工排序的发布波（重发布官方 alias、plus-line 下游插件、knowledge-base/cockpit-3d-generator、以及发行版本体），每条各自做 registry readback、各自做 registry.npmmirror.com sync，于是没人记得时这些衔接步骤就被跳过。让镜像得以 `--frozen-lockfile --offline` 安装的 profile lockfile，过去由 dataops 仓的 `build-dataops-workspace.sh` 生成并经 build context 随带，是一个必须有人记得去产出的独立输入（[工作区镜像 build 四债](2026-12-13-workspace-image-build-four-debts.zh.md) 拥有那段 scoped-B 接线）。镜像的 host 共享 build（A2 COPY-only）stage 已设计好，但其 Node-ABI 前提仅以注释记录且数字陈旧。

两个实测缺陷界定了本工作。其一，profile install 从未真正 frozen：`apply.ts` 的 `runPnpm` 传 CLI 旗标 `--no-frozen-lockfile`，它压过任何环境 `frozen=true`；而 pnpm 11.28.5 完全忽略 `npm_config_*` 拼写（只读 `PNPM_CONFIG_*`），所以镜像设的 `npm_config_frozen_lockfile=true` / `npm_config_offline=true` 双双失效。其二，宿主与镜像 Node ABI 不同：宿主 v24.22.3 的 `process.versions.modules` 为 137，镜像 base v26.13.1 为 147，故 host 构建的 native addon 无法在镜像加载。

## 决策

在本仓落地发布侧与门侧两半；apply 侧 install 合并折入已在途的 `deploy-reconcile-unify` PR（其已拥有 `apply.ts`/`cli.ts`/`profile.ts`/`manifest.ts`/`Dockerfile.plus-cli-src`/`apply-plus.sh`），本分支待其合入后 rebase 做验证收尾，而非双写这些文件。

- `scripts/release/release-wave.mjs` 把四个现有发布器编排为一条 wave：`republish`、`plus-line`、`kb-cockpit` 并行（不相交包集——`plus-line` 是除 `knowledge-base` 与 `cockpit-3d-generator` 外的全部下游插件），随后 `plus` 不带 `--with-plugins` 发布发行版本体。之后对全体成员做一次 readback sweep、一次 npmmirror sync。失败写 `.release-wave-state.json` 记录每个成员状态并非零退出，且不跑 readback 与 sync；以同一 `--state` 重跑即续跑，跳过已发布 wave。npm 发布无法 unpublish，故该标记是回滚记录而非 unpublish。
- `scripts/release/generate-profile-lockfile.mjs` 在发布时于 host 经产品 CLI（`dsh-plus manifest --edition`）生成各 edition 的 profile lockfile，把依赖 pin 与 workspace overrides 两处的重发布 alias 都剥到官方 `dshPlus.runtime.version` 口径，再跑 `pnpm install --lockfile-only`。`publish-plus.mjs` 在打包前生成它、为打包把 `profile-lockfile/**` 加进 manifest `files` 白名单，`verifyPackedTarball` 拒绝声明了 editions 却缺某 edition lockfile 的发行 tarball。生成目录已 gitignore。
- `scripts/deploy/image-host-abi-gate.mjs` 把 A2 前提机械化：启用的 `COPY profile-materialized/` stage 要求镜像 base node 版本等于宿主 node 版本。当前仓库满足它，因为 base v26.13.1 不同于宿主 v24.22.3 时 A2 处于禁用。

apply 侧消费方必须以随带 lockfile 的同一口径安装。待兄弟 PR 把 official scope 排除出 profile install（officials symlink 到 source、从不下载），安装集缩到 plus-line 加第三方，lockfile 生成在 rebase 收尾时加上对应排除；xlsx CDN→vendored-tarball 的 pnpmfile 钩子届时离开 profile lockfile，因为其官方载体被 symlink 而非安装。frozen install 以 `ERR_PNPM_OUTDATED_LOCKFILE` 拒绝任何口径失配。

## 后果

一次发布就是一条 `release-wave.mjs` 运行、一次 readback、一次 sync，失败的 wave 留下可续跑的标记而非半同步的 registry。发行 tarball 随带各 edition 的 profile lockfile，故消费方得以 `--frozen-lockfile --offline` 安装，无需 dataops 仓产出独立的 build-context 输入；`publish-plus.mjs` 因此在发布时于 host registry 解析闭包（`--skip-lockfile` 可退出），tarball 增大 lockfile 载荷。若某批在 base node 版本不同于宿主时启用 host 共享镜像 build，ABI 门会让套件失败。

install 计数缩减在本分支尚未完成。兄弟 PR 落 host 3 / image 3 install（post-apply 复用＋结构性单次 source install）；最后 3→2 一步——消除 profile preinstall——是本分支的 rebase 收尾。已定位根因：`canResolveWithoutPreinstall` 因 range 依赖（semver/yaml）是非 exact pin 且不在盘而触发 preinstall，`writeProfileComposition` 随后在该 preinstall 之后改依赖，迫使第二次 profile install。收尾把 composition 前移到 preinstall 之前并预解析 range 依赖（或扩 preinstall 守卫以预解析 range），带 host-2 / image-2 install 计数断言与负对照。frozen 旗标缺陷修复（lockfile 在场时 `runPnpm` 须传 CLI `--frozen-lockfile --offline`，而非依赖失效的 `npm_config_*` env）是兄弟的 apply 侧折入。

## 曾考虑的替代

**在本分支并行实施 apply 侧 install 合并。** 否决：兄弟 worktree 对该合并触及的每个文件都有未提交改动，并行编辑会产生不可合并冲突与二次评审循环。lead 已把 apply 侧折入派给 `deploy-reconcile-unify`、把 rebase 收尾派给本分支。

**现在就强行 host/image 共享 build。** 否决：ABI 137 对 147 意味着 host 构建的 addon 会被镜像运行时拒载。defer 成立直到 base 重建为 node:24.22.3-trixie；该门拒绝过早启用。

**只剥依赖 alias、保留 workspace overrides。** 否决：投影把 official→alias 重定向写进 `pnpm-workspace.yaml` overrides，故 `pnpm install --lockfile-only` 仍会解析 alias，lockfile 与 apply 口径安装不一致。两处都剥，与 `build-personal-release.sh` 在宿主做的 rewrite 一致。

## 验证

`release-wave.spec.ts`（14）、`generate-profile-lockfile.spec.ts`（7）、`publish-plus.spec.ts`（7，含新 lockfile 门）、`image-host-abi-gate.spec.ts`（8）focused 单 worker 通过。release-wave 对真实工作树 dry run 算出 31 条 plus-line 命令、2 条 kb-cockpit、1 条 republish、1 条 plus，分区不相交。frozen/offline 缺陷与 ABI 数字实测录于 `/root/.dsh/evidence/install-merge-opt/baseline-measurements.md`（pnpm 11.28.5 与 12.21.0，每 case 重置失配 fixture）。install 计数静态基线与 `linkOfficialPackages` 仅 official scope 的事实录于该处，供 rebase 收尾的动态计数断言。