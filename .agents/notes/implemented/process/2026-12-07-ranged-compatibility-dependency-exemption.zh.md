# Agent Note: 依赖政策豁免 ranged-compatibility scope 并退役 Subagent Settings

Status: implemented

[English](2026-12-07-ranged-compatibility-dependency-exemption.md) | 中文

## Problem

发布依赖政策对 `packages/*/*` 下每个包强制同一套 npm section 拓扑与 `workspace:` 范围。Plus `@sparkelf` 包发布的是 ranged-compatibility patchset：其工作区成员是以现网版本范围（`^0.1.6-alpha.1 || ^0.2.2-rc.2`）声明的 peer，横跨受支持的官方 base 版本线，官方拓扑与 workspace 范围同其发布模型冲突。门禁在 fork 树上报九条违规：四条 root 统一提供的 `@types` 局部声明，五条仅由 Plus 包消费的未分类 Host runtime export。其五之一的 `dsh-subagent#settleRun` 在当前 base 中不存在对应导出；唯一导入方 `packages/plus/subagent-settings` 是 private、无任何 profile 挂载、未注册进任何 typecheck 聚合，且 inject 官方 base 在 0.1.7-rc.1 已移除的 `settingsScope` 服务——`packages/bundle/plus/tests/apply.spec.ts` 的 profile 排除测试早已守卫其缺席。

## Decision

`scripts/package-dependency-policy.ts` 的 `RANGED_COMPATIBILITY_PACKAGE_SCOPE`（`@sparkelf/`）命名豁免 scope。`collectPackageDependencyViolations` 对这些清单跳过 section 拓扑与 workspace 范围检查，`repairPackageDependencyManifest` 保持其不变；Host runtime export 分类、`peerDependenciesMeta` 孤儿检查、root 类型包规则仍然适用。managed-runtime-edge 报告排除豁免消费者。三个 export 经显式评审加入 `SAFE_HOST_DEPENDENCY_EXPORTS`：`cordis-plugin-include#parseEntryYaml`（纯 YAML 解析，逐调用状态）、`dsh-home-paths#resolveDshHome`（由调用方配置与环境做纯路径解析）、`dsh-storage-domain#domainTable`（与已安全的 `defineDomain` 并列的纯声明）。`packages/plus/{backup,bot-agent}` 清单移除局部 `@types/react` / `@types/react-dom` devDependencies，由 root 统一提供。`packages/plus/subagent-settings` 从树中移除，连同其 `tsconfig.base.json` paths 映射、`packages/plus` README 行与 lockfile importer；`apply.spec.ts` 保留 profile 排除守卫，不再读取已移除的清单。`discoverNpmBaselineManifests` 排除 Plus 族的 patterns，`publish:npm-baseline` 只发现官方 baseline。合成发布注册表（`scripts/benchmark-npm-resolution.ts` 的 `copyPublishedManifest`）排除 `private: true` 清单：private 工作区永不发布，`verify-npm-install-layout` 不再向 private 且走 plus 版本线的 `code-runtime-python` 包索要官方发布版本。

## Alternatives considered

**把 Plus peer 移入 dependencies 并用 workspace 范围。** `pnpm pack` 会把 workspace 范围展开为当前 base 版本，双兼容线坍缩成一条；patchset 的消费者是刻意跨 base 线 pin 的。

**把五个 export 分类为 peer-required。** peer-dev 期望仍要求 workspace 范围，而 Plus 发布模型保留具体范围；豁免直接解决模型错配。经评审的 export 是纯函数或纯声明值，属 safe 分类。

**修复 `subagent-settings` 并注册进聚合。** `settleRun(SubagentRun)` 与当前 `settleRunResult(RunResultSettlement)` 契约不同，且该插件 inject 的服务 base 已不再提供，修好 import 也永远无法激活。完成退役是更小的改动。

## Consequences

依赖政策门禁在 fork 树上零违规，官方包保留完整拓扑与范围强制。Plus 清单在 `--fix` 下保持现网 peer 范围。Subagent Settings 源码可从 git 历史恢复；profile 守卫继续把其名挡在组合 profile 之外。baseline 发布器不再被 `@sparkelf` scope 绊倒。双 release 安装摆放门禁只验证可发布集。

## Related

- [发布族按 npm scope 归属](2026-12-07-release-family-scope-attribution.zh.md)
- [门禁机器跟随发布镜像](2026-12-01-gate-machinery-mirror-alignment.zh.md)