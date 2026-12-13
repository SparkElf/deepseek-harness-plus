# Agent Note: 为 republish 基座调和 Plus registry 安装路径

Status: implemented

[English](2026-12-13-plus-registry-install-reconciliation.md) | 中文

## Problem

registry 消费者在 republish 基座上跑 `dsh-plus install --edition` 无法 boot，而生产 mirror 与上一 alpha.1 验收却绿。standalone 安装路径有三个预存缺口叠加，两个验收捷径掩盖了它们：生产 profile 是 mirror，其 `node_modules` 软链源码树（每个包与 typert manifest 本就名 `@deepseek-ai`）；alpha.1 Phase-5 验收投影 manifest 后直跑 `pnpm install`，绕过 `installProfilePackages` 及其 `assertProfileBundles`。真实 registry 消费者走 `dsh-plus install`，缺口只在那里暴露。

## Decision

在安装路径调和三缺口，而非弱化验收。`alignOfficialVersions` 让 republish alias（`npm:@sparkelf/…`）保留其已发布的 `republishVersion`，不再重 align 到未发布的 `runtimeVersion`；该决策抽为纯导出函数 `realignedOverride`，plain 官方族仍重 align。`alignReplacedPackageNames` 把 republish 包改名到其安装目录名（供 client module loader）时，同步重写 `lib/typert.host.js` 与 `lib/typert.remote-client.js` 的 typert owner `package:` 字段——typert loader 要求 manifest owner 等于导出它的包名，client loader 要求包名等于目录名，两 loader 必须一致。reviewed `profile.dependencies` 加入 `@deepseek-ai/dsh-web-app`（每个 edition 都挂载却无依赖安装它）；`assertEditionBundlesResolve` 去掉对 `@deepseek-ai/dsh` 行的 blanket 豁免，使挂载而无 reviewed 依赖的官方 bundle 现在红投影。

## Alternatives considered

用直跑 `pnpm install` 绕过 `alignOfficialVersions`/`alignReplacedPackageNames`（alpha.1 捷径）被拒：它发出一个自身 install 命令对 registry 消费者失败的分布。source-base mirror boot 作 pre-publish 闸被拒，因为 mirror 非消费者解析的 registry 口径。给错名包授精确版本豁免被拒，因为名分歧是 loader 契约而非 peer 范围风险。

## Consequences

republish 代际（`-sparkelf.N`）与官方 runtime 版本是两条版本线：alias override 与 typert owner 须随 republish 代际，plain 官方闭包钉 runtime 版本。reviewed 依赖表须拼出每个挂载 bundle 的安装键，含 `dsh-web-app` 等官方 runtime-closure bundle；解析闸的 blanket scope 豁免恰好掩盖 mount-without-dependency 缺陷。生产 mirror 不受影响，因其源码树包名与 typert manifest 均已名 `@deepseek-ai`。police edition 的 `dsh-cert-login` 行经其 `file:` source 投影解析，非 registry 依赖，故非 mount-without-dependency 缺口。