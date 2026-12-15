# Agent Note: CI 基线三红收口——workspace 对齐与恢复 native pack 投影

Status: implemented

[English](2026-12-10-ci-baseline-three-reds-aligned.md) | 中文

## Problem

master 上三处 CI 检查为红，均非本轮引入。`pnpm run constraints` 报 746 错：[29 包收编](2026-12-10-monorepo-baseline-debts-aligned.zh.md)带入的 downstream 包仍以已发布版本钉住 workspace 成员，上游来源 manifest 带 `workspace:^` 范围与短 `files` 载荷，五个 Landlock manifest 的 GitHub 组织与公开源码主页不一致，`code-runtime-python` 在政策例外被移除后仍保留 private 元数据与独立版本线，`@sparkelf/dsh-plus` 的安装段持有实验性能力包。`native/system/test/release-packing.test.js` 两败，因为官方层重做用上游形态覆盖了 `pack-release.mjs`，丢掉了测试所描述的 workflow 身份校验与 repository 投影。dsh `Pack npm tarballs` job 拒绝 `@deepseek-ai/dsh-code-runtime-worker-thread`：`pnpm pack` 把它的 `workspace:^` 依赖展开成 caret 范围，而 `validatePackedManifest` 要求精确等于共享发布版本。

## Decision

配套官方基线仍是对齐权威，沿[基线债决策](2026-12-10-monorepo-baseline-debts-aligned.zh.md)；不为容纳债务放宽任何守卫。

- 每个 workspace 成员依赖范围对齐门禁要求的协议：dsh 家族 `workspace:*`，vendored 与 native 成员 `workspace:~`，其他成员用 workspace 形态。52 个 manifest 共 728 处范围转换；lockfile 离线再生，旧已发布版本副本替换为 workspace 链接。
- 九个 manifest 补齐规范发布载荷（运行时条目之外补 `lib/types/**/*.d.ts.map`、`lib/**/*.js.map`、`src`）。`code-runtime-python` 经 `packageFileExtras` 条目发布其 Python 源码，与其他 native 载荷同一机制。
- 五个 Landlock manifest 指向官方公开源码主页。`pack-release.mjs` 恢复 plus 打包机制：workflow 身份校验在删除任何 output 之前拒绝非法 `GITHUB_REPOSITORY`/`GITHUB_SERVER_URL`，repository URL 只投影进一次性 staging workspace（其 LICENSE 镜像仓库根），打包或 prepack 失败后 staging 即清理。源 manifest 从不改动。`native/system/docs/packaging.md` 恢复该段落。
- `code-runtime-python` 完成[门禁机械对齐](../process/2026-12-01-gate-machinery-mirror-alignment.zh.md)记录的 default-public 方向：其目录回到 `LEGACY_PREFIXED_EXPERIMENTAL_PACKAGE_DIRECTORIES`（该包仍带[命名决策](../../archived/architecture/2026-11-04-unprefixed-experimental-package-names.md)留给晋升时去除的前缀），manifest 取公开元数据与共享家族版本。它加入 dsh 发布集合；families spec 的期望列表增一项。README 的 private 表述双语同步。
- 实验隔离例外在 launcher 的 `OPTIONAL_BUNDLES` 之外增加一个声明式供给：Plus bundle capabilities 模块的 `OPTIONAL_CAPABILITY_PACKAGES` 列出仅在能力访谈选中时才挂载的实验包。门禁放行 `@sparkelf/dsh-plus` `dependencies` 与 `optionalDependencies` 中已声明的包——已安装但未挂载，与[可选 bundle 决策](../process/2026-09-15-shipped-optional-bundles.zh.md)拥有的 shipped-switched-off 同一法理——peer 边与未声明名仍拒。一条规格断言声明与访谈可挂载的每个实验包同步。
- `verify-plus-governance` 对 distribution 的官方依赖在接受精确版本之外接受 `workspace:*`。否则两道门禁在同一批边上互相矛盾：constraints 检查要求 workspace 协议，而治理门要求字面版本。`workspace:*` 保住代际钉住的法理——pnpm 把它解析到本地成员而非 registry，plus 发布在发布前把它展开为该精确版本——caret、tilde 与最小范围仍然失败。

## Alternatives considered

**恢复 mirror 的宽松门禁机械。** 2026-12-01 对齐曾描述允许已发布版本钉版与旧载荷的 constraints 检查。拒绝：官方层重做已发布严格门禁，基线债决策让消费者对齐它，恢复宽松形态等于放宽债务违反的每条守卫。

**把 release-packing fixture 改成上游 URL。** 拒绝：fixture 本就指向公开源码主页；两败断言的是脚本丢失的 workflow 投影。恢复机制让测试逐字节不动。

**从 Plus bundle 删掉实验能力依赖。** 拒绝：personal 与 team 版经该边安装 CUA 包，能力访谈写行时不做重新解析；删除它会破坏 computer-use 的启用。

**让 distribution 保留字面版本钉版并豁免 workspace 协议检查。** 拒绝：那会为钉版漂移的这一个 manifest 放宽 constraints 守卫，而在治理门接受精确展开的 workspace 形态则保住两道守卫的语义。

**现在就把 `code-runtime-python` 改成无前缀名。** 本次拒绝：改名会级联到 catalog、docs 与 plugin record，而 legacy 列表正是为等待晋升的前缀包存在。**改为放回 private 列表。** 拒绝：那会反转已记录的 default-public 决策与钉住 private 列表为空的规格。

## Consequences

三处检查转绿。下次 dsh release 将在共享版本线上首发 `@deepseek-ai/dsh-experimental-code-runtime-python`。downstream 运行时测试现在经 workspace 链接解析 host 包，因此与所有 artifact 面消费者一样消费已构建的 `lib/`；未构建的新 worktree 会报入口解析失败，而不是静默测试过期的已发布副本。Plus bundle 的供给能力包声明在门禁与访谈共享的一个类型化列表里。

## Verification

`pnpm run constraints` exit 0；native `entry`/`flock`/`package-matrix`/`release-packing` 54/54（launcher 腿需 musl-gcc，由 CI 构建）；`check-workspace-constraints`、`release/families`、`release/pack`、bundle `capabilities`/`editions`/`edition-bundles-resolve` 与 `code-runtime-python` specs 334/334；`code-runtime-worker-thread` 单成员实 pack 以精确展开版本通过 `validatePackedManifest`；`verify-package-dependencies`（120 包）、`verify-package-meta` 与 `verify:plus-governance` 通过，负向探针确认治理门仍拒官方 distribution 依赖上的 `workspace:^`。`verify-cordis-config`、`rescope-vendor:check` 与 downstream README 配对记录带有与 master 逐字节相同的存量基线错误，作为本次之外的剩余债务记录于此。

## Related

- [Monorepo 基线债对齐](2026-12-10-monorepo-baseline-debts-aligned.zh.md)——转换第一波钉版并拥有对齐权威的姊妹决策。
- [随安装发行可选 bundle](../process/2026-09-15-shipped-optional-bundles.zh.md)——本次扩展到 Plus 能力供给的 shipped-switched-off 法理。
- [门禁机械 mirror 对齐](../process/2026-12-01-gate-machinery-mirror-alignment.zh.md)——其宽松 constraints 描述已被官方层重做取代。
- [无前缀实验包名](../../archived/architecture/2026-11-04-unprefixed-experimental-package-names.md)——`code-runtime-python` 等待的晋升路径。
