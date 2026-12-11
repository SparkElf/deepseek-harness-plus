# Agent Note: 优化 Vitest 原生路径解析、native/notices 缓存、mirror 底座复用与本地全仓 lint 护栏

Status: implemented

[English](2026-12-07-vitest-oxlint-native-mirror-optimizations.md) | 中文

## 问题

日常本地测试、Git 钩子、原生 addon 构建与 mirror 部署流程中存在多处不必要的重复开销，同时重型类型感知 lint 与并发编译叠加时会显著拉高宿主机内存与负载：

1. 仓库 8 份 Vitest 配置此前全部加载第三方插件 `vite-tsconfig-paths`，没有直接使用 Vite 8 内置的 `resolve.tsconfigPaths: true`，引入额外外部依赖与插件初始化开销。
2. [run-gates.spec.ts](../../../../scripts/run-gates.spec.ts) 中的两个脱离进程组采样测试硬编码等待 `runGate()` 的 2,000 ms 采样周期与 4,000 ms 升级延迟，仅这两个用例就占用约 20 秒。
3. [native/system/scripts/build.ts](../../../../native/system/scripts/build.ts) 在每次 `pnpm run test`、`pnpm run build` 或 `build:native-system` 时都会无条件重新调用 `cc` / `musl-gcc`，即使输入源码与产物均未变化。
4. [lefthook.yml](../../../../lefthook.yml) 中的 `pre-commit` `third-party notices (staged)` 在每次修改 `packages/*/*/src/**` 或 `apps/*/src/**` 时都会跑全量 Rolldown/Vite 浏览器依赖图构建（`render()`），即使未增删改任何导入导出、资源标签或清单也要耗时约 10–12 秒。
5. [dsh-plus-mirror](../../../../scripts/deploy/dsh-plus-mirror) 缺少同上游 tag 与同源补丁集之间的可校验底座复用；[serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) 则把非 staged 的全仓 `oxlint` 放进了 `--light`，且缺少 Rust 线程池上界与本地全仓 lint 保护。实测 `oxlint@1.96.0` 搭配 `tsrs@7.1.0-beta.tsrs5`（`tsrs --lint headless`）会起 11 个线程、占用 3.39 GiB（加 `oxlint` 合计 4.43 GiB）并挂死超时，而日常开发已有 `.oxlintrc.staged.json`、`tsrs` 增量类型检查与 GitHub PR CI 兜底。

## 决定

