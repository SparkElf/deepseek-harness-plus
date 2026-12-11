# Agent Note: 登记 document-preview 与 LiveShare 的 fork 改动并同步三个 edition spec

Status: implemented

[English](2026-12-07-plus-patchset-docprev-liveshare-edition-specs.md) | 中文

## Problem

[陈旧对登记 note](2026-12-07-plus-patchset-permission-workspace-stale.zh.md) 留待后续的两个已覆盖但陈旧 republished 包，加上三个在 `origin/master` 上红的 edition 投影 spec。mirror 由官方 base+patch set 重建会丢掉这些 fork 改动，而红 spec 掩盖了真实投影漂移。

- `packages/client/ui-sidebar-documentpreview`：`client-ui-sidebar-documentpreview-plus`（diagram 文件）与 `office-preview-stable-load`（`OfficeBody.tsx`）都未携带 #606 的 render-RPC 截止时间兜底，留下八文件（README×2、`src/client/office/index.ts`、`src/defaults.ts`、`src/index.ts`、`src/types.ts`、两测试）异于 master。
- `packages/experimental/liveshare`：`liveshare-share-ui` 的 `package.json` 段早于 #584 的依赖对齐（`dsh-session`、`dsh-agent` 移入 `dependencies`）。
- `super-assistant-editions` 钉 skill-center 137 而 manifest 已是 138；`review-env-editions` 断言 `official-bundles` 的 npm redirect，而它如今源链（`republish: false`）；`edition-bundles-resolve` 负例假定 scoped bundle 行被拒，但 #561 让 `projectEdition` 把它归一化到 alias 安装键。

## Decision

**把每包末位排序的兄弟重生成为 post-sibling diff。** `client-ui-sidebar-documentpreview-plus.patch` 变为 diff(base + `office-preview-stable-load` → master)，`liveshare-share-ui.patch` 变为 diff(base + `experimental-liveshare-plus` → master)，各限于本包。不相交的兄弟文件被排除，故 catch-all 携带余量（document-preview：diagram + 八个 #606 文件；LiveShare：其 UI delta 与修正后的 `package.json`）而不重复覆盖聚焦兄弟。republish 语义不变。

**把三个 spec 同步到当前 manifest 语义，保留各自负例意图。** skill-center 期望 137→138；`official-bundles` 断言无 redirect/redirectId 加 `republish: false` 带 reason 与不变的 HIDDEN_BUNDLES payload；`edition-bundles-resolve` 保留对「无键无 alias 可解析的 scoped 行」（`@sparkelf/dsh-ghost`）的拒绝负例，并新增正例记录带 alias 的 scoped 行如今归一化（#561，原 #553 缺陷）。

## Alternatives considered

**对每个 catch-all 用完整 base→master diff。** 否决：会重复覆盖聚焦兄弟的文件（`OfficeBody.tsx`；LiveShare 测试）。post-sibling diff 无重叠可组合。

**删除过时的 `edition-bundles-resolve` 负例。** 否决：安全网仍拒绝不可解析的行；只是「带 alias 的 scoped 行」前提变了，故用无 alias 的行保留负例意图。

## Consequences

mirror 重建对 `ui-sidebar-documentpreview` 与 `liveshare` 复现 master。全量 `--3way` 审计应用全部 64 源条目、零失败；它当时标记的 `packages/skill/skill` mismatch（`skill-plus.patch` 复活 #614 已删的八编译产物）已由[skill 产物后续](2026-12-07-plus-patchset-skill-artifacts-workspace-refresh.zh.md)销账。全部 137 个 plus-bundle 测试通过。

## Testing

- `verify-plus-governance` 通过；`packages/bundle/plus/tests` — 137 过、5 跳过。
- 逐字节：真实 `--cached --3way` 序列后 `ui-sidebar-documentpreview` 与 `liveshare` 匹配 `origin/master`；两重生成 patch 在纯 base 检出通过朴素 `git apply --check`。
