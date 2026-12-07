# Agent Note: 发布族按 npm scope 归属工作区清单

Status: implemented

[English](2026-12-07-release-family-scope-attribution.md) | 中文

## Problem

fork 树里有两个发布 scope：官方 `@deepseek-ai` 包，以及 `packages/bundle/plus`、`packages/plus/*`、`patches/npm/*` 下的 Plus `@sparkelf` 发行包、插件与补丁包。re-fork 对齐（[门禁机器跟随发布镜像](2026-12-01-gate-machinery-mirror-alignment.zh.md)）把 `scripts/release/families.ts` 重写成上游的两族形态，删掉了 `PlusFamily` 与归属钩子，而 `@sparkelf` 清单仍留在工作区里。`dsh` 的 glob（`packages/*/*/package.json`、`apps/*/package.json`）会选中这些清单，硬性的 `@deepseek-ai` 名字校验让 `release:verify --family dsh` 在 `packages/bundle/plus/package.json` 上失败。`releaseFamily('plus')` 解析不到任何族，`ship.ts`（默认族就是 `plus`）、`local-publish.ts --family plus`、`sync-plus-mirror.ts` 都跑不起来。Plus 的陈旧构建门禁与 fork payload 政策（`validateTarballPayload`）也随族一起消失。

## Decision

`families.ts` 拥有三个族——`dsh`、`plus`、`vendor`——并按 npm scope 归属成员。基类 `ReleaseFamily` 声明 `packageScope`；`members()` 跳过 scope 归其他已注册族所有的清单，拒绝没有任何族拥有的 scope，因此名字写错的官方包仍然响亮报错。`DshFamily` 保留宽工作区 glob，拥有 `@deepseek-ai/`；`VendorFamily` 不变。`PlusFamily` 拥有 `@sparkelf/`，patterns 为 `packages/plus/*/package.json`、`packages/bundle/plus/package.json`、`patches/npm/*/package.json`，tag 前缀 `plus-npm-v`，各包独立版本线：补丁包的版本命名它所补丁的运行时，只有发行包前进时它留在原地。alpha/canary 频道 dist-tag 映射是 `dsh` 与 `plus` 共用的一个 `channelDistTag` 助手。`PlusFamily.verifyBuildArtifacts` 比较每个成员最新的 `lib/` mtime 与最新的 `src/` mtime，拒绝没有构建的 pack；`validatePayload` 执行恢复后的 fork 政策（`scripts/publication-payload.ts` 的 `validateTarballPayload`）：只发构建产物，绝不发源码或 map 中间物。已安装入口是 `@sparkelf/dsh-plus` 的 `lib/bin.js`。`publish-plus.mjs` 仍是发行包的直接发布器，负责展开 `workspace:` 范围；族拥有同一成员集，供验证、bump、pack 与镜像同步使用。`sync-plus-mirror.ts` 只在 `isEntry` 下运行 `main()`，spec import `plusMemberNamesAt` 不会启动镜像同步。`discoverNpmBaselineManifests` 排除 Plus 族的 patterns，官方 baseline 发布器只发现 `@deepseek-ai` 清单。

## Alternatives considered

**在 dsh glob 里做目录负向排除。** 从 patterns 排除 `packages/plus/**` 与 `packages/bundle/plus/**` 能修好扫描，但把 Plus 目录硬编码进官方族：新增 Plus 目录要改两个族，而放在 Plus 目录下的 `@deepseek-ai` 包会掉出自己的发布。npm scope 才是发布权威；目录只负责选出候选。

**静默跳过所有外来名字。** 对齐前的 `ownsPackage` 形态跳过一切非 `@deepseek-ai` 名字，scope 打错的官方包会无声消失在发布之外。注册表查找只跳过已注册族拥有的 scope。

**让 Plus 没有族。** 单靠 `publish-plus.mjs` 能发发行包，但 `ship.ts`、`local-publish.ts`、`sync-plus-mirror.ts` 都经 `releaseFamily('plus')` 解析成员，`bump-plus.mjs` 已经带着一份漂移过一次的手写成员清单。一个族权威服务所有消费者。

## Consequences

`release:verify --family dsh` 只带官方集通过；`--family plus` 按独立版本线验证发行包、插件与补丁包。Plus 的 ship/local-publish/镜像同步链路重新可用，Plus pack 要求当前构建与无源码/map 的 payload。`families.spec.ts` 在真实树上守负例（`dsh` 无任何 `@sparkelf` 成员）、在 fixture 上守 scope 归属，并覆盖恢复的 Plus 判断；其 experimental 清单带上 base 重做落入的五个公开 `agent-team` 包。`sync-plus-mirror.spec.ts` 改在 fixture 上运行，不再随每次发布漂移。`@sparkelf` 发布模型的依赖政策豁免与 Subagent Settings 退役记录于[ranged-compatibility 依赖豁免](2026-12-07-ranged-compatibility-dependency-exemption.zh.md)。

## Related

- [NPM 发布序列](2026-08-10-npm-release-sequences.zh.md)
- [门禁机器跟随发布镜像](2026-12-01-gate-machinery-mirror-alignment.zh.md)