# Agent Note: 把官方 client 包的 fork 改动登记进 Plus patch set

Status: implemented

[English](2026-12-07-plus-patchset-official-client-edits.md) | 中文

## Problem

Plus mirror 由精确官方 base revision 加已登记 patch set 重建，因此对官方 base 包的 fork 改动若未登记、或已登记 patch 不再复现 master，mirror 重建时即丢失。[ranged patch-set 分发 note](../architecture/2026-08-29-ranged-plus-patchset-distribution.zh.md) 拥有该机制；本 note 记录它要求的 client 包登记。四个 client 包存在此缺口：

- `packages/client/ui-tool`（#542 工具失败文案本地化及其 DetailsRow/SearchRow 接线）完全没有 patch-set 条目。
- `packages/client/ui-conversation`（#542 `locales.ts` 中文 `tool.sessionQuery.failure.*` / `tool.search.failure.timeout` 词条）没有条目；对全部 435 个官方 base 包的登记审计发现它是唯一一个有改动却无覆盖 patch 路径的官方包。
- `packages/client/ui-workspace` 与 `packages/client/ui-subagent` 有条目，但其 patch 早于 #529、不复现 master：workspace 三 patch 联合后仍有九文件异于 master（含 `Rows.module.css` 角落小环），subagent patch 漏掉 `SubagentCatalog.module.css` 角落小环及其配套改动。

`packages/client/ui-workspace` 被三个重叠条目覆盖（`workspace-newsession-ordinary-origin`、`workspace-hide-group-rooms`、`client-ui-workspace-plus`），故其 patch 不能是完整 base→master diff：那会重复覆盖兄弟条目已 patch 的文件，在它们之后应用失败。

## Decision

**把两个未登记包登记为源链条目。** `client-ui-tool-plus` 与 `client-ui-conversation-plus` 用 `target.kind: dsh-source` 加 `republish: false`，仿 `tool-session-query-plus`：`@sparkelf/dsh-client-ui-tool` 与 `@sparkelf/dsh-client-ui-conversation` 均无 npm 发布，`linkOfficialPackages` 在 profile 安装后把 mirror 源码树里已 patch 的官方 workspace 软链进 profile。每个 patch 是完整 `git diff <base> master -- <package>/`，因为每个包恰有一个条目。

**单条目的 subagent patch 重生成为完整 base→master diff。** `client-ui-subagent-plus` 是覆盖 `packages/client/ui-subagent` 的唯一条目，故完整 diff 无重叠地复现 master。

**重叠的 workspace patch 针对「兄弟应用后」状态生成。** `client-ui-workspace-plus.patch` 是从（base + `workspace-newsession-ordinary-origin` + `workspace-hide-group-rooms`）到 master 的 diff，限于 `packages/client/ui-workspace`。它按 patch-set 顺序在兄弟之后应用，只携带兄弟未复现的文件，故三者联合复现 master 且无冲突 hunk。

**用复刻真实 apply 来验证，而非朴素 apply。** 验收检查复刻 `preflightSourcePatches`：隔离 index 经 `read-tree HEAD` 播种，再按 manifest 顺序对每个 `dsh-source` patch 跑 `git apply --cached --3way`，然后把每个已覆盖官方包的源码逐文件比对 `origin/master`。朴素 working-tree `git apply` 加 `--check` 门控不等价——`--3way` 经 blob 哈希合并 `--check` 拒绝的重叠 hunk——会报假失败。

## Alternatives considered

**对 `client-ui-workspace-plus` 用完整 base→master diff。** 否决：它重复覆盖两个兄弟条目已 patch 的 `navigation.ts`/`tree.ts` 等文件，在它们之后应用失败。post-sibling diff 是唯一可组合的形式。

**把 `ui-tool`/`ui-conversation` 加进 `PATCHED_WORKSPACES` 并 republish。** 否决：两者是源链官方 client 包、无 `@sparkelf` 发布；既定 `republish: false` 模式经 `linkOfficialPackages` 到达运行态，无需发新包。

**在本改动里修掉每个陈旧已覆盖包。** 因范围否决：陈旧审计还标记 `packages/interaction/permission-presets`（一个测试文件）与 `packages/workspace/workspace`（五文件）为已覆盖但不复现 master。两者均先前存在、超出命名的 client 包缺口、需各自的重叠分析；列清单留待后续，不折叠进本 PR。

## Consequences

mirror 重建对 `ui-tool`、`ui-conversation`、`ui-workspace`、`ui-subagent` 复现 master，故中文工具失败文案与头像角落小环在重建后存活。登记审计报零个未覆盖的有改动官方包。它标记的两个先前存在的陈旧已覆盖包（`permission-presets`、`workspace`）已由[陈旧对后续 note](2026-12-07-plus-patchset-permission-workspace-stale.zh.md)登记。

## Testing

- `verify-plus-governance` 在两个新 `republish: false` 条目下通过。
- `packages/bundle/plus/tests` — 101 过、5 跳过。
- 逐字节复现：四个包在真实 `--cached --3way` 应用序列后，每个跟踪源文件均匹配 `origin/master`（定论审计：63 源条目、0 应用失败、四包均不在 mismatch 列表）。
