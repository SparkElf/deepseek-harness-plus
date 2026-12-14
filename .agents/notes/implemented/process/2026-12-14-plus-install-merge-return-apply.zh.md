# Agent Note: Plus install 合并回归 apply，official 走源码链接，profile lockfile 冻结离线

Status: implemented

[English](2026-12-14-plus-install-merge-return-apply.md) | 中文

## 问题

Plus 发行版曾带一层 republish：`dshPlus.profile.overrides` 把被打补丁的 official 包重定向到 `npm:@sparkelf/<pkg>@<version>-sparkelf.N` 别名，`scripts/release/republish-patched-official.mjs` 在每次推进前重发布每个被打补丁的 workspace。宿主 release 构建器随后把这些别名改写回 official 基线版本、安装 profile、离线投影 edition、再跑 `dsh-plus apply`，而 `dsh-plus-build` 安装两次并重建 official 客户端。每次推进前有三趟独立 install 加一波 republish；工作区镜像又必需一个宿主生成的 `profile-lockfile/` context 目录，而 DataOps 构建脚本正在移除它，于是首建在缺失的 `COPY profile-lockfile/` 源上失败。

`dsh-plus apply` 没有 `--edition`：它从发行版基础列表重写 `dsh.profile.bundles`，该列表既点名被省略的能力又漏掉 edition 专属行，所以镜像带一个 `restore_edition_bundles` 步骤在 apply 后修复列表。profile install 还会从 registry 拉取official 包的副本，而被打补丁的源码 checkout 本就构建它们；CLI `--no-frozen-lockfile` 又压过 `PNPM_CONFIG_FROZEN_LOCKFILE` 环境，使随带的 profile lockfile 从未真正冻结 install。pnpm 11 完全忽略 `npm_config_*` 拼写，所以镜像的 `npm_config_frozen_lockfile`/`npm_config_offline`/`npm_config_store_dir` 全部失效。

## 决策

`dsh-plus apply` 拥有 edition 投影与单次 install。`apply --edition <id> [--exclude <pkg>] [--profile <dir>]` 经 `projectEdition` 投影 edition，写入不含任何 `@deepseek-ai/*` 依赖的 profile 需求，并经 `linkOfficialPackages` 从被打补丁的源码 checkout 链接 official 包。profile 的 `.pnpmfile.cjs` 带一个 `OMITTED_OFFICIAL` 集合，在 install 时从第三方 `dependencies`/`optionalDependencies` 剥离 official 边，使 pnpm 绝不为源码已链接的包拉取重复 registry 副本；`peerDependencies` 保留不动，因为源码链接满足它们。republish 脚本、`official-closure.generated.ts`、`compat-sparkelf-generation` 补丁与 `rewrite-profile-deps.mjs` 退役。

profile 存在 `pnpm-lock.yaml` 时经 CLI 旗标冻结离线 install：`profileInstallArgs` 在 lockfile 存在时返回 `install --frozen-lockfile --offline`，不存在时返回 `install --no-frozen-lockfile` 并告警。旗标走 CLI，因为 pnpm 11 忽略 `npm_config_*`，且 CLI `--no-frozen-lockfile` 会压过 `PNPM_CONFIG_FROZEN_LOCKFILE`。`apply-plus.sh` 经 `PNPM_CONFIG_*` 拼写传 registry、store 目录与 release age，并容忍 lockfile 双态：`/opt/profile-lockfile/pnpm-lock.yaml` 存在时 fetch 加 frozen-offline，不存在时在线 install。Dockerfile 不再必需 `profile-lockfile/` context 目录，故 DataOps 脚本可停止生成它而不破坏镜像构建。

宿主 release 构建器自 2026-12-13 宿主热修收编：`--tag` 默认取 `downstream/upstream.lock.json` tag（当其解析到 `--base`），否则仅当 `dsh-v<runtime.version>` 匹配时用之，否则裸 commit fetch；构建跑 `apply --edition` 再 `dsh-plus-build --post-apply`，后者复用 `build:official` 产物（`.dataops-official-build.json`、`apps/cli/lib/bin.js`、`.dsh-build/client-build-environment.json`）跳过重复 install/build，同时仍跑 release 链接完整性闸。

## 曾考虑的替代

保留 republish 层并在 install 后重对齐 official 版本被否：它为每个被打补丁的 official 包安装第二份 registry 副本，且需 `servedVersions` 探测加一趟重对齐 install。在 post-apply 脚本里恢复 edition bundles 被否，因为 edition 列表属于 apply 已拥有的投影。仅靠 `PNPM_CONFIG_FROZEN_LOCKFILE` 环境被否，因为 CLI `--no-frozen-lockfile` 压过它；旗标走 CLI 是 pnpm 11 唯一认的形式。必需宿主 `profile-lockfile/` context 目录被否，因为它把镜像构建耦合到正被移除的 DataOps 脚本步骤；lockfile 改为可选，install 回退在线。

## 后果

