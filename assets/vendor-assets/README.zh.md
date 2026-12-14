# @sparkelf/dsh-vendor-assets

[English](README.md) | 中文

以单一 npm 包承载的万相静态 vendor 资产：团队版报告生成器引用的前端库 pinned 字节，附 sha256/SRI 清单与逐库 provenance。DataOps 宿主部署（`deploy/source` 的 `sync_vendor_assets`）把 `vendor/` 提取到 `$DATAOPS_HOME/vendor`；宿主 nginx 以 `/static/vendor/` 直出。本包不含运行期代码、零依赖；消费方提取文件，不 import 本包。

## 内容

- `vendor/<lib>@<ver>/`——不可变的白名单产物，每库一个带版本目录。
- `vendor/manifest.json`——`schemaVersion` 1、`baseUrl` `/static/vendor/`、逐文件 `bytes`/`sha256`/`integrity`（SRI，供在线态 `<script integrity=...>`），另带 `provenance` 段记录每库来源 registry、tarball URL、`dist.integrity`（sha512）与 `fetchedAt`。
- `THIRD_PARTY_NOTICES.md`——上游许可全文（上游包未随附许可文件时为其许可声明原文）。

## Pinned 库

| 库 | 版本 | 文件 |
| --- | --- | --- |
| echarts | 5.5.0 | `echarts.min.js` |
| marked | 12.0.2 | `marked.min.js` |
| katex | 0.16.10 | `katex.min.js`、`katex.min.css`、`fonts/*.woff2` subset |
| gsap | 3.12.5 | `gsap.min.js`、`ScrollTrigger.min.js` |
| three | 0.165.0 | `three.module.min.js`（ESM；以 `<script type="module">`＋importmap 引用） |

## 归属

pins 与预置/校验合同的单一源在 deepseek-harness-plus 仓的 `assets/vendor-assets/scripts/provision-vendor-assets.mjs`。工作区镜像构建上下文携带逐字节一致的派生副本（`images/workspace/context/provision-vendor-assets.mjs`）；`verify-vendor-assets-line` 门断言两处副本与 `inputs.lock.json` 摘要行一致，且提交的字节与 manifest、pins 一致。工作区镜像 base 层同时预置同一份资产，作为宿主 fallback。

## 刷新与发布

1. 改核心脚本的 `VENDOR_LIBS`，然后 `pnpm run release:assets:provision`（拉 pinned tarball，刷新 `vendor/`、带 provenance 的 manifest 与许可声明）。
2. `pnpm run release:assets:sync`（刷新工作区上下文副本与锁行；`--dataops <dir>` 同时同步 dataops `infra/docker-workspace` 副本）。
3. bump 本包 `package.json` 的 `version`。
4. `pnpm run release:assets`——内容门、pack、tarball 复核、publish、registry readback、npmmirror sync。`--dry-run` 停在 publish 前。

## 宿主提取合同

- 离线（内网）：部署包随带 pinned 包版本的 `npm pack` tarball；sync 从中提取 `package/vendor/`。在线：sync 对配置的 registry 执行 `npm pack @sparkelf/dsh-vendor-assets@<pinned 版本>`。
- sync 落位前逐文件按 manifest 校验（存在/size/sha256）；版本目录同盘 rename 落位，上一版清单留作 `manifest.json.prev` 供回滚，旧版本目录保留。
- nginx 以 `location ^~ /static/vendor/` 一年 immutable 缓存直出；`manifest.json` 单独 `no-cache`。目录权限保持 nginx worker 可穿越读（0755/0644）。