# Agent Note：install 合并发布单 wave、随 tarball 的 profile lockfile、镜像 ABI 门

Status: implemented

[English](2026-12-14-install-merge-wave-lockfile-abi-gate.md) | 中文

## 问题

一次 Plus 发布过去是四条手工排序的发布波（重发布官方 alias、plus-line 下游插件、knowledge-base/cockpit-3d-generator、以及发行版本体），每条各自做 registry readback、各自做 registry.npmmirror.com sync，于是没人记得时这些衔接步骤就被跳过。让镜像得以 `--frozen-lockfile --offline` 安装的 profile lockfile，过去由 dataops 仓的 `build-dataops-workspace.sh` 生成并经 build context 随带，是一个必须有人记得去产出的独立输入（[工作区镜像 build 四债](2026-12-13-workspace-image-build-four-debts.zh.md) 拥有那段 scoped-B 接线）。镜像的 host 共享 build（A2 COPY-only）stage 已设计好，但其 Node-ABI 前提仅以注释记录且数字陈旧。

两个实测缺陷界定了本工作。其一，profile install 从未真正 frozen：`apply.ts` 的 `runPnpm` 传 CLI 旗标 `--no-frozen-lockfile`，它压过任何环境 `frozen=true`；而 pnpm 11.28.5 完全忽略 `npm_config_*` 拼写（只读 `PNPM_CONFIG_*`），所以镜像设的 `npm_config_frozen_lockfile=true` / `npm_config_offline=true` 双双失效。其二，宿主与镜像 Node ABI 不同：宿主 v24.22.3 的 `process.versions.modules` 为 137，镜像 base v26.13.1 为 147，故 host 构建的 native addon 无法在镜像加载。

## 决策

apply 侧 install 合并已落 #931（`deploy-reconcile-unify`）：`dsh-plus apply --edition` 把 officials symlink 到源码，`projectEdition` 从投影排除 official 前缀，`profileInstallArgs` 在 profile lockfile 在场时传 CLI `--frozen-lockfile --offline`。本分支 rebase 其上，落地发布侧编排、lockfile 生成、ABI 门与 install 计数收尾。

- `scripts/release/release-wave.mjs` 编排四条 wave：`plus-line`、`kb-cockpit`、`plus-members` 并行（不相交包集——`plus-line` 是除 `knowledge-base` 与 `cockpit-3d-generator` 外的全部下游插件；`plus-members` 是 `packages/plus/*` plus-only 成员，派生自非 private `@sparkelf` 目录、无 build script 要求，镜像 `sync-latest-tags.mjs` 中 `plusLineNames` 的 `packages/plus` 分支，使编排器与 latest-tag 政策共用同一成员源），随后 `plus` 不带 `--with-plugins` 发布发行版本体。`republish` 波随 #931 退役，此处拒绝它，故陈旧的 `--waves` 无法复活。之后对全体成员做一次 readback sweep、一次 npmmirror sync。失败写 `.release-wave-state.json` 记录每个成员状态并非零退出，且不跑 readback 与 sync；以同一 `--state` 重跑即续跑，跳过已发布 wave。npm 发布无法 unpublish，故该标记是回滚记录而非 unpublish。
- `scripts/release/generate-profile-lockfile.mjs` 在发布时于 host 经产品 CLI（`dsh-plus manifest --edition`）生成各 edition 的 profile lockfile，其投影已排除源码链接的 officials。它把钉住的 `sourceBase` revision 的裸 `git archive` 经 `--official-roster-from` 传入，由产品 CLI 用与 `apply` 相同的 official roster 写出同一份 `.pnpmfile.cjs`，再跑 `pnpm install --lockfile-only`。`publish-plus.mjs` 在打包前生成它、为打包把 `profile-lockfile/**` 加进 manifest `files` 白名单，`verifyPackedTarball` 拒绝声明了 editions 却缺某 edition lockfile 的发行 tarball。生成目录已 gitignore。

生成器还排除发行版本的 carrier 自 pin（`excludeCarrierSelfPin`）：投影把 `@sparkelf/dsh-plus` pin 到正发布的版本，但生成 lockfile 时该版本尚未上 registry，解析它会以 `ERR_PNPM_NO_MATCHING_VERSION` 失败并锁死整个发布链（含 `--dry-run`）。carrier 是被 apply 的发行版本体——消费方单独安装它（全局安装＋`node_modules` 解压），而非作为 registry 解析的 profile 依赖——故 lockfile 与随带 manifest 仅覆盖 plugins 与第三方。`file:` provisional tarball 重指向无法解决此问题：实发 dist tarball 内含 lockfile，而 provisional 必先于它打包，两者字节与 pnpm 记录的 `file:` integrity 永不相等。消费侧把 carrier 从 profile manifest 的 frozen 依赖中去除（镜像保留手动 `node_modules/@sparkelf/dsh-plus` 解压），使 frozen install 集与无 carrier 的 lockfile 匹配；`apply` 的 `writeProfileRequirements` 本就不加 carrier（`profileDependencySpecs` 排除它）。