1. **全面切换至 Vite 8 原生 `resolve.tsconfigPaths: true`。** 八份 Vitest 配置移除 `vite-tsconfig-paths`，`package.json` 删掉 `vite-tsconfig-paths` 并重生成 `THIRD_PARTY_NOTICES.md`，同步更新 `tsconfig.base.json`、[development.zh.md](../../../../docs/development.zh.md) 与字数预算内的 [testing.zh.md](../../../../docs/testing.zh.md)。
2. **参数化 `runGate()` 采样与升级间隔。** [run-gates.ts](../../../../scripts/run-gates.ts) 导出可选参数 `RunGateTimings`（`sampleIntervalMs`、`escalationDelayMs`、`quiescenceTimeoutMs`），生产默认值不变；[run-gates.spec.ts](../../../../scripts/run-gates.spec.ts) 的两个采样用例传入亚秒级测试时序，显著缩短单测耗时。
3. **为原生系统产物构建增加基于内容 SHA-256 的缓存跳过。** [native/system/scripts/build.ts](../../../../native/system/scripts/build.ts) 在 `.release/native-stamps/` 原子写入包含构建脚本、`prebuilds.json`、C 源码、Node-API 头文件目录、编译器 `--version` 签名、编译参数与产物字节哈希的 stamp，命中时跳过编译，传入 `--force` 时强制重建。
4. **为 `third-party notices (staged)` 增加 `--staged` 快速跳过路径。** [gen-third-party-notices.ts](../../../../scripts/gen-third-party-notices.ts) 导出 `shouldRegenerateNoticesForStaged` 与 `hasNoticeEdgeInDiff`：当全部暂存变更均为 `packages/<group>/<pkg>/src/` 或 `apps/<app>/src/` 下的非删除修改/新增、且 `--unified=0` 暂存 diff 不含 `import`、`export`、`require`、`from '...'`、`@import`、资源标签或块注释边界变化时跳过 `render()`；`--check` 与 `gen-third-party-notices.spec.ts` 保持完整校验不变。
5. **增加经校验的 mirror 同底座复用、宿主机本地 lint 护栏与 `pre-push` `tsrs` 强制串行。** [dsh-plus-mirror](../../../../scripts/deploy/dsh-plus-mirror) 记录 `.dsh-mirror-base.json`（`tagCommit`、`nodeAbi`、`buildScriptSha256`、`patchSetSha256`、`baseSignature`），并支持 `--reuse-from <mirror>`（仅在底座指纹严格一致时克隆排除 `./profiles` 后的产物底座，继续完整跑 profile 创建、重链、补丁状态迁移、豁免与 shadow 修复，不一致则报错退出）；[dsh-wt-setup](../../../../scripts/deploy/dsh-wt-setup) 同时支持位置参数工作树路径。[serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) 默认锁定 `RAYON_NUM_THREADS`/`TOKIO_WORKER_THREADS` 为 4、将非 staged `oxlint` 从 `--light` 移至 `--heavy`、本地 lint 全禁（仅 `CI=true` 豁免；`DSH_ALLOW_LOCAL_LINT` 逃逸由 [lint 与编译器资源闸覆盖](2026-12-07-lint-tsc-resource-gate-coverage.zh.md) 决策移除），并默认拦截向 `typescript6`/`typescript7` 回退（需显式 `DSH_ALLOW_LOCAL_TS6=1`/`TS7=1`）。[dsh-lefthook-wrapper](../../../../scripts/deploy/dsh-lefthook-wrapper) 强制锁定 `DSH_TYPESCRIPT_COMPILER=tsrs` 并把 `pre-push` 类型检查串行纳入 `serial-heavy.sh --heavy`。

## 备选方案

- **立即升级 CI lint 至 `oxlint >= 1.92`（`tsrs-lint`）。** 已在 WSL2 上实测 `oxlint@1.96.0 + tsrs@7.1.0-beta.tsrs5` 后否决：`tsrs --lint headless` 启动 11 个线程、占用 3.39 GiB RSS（加 `oxlint` 合计 4.43 GiB），单测 `scripts/` 超时 30s、全仓超过 90s 仍挂起。仓库继续保持 `oxlint@1.81.0` + `oxlint-tsgolint@7.0.2001` 与 [verify-typescript-compiler.ts](../../../../scripts/verify-typescript-compiler.ts) 的版本护栏，留待后续稳定版本再评估。
- **直接从仓库 `lefthook.yml` 移除 `lint (staged)`。** 此处最初否决，因为 [oxlint-contract.spec.ts](../../../../scripts/oxlint-contract.spec.ts) 当时校验该钩子存在（`typeAware: false`，不加载 TypeScript 程序）；用户随后明令本地 lint 全禁，钩子已移除、契约 spec 改为断言其不存在（见 [lint 与编译器资源闸覆盖](2026-12-07-lint-tsc-resource-gate-coverage.zh.md)）。

## 后果

- Vitest 不再依赖或安装 `vite-tsconfig-paths`。
- 重复执行 `pnpm run build:native-system` 在输入与产物一致时直接命中缓存跳过 `cc`，`--force` 可强制重建。
- 大多数仅改动 `src/` 内部实现而不涉及依赖边或注释边界的提交可快速跳过浏览器全图解析。
- 使用 [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) 的多 worktree 宿主机可避免本地全仓 lint 意外抢占或卡死，同时保留 GitHub PR CI 全量门禁；同 tag / 同源补丁集的 mirror 构建可通过 `--reuse-from` 安全复用已构建底座。
