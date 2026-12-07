# Agent Note: 移除 skill-plus 复活的编译产物并为 #619 刷新 workspace

Status: implemented

[English](2026-12-07-plus-patchset-skill-artifacts-workspace-refresh.md) | 中文

## Problem

#614 删除了 `packages/skill/skill/src` 下误提交的八个编译产物（`index`/`error` 的 `.js`/`.d.ts`/`.js.map`/`.d.ts.map`），修复干净树 cordis 入口解析失败（#613）：目录入口先解析 `.js` 再 `.ts`，产物劫持了 `tsconfig` paths。但 `skill-plus.patch` 仍把八者作为 `new file` ADD 段携带，故 mirror 由官方 base+patch set 重建会重新创建它们、再破 #613。另外，#619 向 `packages/workspace/workspace` 加入 `defaultWorkspace` 稳定读取（README×3、`src/index.ts`、测试）却未登记，在[陈旧对修复](2026-12-07-plus-patchset-permission-workspace-stale.zh.md)之后再次使该包陈旧。

## Decision

**从 `skill-plus.patch` 移除八个产物 ADD 段。** patch 只保留真实源码 delta（`src/index.ts`、`tests/skill.spec.ts`）；base+skill-plus 遂复现 master 无产物的 `src`。这是 #614 源码删除在 patch-set 侧的对应。

**把 `workspace-storage-restore.patch` 针对新 master 刷新为 post-sibling diff。** 重生成为 diff(base + `workspace-bootstrap-ordinary-origin` → master)，使其并携带 #619 的 `defaultWorkspace` 余量。机制与陈旧对修复一致，仅 payload 增长。

## Alternatives considered

**只修 skill、留 workspace 陈旧。** 否决：验收 bar 是全量 `--3way` 审计零 mismatch，而 #619 刚使 workspace 再陈旧；刷新是同一机械 post-sibling 重生成，折叠进来即满足被停住发行的 bar。

## Consequences

mirror 重建不再复活 skill 编译产物，#613 保持修复，并复现 master 的 `defaultWorkspace`。全量 `--3way` 审计应用全部 64 源条目、零失败、零 mismatch 包。[document-preview/LiveShare note](2026-12-07-plus-patchset-docprev-liveshare-edition-specs.zh.md) 留待后续的 skill 项就此销账。

## Testing

- `verify-plus-governance` 通过；focused 补丁 spec `apply`/`patches`/`apply-marker`/`anchor`/`editions` — 36 过、1 跳过。
- 逐字节：真实 `--cached --3way` 序列后 `skill/skill` 与 `workspace/workspace` 匹配 `origin/master`；全量审计 59 覆盖包、0 mismatch。`skill-plus` 与 `workspace-storage-restore` 在纯 base 检出通过朴素 `git apply --check`。
