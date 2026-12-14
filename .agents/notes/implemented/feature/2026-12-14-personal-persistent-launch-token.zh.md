# Agent Note：个人版支持跨重启持久化启动 Token（保留完整宿主鉴权）

Status: implemented

[English](2026-12-14-personal-persistent-launch-token.md) | 中文

## Problem

官方 `@deepseek-ai/dsh-host-authentication-token` 默认 Cookie 有效期为 30 天（`cookieMaxAgeDays: 30`），且每次进程启动都在内存 `PROCESS_LAUNCH_TOKENS` 中重新生成随机启动 Token。这种默认适合多用户或共享环境，但对于本机个人版 Plus 实例（`dsh plus --edition personal`），一旦跨重启、版本切换或浏览器 Cookie 失效，用户每次都要重新翻日志查新的 `?token=...` URL，严重影响使用体验。

## Decision

1. **在 `@deepseek-ai/dsh-host-authentication-token` 增加可选 `launchTokenMode`：** 在 `Config` 新增 `launchTokenMode?: 'ephemeral' | 'persistent'`（默认 `'ephemeral'`）。`'ephemeral'` 完全保持既有每次启动轮换行为；`'persistent'` 时，`BrowserAuth.create` 与签名密钥同构地在 `credentials`（`$DSH_HOME/.credentials.yaml`，`0600` 权限）下原子读写 256 位随机 base64url 记录 `credentialKey('host-authentication-token', 'launch-token')`，跨重启与重载复用同一启动 Token；损坏记录显式失败不静默覆盖，删除该记录即可触发轮换。
2. **在 `@sparkelf/dsh-plus` 按 edition 作用域种入配置：** 仅在 `dshPlus.editions.personal` 声明 `authenticationToken: { cookieMaxAgeDays: 36500, launchTokenMode: 'persistent' }`（`team`、`intranet-team`、`police` 保持官方默认）。`ensureProfile` 与 `runApply` 调用 `seedEditionAuthenticationToken`，在 `<profile>/cordis.patch.yml` 尚无 `authentication-token` 条目时写入配置，保留用户自定义覆盖及现有 `!!js` 标签；同时在 `packages/bundle/plus/patches/host-authentication-token-persistent-launch-token.patch` 与 `dshPlus.patchSet` 中携带该官方包补丁。

## Alternatives considered

**针对回环请求直接取消浏览器认证。** 上游已移除 `browserAuthentication: disabled` 开关，且本机回环免鉴权会使同机其他进程或同站（`same-site`）`localhost` 页面无需凭据直接调用宿主文件与 Shell API。将启动 Token 持久化于仅宿主可读的 `0600` `.credentials.yaml`，既保持原有认证边界，又能固定可书签复用的登录入口。

**直接在共享 `packages/bundle/plus/cordis.patch.yml` 全局开启。** 共享补丁层会作用于所有 edition（包括 `team`、`intranet-team` 与 `police`）。将默认配置限定到 `dshPlus.editions.personal` 可让团队与公安版继续保持每进程临时 Token，而个人版开箱即用固定长效 Token。

## Consequences

个人版在重启、Cordis 重载及发布目录切换后始终复用同一条 `?token=...` 网址，并完整保留 Host/Origin 信任围栏与 `.credentials.yaml` 的属主权限隔离；服务端签名有效期延伸至 100 年（`cookieMaxAgeDays: 36500`），浏览器侧仍受 Chromium 400 天 Cookie 上限约束，但重新打开同一固定书签即可无感续签。其他 edition 若需同等行为可通过用户层 `cordis.patch.yml` 显式配置。

## Verification

- `packages/host/authentication-token/tests/browser-auth.host.spec.ts` 与 `loader.host.spec.ts` 验证跨 `Context`/`Loader` 完整重启后的 Token 一致性、36500 天 Cookie 签发、删除记录后轮换以及坏记录显式报错。
- `packages/bundle/plus/tests/persistent-auth-edition.spec.ts` 覆盖 `personal` 与 `team`/`intranet-team`/`police` 差异、非法配置拒收、向空文件/`[]`/注释/`!!js` 配置层种入、用户覆盖保留、`capabilityPatchLayer` 共存及 `patchSet` 声明。
- 运行 `pnpm run verify-config-catalog`、`pnpm run verify-translation-pairing` 与 `pnpm exec tsx scripts/verify-plus-governance.ts` 验证目录文档、双语配对与 Plus 治理不变量。