相对 `file:` 源在安装前按 distribution 目录绝对化（`absolutizeFileSpecs`）。police edition 从私有 checkout 挂载 `@sparkelf/dsh-cert-login`，规格 `file:../../../deepseek-harness-plus-police/packages/cert-login`，按 `edition.sources` 约定相对 distribution 目录。投影 manifest 被物化到 scratch tmp 目录，pnpm 从该 tmp 目录解析相对 `file:`，故规格会指向不存在的 `/deepseek-harness-plus-police/...`。把每个相对 `file:` 按 distribution 目录解析即钉住正确绝对目标，与 cwd 或 tmp 目录无关；目标不存在则明确失败，而非产出 pnpm 无法安装的 lockfile。可解析性在 police build 环境（`DSH_POLICE_BUILD=1`）成立——私有 checkout 位于 distribution 相对路径；公共 CI 仅核规格形式。
- `images/workspace/context/apply-plus.sh` 消费随带 lockfile：优先 build-context `/opt/profile-lockfile`，否则从已安装发行 tarball 的 `profile-lockfile/<edition>/` 提取拷入 profile，保全 frozen/offline 对在线的双态。
- `scripts/deploy/image-host-abi-gate.mjs` 把 A2 前提机械化：启用的 `COPY profile-materialized/` stage 要求镜像 base node 版本等于宿主 node 版本。当前仓库满足它，因为 base v26.13.1 不同于宿主 v24.22.3 时 A2 处于禁用。
- 3→2 install 缩减在 `apply.ts`：`writeProfileComposition` 移入 `prepareSelection` 在 preinstall 决定之前，`lockfileResolvedVersion` 从随带 lockfile 预解析 range 依赖，故 profile 在单次 install 之前即组好完整 manifest。frozen install 以 `ERR_PNPM_OUTDATED_LOCKFILE` 拒绝任何口径失配。

## 后果

一次发布就是一条 `release-wave.mjs` 运行、一次 readback、一次 sync，失败的 wave 留下可续跑的标记而非半同步的 registry。发行 tarball 随带各 edition 的 profile lockfile，故消费方得以 `--frozen-lockfile --offline` 安装，无需 dataops 仓产出独立的 build-context 输入；`publish-plus.mjs` 因此在发布时于 host registry 解析闭包（`--skip-lockfile` 可退出），tarball 增大 lockfile 载荷。若某批在 base node 版本不同于宿主时启用 host 共享镜像 build，ABI 门会让套件失败。

profile install 现为单次。昔日双 install 的根因：`canResolveWithoutPreinstall` 因 range 依赖（semver/yaml）是非 exact pin 且不在盘而触发 preinstall，`writeProfileComposition` 随后在该 preinstall 之后改依赖，迫使第二次 profile install。把 composition 前移到 preinstall 之前并从随带 lockfile 预解析 range，即消除第二次 install：有 lockfile 时单次 install 为 frozen/offline 且不跑 preinstall；无 lockfile 时 preinstall 装已组好的 manifest，不再第二次。`install-count.spec.ts` 在两条路径都断言单次 profile install；无 lockfile 案是负对照，因为把 composition  revert 回 preinstall 之后会使它变两次。frozen 旗标缺陷修复（`profileInstallArgs` 传 CLI `--frozen-lockfile --offline`，而非失效的 `npm_config_*` env）已落 #931。

## 曾考虑的替代

**在本分支并行实施 apply 侧 install 合并。** 否决：兄弟 worktree 对该合并触及的每个文件都有未提交改动，并行编辑会产生不可合并冲突与二次评审循环。lead 已把 apply 侧折入派给 `deploy-reconcile-unify`、把 rebase 收尾派给本分支。

**现在就强行 host/image 共享 build。** 否决：ABI 137 对 147 意味着 host 构建的 addon 会被镜像运行时拒载。defer 成立直到 base 重建为 node:24.22.3-trixie；该门拒绝过早启用。

**在生成器里重实现 officials 排除。** 否决：#931 的 `projectEdition` 已排除 official 前缀，故投影是 install 集的唯一源；生成器只镜像剥离第三方 official 边的 OMITTED_OFFICIAL pnpmfile 钩子，而非重述排除并与 `apply` 漂移。

## 验证

`apply.spec.ts`（14）、`install-count.spec.ts`（2）、`release-wave.spec.ts`（18）、`generate-profile-lockfile.spec.ts`（6）、`publish-plus.spec.ts`（7，含 lockfile 门）、`image-host-abi-gate.spec.ts`（8）focused 单 worker 通过——共 55 测试。release-wave 对真实工作树 dry run 算出 31 条 plus-line 命令、2 条 kb-cockpit、9 条 plus-members、1 条 plus，分区不相交且无 republish 波；plus-members 覆盖断言点名全部九个 `packages/plus` 成员。frozen/offline 缺陷与 ABI 数字实测录于 `/root/.dsh/evidence/install-merge-opt/baseline-measurements.md`（pnpm 11.28.5 与 12.21.0，每 case 重置失配 fixture）；rebase 预案与冲突面录于其旁的 `rebase-plan.md`。
