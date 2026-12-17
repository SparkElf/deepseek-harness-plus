# Agent Note: 桌面 Plus 品牌化与自托管更新部署

Status: implemented

[English](2026-12-10-desktop-plus-distribution.md) | 中文

## Problem

官方桌面壳用 DeepSeek 的 EV 硬件令牌签名，经腾讯 COS 发布到 `https://download.deepseek.com`，并端到端携带官方产品身份。Plus 无法复用其中任何一项：签名资产与下载 origin 是官方生产基础设施，品牌指南禁止把官方鲸鱼图稿或完整商标作为 Plus 产品发行。因此 Plus 分发需要自己的身份、更新 origin 与发布路径，同时壳的打包、更新器与安装器机制仍值得复用。

## Decision

Plus 分发是官方壳之上的附加层，完全由打包配置选择。

`DSH_DESKTOP_BRAND=plus` 加载 `apps/desktop/branding/plus/brand.json`：一个经校验的预设，声明产品名（`DSH Plus`）、产物前缀（`dsh-plus`）、协议显示名、麦克风用途文案、原创应用/托盘/安装器图稿、欢迎页字标，以及按安装器语言的文案覆盖。`DSH_DESKTOP_BRAND=wanxiang` 加载 `apps/desktop/branding/wanxiang/brand.json`，提供万相团队品牌（产品名 `万相`、产物前缀 `wanxiang`、取自 DataOps logo mark 的蓝色魔方图稿）。`scripts/desktop-brand.mjs` 解析已发布预设，对未知预设、缺失资产、官方 locale 不存在的覆盖键一律响亮失败。builder 配置、macOS 产物通道、打包运行时冒烟、CI 保留与构建版本号发现都从预设派生产品拥有的名称；打包清单记录 `dshDesktopBrand`，`brandDesktopLocale` 在运行时词典中替换官方产品名。不设置时每个面保持官方行为。

`DSH_DESKTOP_AUTO_UPDATE_ENV=plus` 在 test 与 production 之外新增第三种更新部署：`DOWNLOAD_PLUS_ORIGIN` 为必填 HTTPS origin，拒绝官方 `deepseek.com` 域名，仅发布 stable 渠道，`resolveDesktopUploadConfig` 拒绝 COS 上传并指明 `scripts/stage-plus-feed.ts`。暂存脚本校验完成记录、元数据版本、产物体积与 base64 SHA-512，要求 blockmap，把载荷 URL 重写为自托管 origin，暂存固定名最新安装包，并拒绝替换已发布字节。运营者把暂存目录作为静态文件服务；不附带 feed 服务端代码。plus 构建的强制更新策略可选：`DSH_DESKTOP_MANDATORY_UPDATE_PLUS_ORIGIN` 选择自托管匿名策略服务，缺省则清单不写 `dshMandatoryUpdatePolicy`，运行时读作禁用。

未签名构建仍是 dev 渠道：无签名凭据、无 feed、`-unsigned` 产物后缀，Plus CI 模板嵌入 `develop` 渠道标记。签名 CI job 是模板，以自托管 runner 标签与运营者 secret 为门槛；证书仍是运营者通过现有签名环境接缝自购。

## Alternatives considered

就地替换官方身份每个文件改动更小，但摧毁壳复用：官方打包测试全部断言官方名称，未来基座同步会在每个品牌字符串上与 fork 冲突。预设让官方默认逐字节不变，把 Plus 身份收敛到一个目录加名称派生接缝。

把 `production.fixedOrigin` 改成环境变量复用了 production 部署，却悄悄改变 `production` 对所有既有消费者与测试的含义，并把官方 COS/EdgeOne 发布链挂在一个它无法上传的自托管 origin 上。独立部署保持官方链完整，并在不适用处响亮失败。

feed 服务端实现（动态 latest 解析、灰度比例、鉴权）重复了静态托管加 electron-updater generic provider 已有的能力。暂存脚本只拥有校验与布局；托管、TLS 与缓存策略归运营者。

## Consequences

Plus 发布获得自托管、不可变、校验和验证的 stable feed 与完整 Plus 身份，且不触碰官方 test/production 行为。官方 origin 守卫只存在于 plus 部署与 plus 策略分支；test 与 production 为上游兼容保留官方语义。

Windows 签名接缝仍是 SafeNet token 专用：OV `.pfx` 走 electron-builder `CSC_LINK` 路径不受支持，需要后续签名器。内置运行时仍按绑定版本从 npm 安装官方 `@deepseek-ai/dsh` 包集；Plus profile 接入是独立工作。原生 C++ 重启横幅标题、卸载报告文件名、`Software\DeepSeekHarness\Command` 注册表键、`dsh://` scheme 与开发启动器保留官方值。账号 Sign in 保持禁用。

这些改动以 fork 提交存在于 `apps/desktop` 与 `apps/desktop-publisher`。`dshPlus.patchSet` 机制只覆盖 web profile 源码补丁，基座 re-fork 必须显式保全这两个目录的差异；升级指南与 [Plus 分发指南](../../../../apps/desktop/plus-distribution/README.zh.md)声明运营者面。

## Testing

Focused spec 覆盖 plus 部署解析与守卫（`apps/desktop-publisher/tests/desktop-auto-update-plus.spec.ts`）、品牌解析与品牌化 builder 输出（`apps/desktop/tests/desktop-brand.spec.ts`）、plus 策略选择与禁用（`apps/desktop/tests/desktop-policy-environment.spec.ts`）、运行时词典品牌化（`apps/desktop/tests/locale.spec.ts`）、feed 暂存校验/布局/幂等/不可变（`apps/desktop/tests/plus-feed-staging.spec.ts`）。Windows 安装包构建经手动 `Package Plus Desktop` 工作流执行；WSL 开发主机没有 Windows 打包工具链，安装包鉴定在 Windows runner 上完成。