实测宿主流（plus-201 构建日志）跑三次 install——pre-install、profile install、source install——加一次 post-apply 复用跳过 `dsh-plus-build` 的重复 install/build，从约四到五次降下来。镜像跑三次（source-deps frozen install、apply source install、apply profile install）。降到两次尚未达成：`canResolveWithoutPreinstall` 为 false，因为 `semver`/`yaml` 是 range 而非 exact pin 且不在盘，故 pre-install 仍触发；`writeProfileComposition` 在 pre-install 后改依赖，故第二次 profile install 仍触发。把 composition 前移到 pre-install 之前并预解析 range 依赖是剩余一步，随 install-merge rebase 落地。profile-lockfile 消费口径＝edition 投影减去源码链接的 `@deepseek-ai/*` official，pnpmfile 剥离 official 边；lockfile 生成器必须产出同一集合，否则 frozen install 以 `ERR_PNPM_OUTDATED_LOCKFILE` 拒绝。发行版版本 bump 到 `0.2.9-alpha.280`。

退役还要求发布前置闸从本地 packs 解析未发候选。`registry-boot-smoke.mjs --packs` 把候选声明重指向 `file:` tarball，且重指向须落在 profile install 解析依赖之前而非之后：post-install 重指向救不了已以 `ERR_PNPM_NO_MATCHING_VERSION` 失败的安装。故 `installProfilePackages` 在 install 路径内、`installWithRegistryFallback` 之前重指向（当 `DSH_PLUS_PACKS_DIR` 指定 packs 目录）。`repointCandidatesToPacks` 覆盖两形态——`pnpm-workspace.yaml` 的 `npm:<name>@...` 别名 override 与 `package.json` 的 plain `<name>: <version>` 依赖——plain 依赖仅当版本精确匹配某 packed 候选时重指向，已发布候选不动。`dsh-plus install` CLI 命令走 apply 路径（`ensureProfile` 投影 manifest 后 `runApply`），非 `installProfilePackages`，故 `applySelectedPatches` 与 `prepareSelection` pre-install 经 `repointProfilePacks` 在其 profile install 前调同一 `repointCandidatesToPacks`；否则 `ensureProfile` 加的 carrier launcher pin 从 registry 解析、未发 distribution 以 `NO_MATCHING_VERSION` 失败。闸的 carrier-root 探针跟随 launch-token 交换：`GET /?token=<launch>` 答 303 See Other（`location: ./`、`Set-Cookie: dsh-auth-...`），故 `carrierRootCode` 以 `curl -L`＋cookie jar 读鉴权后 root；裸请求停在 303 会把健康 carrier 误判为失败，而真 403/500/401 仍红。

本 note 部分取代[registry install 调和](2026-12-13-plus-registry-install-reconciliation.zh.md)与[build/deploy 脚本调和](2026-12-06-build-deploy-cli-and-docs-reconciliation.zh.md)：它们记录的 republish 别名重对齐（`alignOfficialVersions`、`realignedOverride`）与 republish 发布脚本在此退役。它们仍有效的决策——`alignReplacedPackageNames` 的 typert owner 一致、reviewed 依赖表拼出每个被挂载 bundle、registry/publish/bump 调和——在那些 note 中保持活跃。

分支三次 rebase 到前进的 master，每次调和一个并发的发布闸 PR：#932 的 serial-heavy 4G/rescue-6G 准入逐字节保全；#928 的 `sync-latest-tags.mjs` 在 republish 打包模块退役后失去 `PATCHED_WORKSPACES` import，故 `repairedOfficialNames` 改从 patchSet `dsh-source` 条目的 `target.packages` 派生 patched-official 名（退役后唯一权威源），保全 plus-line 与 patched-official 两 population 及 bundle 冻结例外；#929 的 `publish-plus.mjs` boot-smoke evidence 前置守卫与 `syncLatestTags` 后置守卫、及其镜像 `stage-gates.mjs` 分层，与可选 profile-lockfile Dockerfile 并存保全。`publish-patched-official.mjs` 的退役以删除解决 modify/delete 冲突。

部署 provenance（alpha.280）：在服 personal mirror plus-203 由本地 dist staging tarball（sha256 cae76b6a…）建，而 registry 已发 distribution 为 sha256 7d17b956…。解包 `diff -r` 证运行时 payload——`lib/index.js`、`lib/apply-*.js`、`lib/bin.js` 与全部 `patches/*.patch`——逐字节一致；差异仅 publish-time 元数据：registry tarball 带生成的 `profile-lockfile/` 目录及其 `files` 白名单项、`devDependencies` workspace 范围被 rewrite 为具体版本、`lib/types` 残留陈旧 `official-closure.generated.d.ts/.js`（源已退役但 pack 前未清类型输出）。据此运行时等价证，部署保留 plus-203 不做第二次生产重启（一次批次一次重启）。`buildPlusBundle` 在 `tsc -b` 重建前移除 `lib/types`，`verifyPackedTarball` 拒绝任何打包的 `official-closure.generated.*` 输出（#931 tombstone），故已发 tarball 只带当前源的 emit。剩余 follow-up 债：下一 personal mirror 对齐 registry distribution 使其 profile 带 `profile-lockfile`。
