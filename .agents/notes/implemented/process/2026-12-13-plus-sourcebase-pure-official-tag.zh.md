# Agent Note: Plus sourceBase 是 pure official 发布 tag，而非 re-fork commit

Status: implemented

[English](2026-12-13-plus-sourcebase-pure-official-tag.md) | 中文

## Problem

rc.1 工作区镜像构建在 `apply-plus.sh --phase source` 失败：添加 plus-only `code-runtime` 包的 residual patch 报 `already exists in working directory`。镜像 source tarball 切自 `dshPlus.sourceBase.revision`，而 rc.1 re-fork 把它设成了 re-fork source-base commit（tag `plus272-source-base`）。该 commit 的树已含 rc.1 对齐版本的 plus-only 包，故在其上应用 residual patch（以 new file 添加这些包）＝双重应用。`dsh-plus apply` 的 `requireSourceBase` 强制 checkout HEAD 等于 distribution 的 `sourceBase.revision`，故 source tarball 与声明的 base 必须同修订。

## Decision

`dshPlus.sourceBase.revision` 与 `downstream/upstream.lock.json` 指 pure official 发布 tag `dsh-v0.3.0-rc.1`，其树不含 plus-only 包。patchSet 应用于该 pure official checkout：functional patch 改官方包，residual patch 以 new file 加 plus-only 包。residual patch 捕获 baked plus delta 的原始 `0.3.0-alpha.1` 包版本；source build 再把这些 plus-only 包版本对齐到发布版。residual patch 添加的 `package.json` 与 re-fork 树之间的版本差是设计本意，非分叉，故 content-equality skip 会误判。全 197 source patch 对 pure official tag 零 fuzz `git apply --check` 全过；`anysearch-inject-agents` 是应用于已装包的 npm-target 第三方补丁，非 source patch。

## Alternatives considered

保留 re-fork commit 作 sourceBase 并跳过文件已存在的 residual patch 被拒：`requireSourceBase` 把 checkout 绑到声明 base，且 content-equality skip 无法区分设计的 alpha.1→rc.1 版本对齐与真分叉。退役 residual patch 被拒，因 pure-official 消费者仍需它们获得 plus-only 包。改 `apply` 跳过已存在文件被拒，因掩盖真双重应用冲突。

## Consequences

sourceBase 是 patchSet 生成所对的官方发布 tag，绝非已含 patch delta 的 fork commit。把官方层对齐到新发布的 re-fork 必须把 sourceBase 指向该发布的 pure official tag，residual patch 保留其原始捕获版本而 build 对齐它们。工作区镜像 source tarball 切自 pure official tag，故 residual plus-only 包干净落地、build 对齐其版本到发布版。