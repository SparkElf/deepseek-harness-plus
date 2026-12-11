# Agent Note: 导出弹窗统一文案后退役 session-export-chinese 源补丁

Status: implemented

[English](2026-12-11-retire-session-export-chinese-patch.md) | 中文

## Problem

alpha.256 发行把 `dshPlus.sourceBase` 推进到 `plus256-source-base`，其历史包含 #811——会话日志导出模式弹窗。#811 重写了 `packages/session-query/session-log-export/src/client/locales.ts`，新增弹窗键并收编统一的「会话」措辞。`session-export-chinese` dsh-source 补丁携带的正是这份文案：八语言各一条 `header.action` 键，以及 zh「Session」→「会话」的措辞统一。对新源基线该补丁既不正向 apply 也不反向 apply，`dsh-plus apply` 在分类步拒绝了 plus-197 mirror 构建。对全部 65 个补丁文件在 `plus256-source-base` 上做正向/反向分类表明这是唯一 stale 的源补丁：63 个分类为 already-applied（内容已收编进 monorepo master），`anysearch-inject-agents` 是 npm 类补丁，作用于已安装的 `@anysearch/anysearch-dsh@0.1.8` 包图而非 git 树。

## Decision

退役该补丁而非 rebase：其 `retireWhen` 条件（「官方简体中文导出文案统一后退役」）已满足，因为它携带的每一处增量都已在 master 源内。移除 `patchSet` entry、删除 `patches/session-export-chinese.patch`，并把 `packages/session-query/session-log-export` 从 `PATCHED_WORKSPACES` 移除，使重发布集与 `dshPlus.patchSet` 派生集保持相等。退役以 alpha.257 发行：alpha.256 tarball 已含 stale 补丁发布，npm 拒绝同版本重发。`sourceBase` 与 `plus256-source-base` tag 保持 `plus256-source-base` 不动；只移动分发版本。

## Alternatives considered

**把补丁 rebase 到新 locales.ts。** 拒绝：rebase 后的 diff 为空，因为 #811 已携带全部增量；空补丁不是合法的 patchSet entry，保留空操作 entry 会虚报补丁面。

**unpublish alpha.256 并以同版本重发修正 tarball。** 拒绝：unpublish 对已 pin alpha.256 的任何消费方都是破坏性的，且 registry 版本线向前走（alpha.231 干净线先例）。

**恢复 pre-#811 措辞让旧补丁重新可应用。** 拒绝：这会回退 #811 已交付并评审的弹窗统一 locale 文案。

## Consequences

`@deepseek-ai/dsh-session-log-export` 退出重发布集：registry 消费方解析官方 `0.2.3-alpha.4` 包，直到下次 dsh base 发行统一重发 base 包（与其余所有 base 层改动——包括 #792 丢弃梯——已披露的状态一致）。宿主 mirror 从源基线构建该包，源内含 #811 弹窗与统一文案，个人版发行无损。补丁文件数降为 63 个声明 entry 加 1 个第三方 npm 补丁；治理与重发布派生门禁保持绿，因为派生两侧同步移动。

## Verification

对干净 `plus256-source-base` checkout 的全部 65 个补丁文件跑 `git apply --check` 与 `git apply --reverse --check`：63 个 already-applied，`session-export-chinese` 为唯一 stale 源补丁（本批退役），`anysearch-inject-agents` 为 npm 类。`node downstream/tools/downstream.mjs status` 以 plus `0.2.9-alpha.257`、source-base `plus256-source-base @ plus256-source-base` 通过。`verify-plus-governance`、`package-patched-official.spec.ts`（PATCHED_WORKSPACES ↔ patchSet 派生）与 `publish-plus.spec.ts` 跑绿；plus-197 mirror 重建在不带退役 entry 的补丁集下 apply 通过。
