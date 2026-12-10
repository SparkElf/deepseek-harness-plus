---
kind: upgrade-guide
description: "桌面打包新增 Plus 品牌预设与 plus 更新部署；Plus 分发者配置自托管 feed，不再同步官方安装包。"
---

# 桌面 Plus 品牌化与自托管更新部署

[English](guide.md) | 中文

## 变更

桌面打包此前只输出官方身份（`DeepSeek Harness`、`deepseek-harness-*` 产物）和两种更新部署：`test`（运营者 origin 加 release ID）与 `production`（固定 `https://download.deepseek.com`，COS 上传）。Plus 分发者此前把官方安装包同步进 GitHub Releases。本版本新增 `DSH_DESKTOP_BRAND=plus`（产品名 `DSH Plus`、`dsh-plus-*` 产物、Plus 图稿与安装器文案）与 `DSH_DESKTOP_AUTO_UPDATE_ENV=plus`：必填自托管 `DOWNLOAD_PLUS_ORIGIN`、仅 stable 渠道、拒绝官方 `deepseek.com` origin、无 COS 上传。发布改由 `stage-plus-feed` 暂存已校验文件供静态托管。未签名构建仍是无 feed 的 dev 渠道。既有 test/production 行为不变。

## 迁移

1. Plus 发布在 `apps/desktop/.env.windows` 或 `.env.macos` 设置 `DSH_DESKTOP_BRAND=plus`、`DSH_DESKTOP_APP_ID=com.sparkelf.dsh-plus`、`DSH_DESKTOP_AUTO_UPDATE_ENV=plus`、`DOWNLOAD_PLUS_ORIGIN=https://<你的域名>`；可选设置 `DSH_DESKTOP_MANDATORY_UPDATE_PLUS_ORIGIN`（缺省即禁用策略）。
2. 打包签名 stable 构建，运行 `pnpm --dir apps/desktop run stage:plus-feed <target> --output <feed目录>`，把 `<feed目录>` 以 HTTPS 服务于 origin 根路径。
3. 确认：`<origin>/dsh-desk/feeds/<target>/stable.yml` 可达、其 `files[0].url` 可解析、暂存清单的 SHA-512 与所服务二进制一致。见 [Plus 分发](../../../../apps/desktop/plus-distribution/README.zh.md)。
