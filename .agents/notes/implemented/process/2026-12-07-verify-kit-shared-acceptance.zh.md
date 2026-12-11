# Agent Note: 共享 verify-kit 统一 UI 验收

Status: implemented

[English](2026-12-07-verify-kit-shared-acceptance.md) | 中文

## Problem

每个 worker 都从零写验收脚本：登录与 launch-token 交换、靶机 boot、截图、上传逐任务重复实现。`tests/` 下约五十个 ad-hoc 脚本带 Playwright import、明文门户密码、硬编码载体端口（3000/8080/19999）；门户→`/ai/dsh` iframe 走法与知识库/技能导航重复数十次。没有任何机制强制复用，于是每轮都重新踩同样的载体坑与传闻（launch-token 生命周期、TUN 下 `localhost` 解析 `::1`、onboarding 弹窗遮挡截图）。

## Decision

`scripts/deploy/verify-kit/` 是单一逻辑源，声明为 private 仓级工具包 `@sparkelf/dsh-verify-kit`，不在 pnpm workspace 内：不发布、不是 runtime 能力。`fixtures.mjs` 在 ego-browser 之上提供 Playwright 式 `test.extend` 语义，worker/test 双 scope，auto worker 级 `auth` fixture 使每轮只登录一次并复用会话。`ego-login.mjs` 拥有凭据路径，每个模式都以已鉴权根路径探针（HTTP 200；登录墙答 401）验证并按序各试一次：storageState 复用、`waitUntil: 'commit'` 的 launch-token 交换、cookie jar 注入、开放靶机。:3091 harness 实测：launch token 在 ready 探针之后仍可用并完成浏览器鉴权，而 cookie jar 注入对 IP 主机导航无法建立鉴权；token 路径是可靠路径。门户登录读两行式 `docs/.local` 凭据文件且凭据绝不打印。ego 隐私守卫禁 CDP cookie 读取，storageState 导出为尽力而为，会话复用依托 ego 浏览器 profile 的持久化。`ego-page.mjs` 拥有弹窗 acknowledge、backdrop/inert 清理、后台程序化点击兜底、上限一次的重试。`flows.mjs` 拥有全部重复流，载体 URL/端口全参数化，含批次验收走线：clear-overlays、wait-app-ready、expand-sidebar-group、read-session-rows、run-schedule-now、read-skill-icon-state、open-skills-bundled、set-theme-preference。`shot.mjs` 截 desktop 1440×900、mobile 390×844 与 full-page（ego 无 `setViewportSize`，视口走 CDP device metrics），经 `dsh-upload-screenshot` 上传并 sha256 回读（HTTPS raw，git 对象兜底）。`boot-target.mjs` 封装 `dsh-verify-3091` 并继承其 teardown trap；`run-ego.mjs` 从 WSL 编排，ego 经 `file://wsl.localhost/...` UNC 直接 import 仓内 kit（已实测），不存在 Windows 侧逻辑副本。`--prepare-only`/`--collect` 支持 WSL interop 故障时已批准的 cua `launch_app` 通道；浏览器载体仍是 ego-browser。

`verify-verify-kit-usage` 门禁复用 baseline-inventory 机制：拒绝 `tests/` 与 `scripts/` 下新增的 Playwright 载体 import、浏览器 launch、密码字面量 fill、`goto` token 交换，豁免 kit 与 CI-only Playwright 套件。基线即退役清单（[MIGRATION.md](../../../../scripts/deploy/verify-kit/MIGRATION.md)）；迁移一个脚本即删除其条目。`box-verify`、`box-retry`、`dev3000-verify`、`dataops-preview/workbench-login` 已迁移为 kit 任务。余量清单已退役：39 个无断言探针与 8 个批次验收脚本删除，逐条理由记入 MIGRATION.md（owner spec 已覆盖，或属 dataops 且绑定演示种子数据的验收）；`check-skill-center-panel` 转为 kit 任务，经 `verify:skill-center-panel` 调用。基线已清空，明文门户密码从 HEAD 清除。ops 侧 `/root/.dsh/verify-lib/` 是一行 re-export 转调 shim（PR 合入 master 前用 `DSH_VERIFY_KIT_DIR` 覆盖解析）。

## Alternatives considered

**放 `packages/plus/`。** 该组拥有发布型 runtime 能力插件并组合进 profile；kit 是部署/验收 procedure，且 `scripts/deploy/` 已持有其封装的受管 `dsh-verify-3091` 与 `dsh-upload-screenshot`。workspace 包还会把测试工具拉进发布机。

**直接用 Playwright 的 `test.extend`。** 用户已退役本地浏览器工作的 Playwright；载体是 ego-browser。fixture 运行器仿其语义（scope、`use()` teardown、auto fixture）而不引入依赖。

**在 Windows 侧暂存 kit 逻辑副本。** 仓内 UNC import 已实测可用；暂存副本会成为可漂移的第二逻辑源。

**逻辑留 ops、仓内放受管副本。** 单一逻辑源指令禁止双份；仓内拥有逻辑、ops shim 转调，与门禁豁免边界一致。

## Consequences

`tests/` 与 `scripts/` 的验收经 `run-ego.mjs`/`boot-target` 运行；新增自写登录/boot/截图代码在共享 hygiene 聚合中红灯。存量清单已全部退役：基线为空，任何重新出现的发现都是门禁拒绝的新代码。载体 URL/端口处处参数化。视口控制走 CDP，cookie 读取仍被 ego 禁止，storageState 文件可能带 `profilePersisted: true` 而非导出 cookies。ops shim 在 kit 合入 master 前带 `DSH_VERIFY_KIT_DIR` 指引 fail-loud。

## Rollback

删除门禁注册与基线，从 git 史恢复被迁移脚本，删除 `scripts/deploy/verify-kit/` 与 ops shim，去掉 AGENTS.md 规则。验收回到逐 worker 自写脚本——即被批评的状态；本文记录的载体坑将逐任务重新踩一遍。
