# Agent Note: 镜像从 source build plus-only 包，故 root aggregate 须含其 references

Status: implemented

[English](2026-12-13-image-plus-only-source-build-root-aggregate.md) | 中文

## Problem

rc.1 工作区镜像 `build:official` 在 source install 后失败：Host aggregate check 报 `TS6307`（code-runtime-worker-thread source 文件不在 `tsconfig.host.json` file list）、`TS2307`（找不到模块 `@deepseek-ai/dsh-code-runtime`），host bundle 报 `Cannot find entry lib/types/{index,startup}.js`。residual patch 以 new file 加 plus-only 包（code-runtime、e2b、web-search-exa/perplexity、runtime-diagnostics/invariants），但 pure official root `tsconfig.host.json` 不含其任何 references，pure official root `tsdown.config.ts` 用 rc.1 entry glob。fork root aggregate 含 plus-only references 与 `{index,invariant,startup}` entry，故 mirror build 成功。

## Decision

两个 residual source patch 捕获 root `tsconfig.host.json`（plus-only 包 references）与 root `tsdown.config.ts`（host entry glob 与 typert plugin 对齐）的 fork-vs-pure-official delta。镜像因此从 source build plus-only 包，与 mirror 同口径。先前「plus-only 包仅以 registry 预built lib 进 profile」假设误：mirror profile 的 `@deepseek-ai/dsh-code-runtime` 是 symlink→source-built 包，故跳过 build plus-only 的 scope 排除会留 image profile 悬空。

## Alternatives considered

从 build scope 排除 plus-only set（set 由 residual new-file 包派生）在核证 mirror profile link plus-only→source 后被拒：image profile 会无这些包的 lib。给 code-runtime 瞎补 `startup.ts` 被拒（无权威源）；真缺陷是缺 aggregate references，非缺 entry 文件。

## Consequences

root Host aggregate 与 tsdown entry 是 plus delta 的一部分，官方 base re-fork 时须随 residual patchSet。mirror profile plus-only 包是 source link，故镜像从 source build 它们、root aggregate 须列它们。负对照断言 plus-only references 加入而 official core workspaces 保留，故 build:official 续 build official 闭包。