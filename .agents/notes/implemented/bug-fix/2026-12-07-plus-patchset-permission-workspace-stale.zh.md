# Agent Note: 把 permission-presets 与 workspace 的陈旧 fork 改动登记进 Plus patch set

Status: implemented

[English](2026-12-07-plus-patchset-permission-workspace-stale.md) | 中文

## Problem

Plus mirror 由精确官方 base revision 加已登记 patch set 重建，因此对官方 base 包的 fork 改动若其已登记 patch 不再复现 master，mirror 重建时即丢失。[ranged patch-set 分发 note](../architecture/2026-08-29-ranged-plus-patchset-distribution.zh.md) 拥有该机制；[client 包登记 note](2026-12-07-plus-patchset-official-client-edits.zh.md) 把恰好这两个已覆盖但陈旧的 republished 包留待后续，本 note 记录该后续。

- `packages/interaction/permission-presets` 由单条目 `approval-allow-policy` 覆盖，其 patch 携带 `src/index.ts` 却不含 `tests/permission-presets.spec.ts`。#531 向该测试文件加入 `retired preset identities in stored sessions` describe 块（+29 行）却未扩展 patch，故 mirror 重建会丢掉它。
- `packages/workspace/workspace` 由两个条目覆盖：`workspace-bootstrap-ordinary-origin` 与 `workspace-storage-restore`。#510 向 `src/index.ts`（+24）、`tests/workspace.spec.ts`（+54）与三个 README 加入 `workspace/session-archive-admission` waterfall 接缝，却完全未登记；两个 patch 仍能干净应用，却留下五文件异于 master。

两个 workspace 条目都 patch `src/index.ts`，且 `workspace-storage-restore` 的 `src/index.ts` 段与 `workspace-bootstrap-ordinary-origin` 的逐字节相同，故对末条目用完整 base→master diff 会重复覆盖兄弟的 hunk、在兄弟之后应用失败。

## Decision

**给单条目的 permission-presets 补上缺失的测试段。** `approval-allow-policy` 是覆盖 `packages/interaction/permission-presets` 的唯一条目，其 patch 从不触碰该测试文件，故缺失 delta 就是朴素的 `git diff <base> master -- tests/permission-presets.spec.ts`。追加该段不动 `packages/bundle/base` 与 `packages/interaction/user-approval` 段，三包仍复现 master。

**把末位 workspace 兄弟重生成为「兄弟应用后」diff。** `workspace-storage-restore.patch` 变为从（base + `workspace-bootstrap-ordinary-origin`）到 master 的 diff，限于 `packages/workspace/workspace/`。它按 patch-set 顺序在 bootstrap 之后应用，携带 bootstrap 未复现的一切：完整测试 delta（+159 = 原 storage-restore +105 与 archive-admission +54）、archive-admission 的 `src/index.ts` delta（+24）与三个 README。这同时移除了重复 bootstrap 的冗余 `src/index.ts` 段。其 `retireWhen` 拓宽为点名它如今携带的两种行为，使未来退役不会丢掉 archive-admission 接缝。

**保持既有 republish 语义。** 两包均 republished（`@sparkelf/dsh-permission-presets`、`@sparkelf/dsh-workspace`）；两条目都不带 `republish: false`，扩展它们不改任何 redirect。不引入新的源链条目。

**用复刻真实 apply 来验证，而非朴素 apply。** 验收检查复刻 `preflightSourcePatches`：隔离 index 经 `read-tree <base>` 播种，再按 id 顺序对每个 `dsh-source` patch 跑 `git apply --cached --3way`，然后把每个已覆盖包逐文件比对 `origin/master`。朴素 working-tree `git apply --check` 不等价——`--3way` 经 blob 哈希合并 `--check` 拒绝的重叠 hunk。每个重生成 patch 还确认在纯 base 检出上通过朴素 `git apply --check`，这正是 `sourcePatchState` 将其分类为 pending 所需。

## Alternatives considered

**对 `workspace-storage-restore` 用完整 base→master diff。** 否决：它重复覆盖 `workspace-bootstrap-ordinary-origin` 已 patch 的 `src/index.ts` hunk，在兄弟之后应用失败。post-sibling diff 是唯一可组合的形式，与 `client-ui-workspace-plus` 先例一致。

**单列一个 `workspace-archive-admission` 条目。** 否决：新 id 排在 bootstrap 之前，会把测试文件拆到两个条目，重新制造 post-sibling 形式所避免的重叠。

**在本改动里修掉每个陈旧已覆盖包。** 因范围否决：全量审计还标记 `packages/client/ui-sidebar-documentpreview`（八文件）与 `packages/experimental/liveshare`（`package.json`）为已覆盖但不复现 master。两者在 `origin/master` 先前存在、超出命名的这对包，已由[document-preview/LiveShare 后续 note](2026-12-07-plus-patchset-docprev-liveshare-edition-specs.zh.md)登记。

## Consequences

mirror 重建对 `packages/interaction/permission-presets` 与 `packages/workspace/workspace` 复现 master，故 retired-preset-identity 测试与 archive-admission 接缝在重建后存活。全量 `--3way` 审计应用全部 64 源条目、零失败，只剩两个范围外包 mismatch。三个 edition 投影 spec（`edition-bundles-resolve`、`review-env-editions`、`super-assistant-editions`）在纯净 `origin/master` 上因 ui-skill-center 138 bump 与 official-bundles 改动而红；它们是基线失败，与本 patch-set 改动无关。

## Testing

- `verify-plus-governance` 通过。
- 补丁复现 spec `apply`、`patches`、`apply-marker`、`anchor`、`editions` — 36 过、1 跳过。
- 逐字节复现：真实 `--cached --3way` 应用序列后，`permission-presets`、`workspace`、`bundle/base`、`user-approval` 每个跟踪文件均匹配 `origin/master`（全量审计：64 源条目、0 应用失败、两个命名包均不在 mismatch 列表）。
