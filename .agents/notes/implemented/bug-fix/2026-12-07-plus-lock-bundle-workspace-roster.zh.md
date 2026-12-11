# Agent Note: Plus lock bundle versions resolve from the workspace roster

Status: implemented

[English](2026-12-07-plus-lock-bundle-workspace-roster.md) | 中文

## Problem

`dsh-plus apply` 为每个挂载的 bundle 写一行 `.dsh-plus/patchset.lock.json`。profile 清单未声明的 bundle——由源码 checkout 提供的官方包，例如 edition 里仅客户端的 `@deepseek-ai/dsh-client-ui-brand-official`——其 lock 版本从 `apps/cli` 依赖树解析。`apps/cli` 并不声明每个官方 bundle，而 pnpm 严格链接只暴露已声明的依赖，于是解析抛出 `MODULE_NOT_FOUND`，apply 在 profile 安装与源码构建都已完成后失败。把该包补进 edition 的 `packages` 表可以绕开这个分支，但歪曲了组合事实：仅客户端的官方 bundle 不是 profile 依赖。

## Decision

**lock 的 bundle 行只从两个权威解析：已声明 bundle 用 profile 的安装图，其余 bundle 用官方工作区名册。** `src/apply.ts` 的 `projectBundleVersions` 对未声明 bundle 读取名册目录的 manifest 并记录其 `version`。`linkOfficialPackages` 返回它链入 profile 官方 scope 的同一份 `pnpm -r list --json --depth -1` 名册，因此一次 apply 只列一次工作区，lock 记录的正是 profile 挂载的目录。名册就是 `materializeOfficialPackageScope` 链接所用的权威，其中工作区条目替换干净的 CLI 副本，所以 lock 版本与 profile 启动的字节一致。两个权威都没有的 bundle 抛出点名该 bundle 与两个权威的错误。

## Alternatives considered

**保留 `apps/cli` 作回退根，并在那里声明每个 edition bundle。** 否决：官方 CLI 依赖清单是上游组合，不是 Plus 的注册面；要求在那里声明会把每个 edition bundle 耦合到一次上游 manifest 修改，而仅客户端包没有理由成为 CLI 依赖。

**先试 `apps/cli`，解析失败再回退名册。** 否决：这让未声明依赖的假设仍是主路径，并把组合错误藏进被吞掉的解析失败里。名册对源码提供的 bundle 是完整权威，回退顺序毫无收益。

**透过 profile 已链接的 `node_modules/@deepseek-ai` scope 读 manifest。** 否决：scope 是派生的符号链接并集，透过它读取使 lock 依赖链接遍历。名册点名确切的源码目录，且链接步骤本来就要列出它。

## Consequences

- edition 的 bundle 清单可以列仅客户端的官方包，而不必加进 `dshPlus.profile.dependencies`；lock 记录工作区版本。
- 两个权威都没有的 bundle 以点名该 bundle 的消息失败，而不是模块解析堆栈。
- `RuntimePackage` 从 `src/apply.ts` 导出，作为 lock 行类型。

## Testing

`packages/bundle/plus/tests/apply.spec.ts` 钉住该投影：未声明 bundle 在没有 profile 树的情况下从名册 manifest 取 lock 版本；两个权威都没有的 bundle 抛出点名它的错误；已声明 bundle 即使名册带另一个版本也锁 profile 安装版本；混合行保持挂载顺序；没有语义化版本的名册 manifest 被拒绝。

## Related

[发行版 Agent Note](../architecture/2026-08-29-ranged-plus-patchset-distribution.zh.md) 拥有 apply 各阶段与 lock 文件契约。