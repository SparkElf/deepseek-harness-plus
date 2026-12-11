# Agent Note：在 file-operations mode 边界归一 SEA number-mode stat

状态：implemented

[English](2026-12-11-sea-stat-mode-boundary.md) | 中文

## 问题

release-shaped authoring exe 在首请求丢弃已打包的 `dsh-agent-preset` 技能：`skill-filesystem` 记录 `skill root "/snapshot/node/node_modules/@deepseek-ai/dsh-agent-preset/skills" skipped: Cannot mix BigInt and other types, use explicit conversions`，标记 discovery 不齐全，目录仅列 `office` 与 `official-plugins`。共享 file-operations 的 `describe`/`publish` 用 `Number(info.mode & 0o777n)` 掩码权限位。`@yao-pkg/pkg` SEA 虚拟文件系统即使在 `stat(path, { bigint: true })` 时仍返回 number `mode`，故 BigInt 字面量掩码把 number 与 BigInt 混用而抛错，致整个根 discovery 失败。

## 决策

在共享 file-operations 边界归一 mode：单一 `modeBits(mode: bigint | number): number = Number(mode) & 0o777` helper 替换每处 `Number(X.mode & 0o777n)`（describe 与四处 publish/move 路径）。先把 mode 转 number 保持普通 BigIntStats 路径位级不变，并让 SEA number-mode stat 经同一边界准入，使 file-operations 的所有 consumer 受益于一次边界修而非逐调用点补丁。

## 备选方案

逐调用点单独修 `mode & 0o777n` 被否，因同一边界关注点的分散重复。让 SEA 虚拟文件系统 honoring `bigint: true` 被否，因共享边界可自行 owning 的类型对齐无需更重的 vendored-patch 改。弱化 discovery 忽略失败根被否，因会掩盖真实的文件系统类型缺陷。

## 后果

SEA authoring discovery 确认已打包 agent-preset 技能（目录回到五技能、无 incomplete 提示），普通文件系统路径不变。修在共享 file-operations utility，故任何其他掩码 SEA number-mode stat 的 consumer 由同一边界归一覆盖。

## 验证

`packages/util/file-operations/tests/file-operations.spec.ts` 聚焦测试 `admits a SEA number-mode stat at the mode boundary without mixing BigInt`：number-mode stat 产 mode `0o640`、type `file`，普通 BigIntStats 路径产相同位（负对照）。file-operations 全套 spec（17 测试）passed；file-operations `tsrs` typecheck passed。hosted release-shaped matrix 复跑为合门：skills 五、could-not-checked false、ALLOW 文案。

## 关联

- `packages/util/file-operations/src/index.ts` `modeBits` 边界 helper。
- `packages/skill/skill-filesystem/src/index.ts` discovery `complete=false` 路径。
- Agent Note `2026-12-11-sdk-runtime-warn-observability`（surface 精确 error 的 stderr exporter）。