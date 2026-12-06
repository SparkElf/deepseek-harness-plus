# Agent Note: 把 edition 投影与 boot 冒烟门禁焊进 Plus 发布链

Status: implemented

[English](2026-12-07-plus-edition-projection-boot-smoke-gates.md) | 中文

## Problem

两类静默缺陷在既有检查全过时进入 Plus 发行版：

- edition bundle 行命名 scoped 构建（`@sparkelf/dsh-better-sidebar`）而非其 npm 别名安装目录（`dsh-better-sidebar`）时解析为空。loader 打印 `skipping profile bundle` 后继续；服务照常监听、HTTP 200，能力却缺席。#553 修正了 better-sidebar 行，brand-official 无 `dsh.bundle` 的行同样被跳过。投影（`projectEdition`）只校验行是否被声明，`assertProfileBundles` 在 install 后查已安装树——两者都不在投影时（发布前）捕获别名错配。
- boot 跳过 bundle 或留模块 waiting for activation，只有真正启动才可观测。`check-target.mjs` 查 materialisation 与 bundle import，但被跳过的行既不 import 也照常监听，import 探针与 HTTP 检查都过。

## Decision

**门禁投影：每个 edition bundle 行须在其投影 dependencies 中解析。** [manifest.ts](../../../../packages/bundle/plus/src/manifest.ts) 的 `assertEditionBundlesResolve` 投影默认 profile 与每个 edition，要求每个 bundle 行是投影 dependency key。两类行豁免，因其在 edition dependencies 之外解析：分发自身（`facts.name`，profile 锚）与官方 `@deepseek-ai/dsh*` 包（launcher runtime 闭包提供）。两者皆非的行被拒，且当某别名目录安装同一构建时错误指明该目录。门禁进 [verify-plus-governance](../../../../scripts/verify-plus-governance.ts) 与 [publish-plus.mjs](../../../../scripts/release/publish-plus.mjs) 发布前置。

**门禁 boot：冷启目标不得 skip 或 wait。** [boot-smoke.mjs](../../../../scripts/deploy/supervisor/boot-smoke.mjs) 暴露纯函数 `scanBootLog` 与 `sampleBoot`——后者在一次性 `DSH_HOME`（链入目标 profile）以临时端口冷启 mirror CLI，捕获 boot 输出并拆除进程树。[check-target.mjs](../../../../scripts/deploy/supervisor/check-target.mjs) 在 import 探针后将其作为硬 blocker 运行，故 boot 日志含 `skipping profile bundle` 或 `waiting for activation` 的目标在 switch 停服前被拒。mirror 构建尾与 switch 前置都跑此检查，因两者都调 `check-target.mjs`。

**豁免是承重的。** `@deepseek-ai/dsh-web-app` 与 `@sparkelf/dsh-plus` 是每个 edition 的 bundle 行但非 edition dependency key；朴素「每行都是 dependency key」门禁会误拒正确 manifest。runtime 闭包与锚豁免使门禁断言别名一致而无误拒。

## Alternatives considered

**无豁免地断言每个 bundle 行是投影 dependency key。** 否决：`dsh-web-app`（官方 runtime 闭包）与 `dsh-plus`（profile 锚）合法地在 edition dependencies 之外解析，无豁免门禁会在可用 manifest 上失败。

**进程内解析 profile 而非冷启。** boot 门禁否决：进程内解析暴露 `skippedBundles` 但不暴露留待 activation 的模块，发布链需要 lead 指定的经验性 boot 取样。纯扫描器仍无需 boot 即可单测。

**把检查留在 install 后（`assertProfileBundles`）。** 否决：它在 profile materialize 后运行，而 switch 那时已停服。投影门禁在发布前拒；boot 门禁在 switch 前拒。

## Consequences

别名错配的 bundle 行在 governance 与发布前被拒，并指明应使用的别名目录。boot 跳过 bundle 或 waiting for activation 的目标在 switch 前被拒。boot 门禁给 `check-target.mjs` 增加一次隔离冷启（有界、临时端口、一次性 home），绝不触碰在服务 home 或端口。`waiting for activation` 模式属 client 模块侧，故 host boot 日志主要暴露 skip；video-preview client 激活根因归 `fix-video-preview-activation` worker，不在此重复。

## Testing

- [edition-bundles-resolve.spec.ts](../../../../packages/bundle/plus/tests/edition-bundles-resolve.spec.ts)：别名目录行在 runtime 闭包行豁免下通过；scoped `@sparkelf/dsh-better-sidebar` 行被拒并指明别名目录（#553 负例）。
- [boot-smoke.spec.ts](../../../../scripts/deploy/supervisor/boot-smoke.spec.ts)：干净 boot 返回空；skip 与 waiting 行被检出；混合日志只返回缺陷行；无关 bundle 警告不被标记。
- 对在服务的 `plus-133` mirror 真实冷启集成检出一个缺陷：`skipping profile bundle "@sparkelf/dsh-better-sidebar"`，即其已安装 profile 仍携带的别名错配。
- `packages/bundle/plus/tests` 与 boot-smoke spec — 108 过 5 跳过；`verify-plus-governance` 在投影门禁下通过。
