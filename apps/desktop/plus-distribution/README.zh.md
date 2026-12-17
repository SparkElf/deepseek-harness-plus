---
description: "构建、品牌化、签名并发布 DSH Plus 桌面安装包，使用自托管 stable 更新 feed，未签名构建明示为 dev 渠道。"
---

# DSH Plus 桌面分发

[English](README.md) | 中文

## 摘要

DSH Plus 桌面端把官方 Electron 壳以 Plus 品牌重新打包，并配自托管 stable 更新 feed。未签名构建是 dev 渠道，不带 feed。签名证书由运营者自购；此路径不复用官方签名资产、官方 COS 上传或官方下载 origin。

## 目录

- [品牌化](#branding)
- [构建 dev 安装包](#dev-installer)
- [签名与公证](#signing)
- [自托管 stable 更新 feed](#feed)
- [强制更新策略](#policy)
- [已知限制](#limitations)

<a id="branding"></a>

## 品牌化

`DSH_DESKTOP_BRAND=plus` 选择 `branding/plus/brand.json`：产品名 `DSH Plus`、产物前缀 `dsh-plus`、协议显示名、原创应用/托盘/安装器图稿、全部八种安装器语言的文案覆盖、欢迎页字标与 macOS 麦克风用途文案。`DSH_DESKTOP_BRAND=wanxiang` 选择 `branding/wanxiang/brand.json`，提供万相团队品牌：产品名 `万相`、产物前缀 `wanxiang`、同样的协议与安装器面，以及取自 DataOps `logo-mark.svg` 的蓝色魔方图稿。打包清单记录 `dshDesktopBrand`，壳在全部运行时词典中替换官方产品名。栅格资产是 `pnpm run render:plus-brand` 与 `pnpm run render:wanxiang-brand` 的提交产物；Plus 字标路径取自仓库自带的 Montserrat Medium（SIL OFL），万相字标路径由 Noto Sans CJK SC Bold（SIL OFL）转曲。应用标识符仍是显式的 `DSH_DESKTOP_APP_ID` 配置；Plus 模板使用 `com.sparkelf.dsh-plus`。遵循 [BRAND_GUIDELINES.md](../../../BRAND_GUIDELINES.zh.md)：允许 DSH 缩写，不允许官方鲸鱼图稿与完整商标。`dsh://` scheme、`Software\DeepSeekHarness\Command` 注册表键、开发启动器与原生 C++ 重启横幅标题保留官方值。账号 Sign in 保持禁用，因为官方账号服务未接通。

<a id="dev-installer"></a>

## 构建 dev 安装包

未签名 Windows 构建不需要签名凭据，也不需要下载 origin。在仓库根目录完成 `pnpm install` 与 `pnpm run build` 后：

```sh
DSH_DESKTOP_BRAND=plus DSH_DESKTOP_APP_ID=com.sparkelf.dsh-plus \
DSH_DESKTOP_AUTO_UPDATE_ENV=plus DSH_DESKTOP_UPDATE_CHANNEL=develop \
pnpm --dir apps/desktop run package:win:x64:unsigned
```

产物落在 `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/`，带 `-unsigned` 后缀与 `develop` 渠道标记；`publish` 为 null，安装的 dev 构建不检查任何 feed。手动工作流 [Package Plus Desktop](../../../.github/workflows/plus-desktop-package.yml) 在 `windows-latest` 上执行同一构建并把安装包保留为 artifact。未签名安装包会触发 SmartScreen 与 Gatekeeper 警告；只能作为明确标注的 dev 构建分发。

<a id="signing"></a>

## 签名与公证

Windows 发布签名使用现有 SafeNet 兼容 token 接缝：`.env.windows` 或机器预设 `secrets/windows-signing.env` 中的 `DSH_DESKTOP_WINDOWS_CER_FILE`（公开叶子证书）、`DSH_DESKTOP_WINDOWS_SIGNTOOL`、`DSH_DESKTOP_WINDOWS_KEY_CONTAINER`、`DSH_DESKTOP_WINDOWS_TOKEN_PIN`。购买 EV token 或 SafeNet 兼容云 HSM 证书；OV `.pfx` 走 electron-builder `CSC_LINK` 路径不受支持。macOS 需要 Apple Developer Program 会员（99 美元/年）与 Developer ID Application 证书：设置 `DSH_DESKTOP_MACOS_SIGNING_IDENTITY`（不带 `Developer ID Application:` 前缀）、`DSH_DESKTOP_MACOS_TEAM_ID`、`CSC_LINK`（`.p12` 导出）、`CSC_KEY_PASSWORD`，以及恰好一种公证策略（App Store Connect API key、应用专用密码或 keychain profile）。Plus 工作流中的签名 CI job 是模板：需要自托管 runner 标签 `plus-win-sign` 与保存签名文件行的 `PLUS_WINDOWS_SIGNING_ENV` secret。绝不把未签名或 ad-hoc 签名构建当作发布版。

<a id="feed"></a>

## 自托管 stable 更新 feed

用 `DSH_DESKTOP_AUTO_UPDATE_ENV=plus` 与 `DOWNLOAD_PLUS_ORIGIN=https://<你的域名>` 选择 plus 部署；官方 `deepseek.com` 域名被拒绝，且只发布 `stable` 渠道。打包签名 stable 构建后暂存：

```sh
pnpm --dir apps/desktop run stage:plus-feed win-x64 --output /srv/dsh-plus-feed
```

脚本校验完成记录、更新元数据版本、每个产物的体积与 base64 SHA-512，要求差量下载所需的 blockmap，写出 `dsh-desk/feeds/<target>/stable.yml`（或 `stable-mac.yml`）并把载荷 URL 重写为 `<origin>/dsh-desk/bin/<target>/stable/<文件>`，二进制与 blockmap 并列存放，另写官网链接用的固定名 `desktop/dsh-plus-latest-<os>-<arch>` 安装包与 `plus-feed-manifest.json`。重复暂存相同字节是幂等的；替换已发布字节会失败。把输出目录以 HTTPS 服务于 origin 根路径；打包的更新器读取 `<origin>/dsh-desk/feeds/<target>/stable.yml`。最小 nginx 形态：

```nginx
server {
  listen 443 ssl;
  server_name desktop-updates.example.com;
  root /srv/dsh-plus-feed;
  location ~ \.yml$ { default_type application/yaml; }
  location / { default_type application/octet-stream; }
}
```

Caddy 用 `file_server` 服务同一目录，并为 `*.yml` 加 `Content-Type: application/yaml` 头。保持已发布对象不可变，并在到期前轮换 origin 证书；已安装客户端保留打包时嵌入的 origin。

<a id="policy"></a>

## 强制更新策略

`DSH_DESKTOP_MANDATORY_UPDATE_PLUS_ORIGIN` 可选地把强制更新策略指向自托管 HTTPS 服务，请求为匿名。缺省或为空即禁用策略：打包清单不写 `dshMandatoryUpdatePolicy`。官方 DeepSeek origin 被拒绝，plus 构建不接受 `allowedAuthOrigins`。共享的轮询与兜底页选项仍在 `DSH_DESKTOP_MANDATORY_UPDATE_CONFIG`。

<a id="limitations"></a>

## 已知限制

内置运行时按绑定版本从 npm 安装官方 `@deepseek-ai/dsh` 包集；Plus profile 未接入，因此壳交付官方运行时加 Plus 品牌与渠道。Linux 不是发布目标。macOS 打包需要 macOS 主机与上述签名凭据。原生 C++ 重启横幅标题与卸载报告文件名保留官方文本。官方 retain/publish/EdgeOne 链是 COS 专用，plus 部署不使用。
