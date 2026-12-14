# Agent Note: 万相 vendor 资产以独立托管包交付

Status: implemented

[English](2026-12-14-vendor-assets-standalone-line.md) | 中文

## 问题

工作区镜像 base 层把 pinned 万相前端库预置进 `/opt/dataops/vendor`，DataOps 宿主部署以 `docker create`＋`docker cp` 从该镜像提取填充 `$DATAOPS_HOME/vendor`（`deploy/source/lib/common.sh` 的 `sync_vendor_assets`）。宿主静态资产因此依赖构建、交付、加载一张数 GB 的工作区镜像，且 pins 活在一份逐字节重复于 plus 构建上下文与 dataops `infra/docker-workspace` 的预置脚本里。用户方向（已批）：「应该拆出来，单独做一个托管资源的构建线；从镜像再拷出来没有这种做法」。

## 决定

资产以 `@sparkelf/dsh-vendor-assets` 交付（`assets/vendor-assets/`，pnpm workspace 之外，零依赖，无运行期代码）：提交的 pinned 字节在 `vendor/` 下，`vendor/manifest.json` 沿用核心预置 schema 并追加 `provenance` 段（来源 registry、tarball URL、`dist.integrity`、`fetchedAt`），`THIRD_PARTY_NOTICES.md` 承载上游许可全文。发布 files 白名单精确为 `vendor/`、`README.md`、`README.zh.md`、`README.i18n.yaml`、`THIRD_PARTY_NOTICES.md`（npm 自动附带 README 族配对记录，cockpit 载体已发布 tarball 同款）；消费方提取文件，不 import 本包。cockpit 技能包提交 vendor 字节的形态是此载体的先例，保持不动。

pins 与预置/校验合同单一源在 [provision-vendor-assets.mjs](../../../../assets/vendor-assets/scripts/provision-vendor-assets.mjs)。`verify-vendor-assets-line` 门断言字节与 manifest/pins 一致、provenance 与许可声明覆盖、白名单精确且零依赖；核心行为合同（白名单选择、版本目录布局、权限、manifest 原子写、树自校验）在 [provision-vendor-assets.spec.ts](../../../../scripts/provision-vendor-assets.spec.ts) 测试。工作区镜像不携带 vendor 生产：base 层 `vendor-assets` stage、上下文预置副本与 `verify-workspace-image` vendor 断言均已退役，`check-parity.sh` 把预置脚本登记进 `absent_expectations` 防止其重回镜像。

构建线是独立 `release:assets` 命令（[publish-assets.mjs](../../../../scripts/release/publish-assets.mjs)）：资产线门、pack、tarball 内容门（白名单、必需文件、manifest 一致、解包树逐文件 sha256 复核、无 `workspace:` 协议）、publish、registry readback（versions、dist-tag、下载 tarball 逐字节比对）、npmmirror sync。资产节奏独立于 Plus 发行（pins 不变不发），且 release-wave 的成员派生覆盖插件、plus 成员与 distribution，不覆盖 payload 包。

DataOps 宿主 sync 从包提取：离线用部署包随带的 `npm pack` tarball（`--vendor-assets-tar`），在线执行 `npm pack @sparkelf/dsh-vendor-assets@<VENDOR_ASSETS_VERSION pin>`；落位前逐文件按 manifest 校验，版本目录/`manifest.json.prev` 回滚合同不变。镜像提取（`docker create`＋`docker cp`）作为 sync 来源退役，工作区镜像不再预置 `/opt/dataops/vendor`：资产包是宿主资产的唯一来源，宿主获取静态资产不再需要工作区镜像，离线交付携带约 0.9 MB tarball（vendor 字节 2.4 MB）。

## 备选与否决

**release-wave 内加 assets 波。** 否决：把资产发布耦合进 Plus 发行指挥器，其成员派生不覆盖 payload 包，且改动在途 dist 发布链正在跑的面。

**在资产线变更内退役上下文预置脚本。** 否决：退役移除 base 层生产并改动 base Dockerfile，会触发镜像重建；退役随镜像批执行，使资产线变更不触发镜像重建。

**pins 在镜像预置脚本里保留重复份。** 否决：双源会漂移；单一核心脚本＋包门给出单一源，镜像完全不携带预置脚本。

**pack 时预置而非提交字节。** 否决：提交字节使 tarball 离线可复现、git 里可审，正是 cockpit 技能 vendor 已用的形态。

## 后果

宿主资产同步与工作区镜像解耦：离线交付携带约 0.9 MB tarball（vendor 字节 2.4 MB），pins 单一源，不再保留重复预置路径——镜像不携带 vendor 资产，`check-parity.sh` 的 `absent_expectations` 守卫已退役预置脚本不得重回。资产节奏独立于 Plus 发行（pins 不变不发），release-wave 成员派生覆盖插件、plus 成员与 distribution，不覆盖 payload 包。镜像构建上下文的 mirrored 文件须两仓同批改动：`profile-defaults/plugin-pins.json` 是 `check-parity` mirrored 文件，pin 抬升（如 cockpit 0.1.2）须同时落 plus 上下文与 dataops `infra/docker-workspace`；单边抬升会使 parity 门漂移直到另一仓补齐（managed 0.4.12 / data-insight 0.1.8 抬升曾出现该窗口，教训在案）。

## 相关

- Agent Note [cockpit-3d-generator 技能载体](../feature/2026-12-12-cockpit-3d-generator-skill-carrier.zh.md)——提交 vendor 字节的载体先例。
- [包 README](../../../../assets/vendor-assets/README.zh.md)——内容、pins、刷新/发布、宿主提取合同。
- [升级指南](../../../../docs/upgrade-guide/v0.3.0-rc.1/vendor-assets-sync-source/guide.zh.md)——sync 来源变更的部署运维迁移。
