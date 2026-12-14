---
kind: upgrade-guide
description: "DataOps 宿主 vendor 同步改为提取 npm 包 @sparkelf/dsh-vendor-assets，工作区镜像不再携带 /opt/dataops/vendor。"
---

# DataOps vendor 同步提取 `@sparkelf/dsh-vendor-assets`，不再从工作区镜像拷贝

[English](guide.md) | 中文

## 变更

DataOps 源码部署（`deploy/source/install.sh` 与 `upgrade.sh`）此前以 `docker create`＋`docker cp` 从工作区镜像取出 `/opt/dataops/vendor` 填充 `$DATAOPS_HOME/vendor`。pinned 万相前端库（echarts、marked、katex、gsap、three）现以 npm 包 `@sparkelf/dsh-vendor-assets` 交付：不可变的 `vendor/<lib>@<ver>/` 字节＋`vendor/manifest.json`（bytes/sha256/SRI 与逐库 provenance）。`sync_vendor_assets` 从该包提取 `package/vendor/`——离线用部署包随带的 tarball，在线对配置的 registry 执行 `npm pack @sparkelf/dsh-vendor-assets@<pinned 版本>`——落位前逐文件按 manifest 校验。工作区镜像不再携带 vendor 资产：base 层 vendor-assets stage 与镜像内 /opt/dataops/vendor 已移除，资产包是唯一来源。nginx 合同不变：`location ^~ /static/vendor/` 一年 immutable 缓存、`manifest.json` 单独 `no-cache`、版本目录保留供 `manifest.json.prev` 回滚。源码部署的运维者会看到新的资产来源；离线场景多一个必需交付件。

## 迁移

1. 在线宿主：确认配置的 registry 以 `deploy/source/lib/common.sh` 的 `VENDOR_ASSETS_VERSION` 所钉版本服务 `@sparkelf/dsh-vendor-assets`（发布线会同步 npmmirror）。
2. 离线/内网宿主：在联网机器上 `npm pack @sparkelf/dsh-vendor-assets@<pinned 版本>` 产出 tarball，随部署包携带，并向 `install.sh`/`upgrade.sh` 传 `--vendor-assets-tar <路径>`。
3. 执行 install/upgrade。确认同步日志注明来源为资产包（无 `docker create`/`docker cp`），然后 `curl -s http://<host>/static/vendor/manifest.json` 返回清单且带 `Cache-Control: no-cache`，库文件 URL（如 `/static/vendor/echarts@5.5.0/echarts.min.js`）返回 200 且带 `immutable` 缓存。