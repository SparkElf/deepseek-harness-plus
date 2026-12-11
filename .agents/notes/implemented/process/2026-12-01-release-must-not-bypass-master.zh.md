# Agent Note：发行不得绕过 master：源码-基线同步治理

Status: implemented

[English](2026-12-01-release-must-not-bypass-master.md) | 中文

## 问题

plus-123 部署跑官方基线 0.2.3，而 fork 已提交的官方源码停在 0.1.6。bundle pin（`dshPlus.runtime.version`）升到 0.2.3 时没有刷新 fork 官方包源码；发行按 pin 从 registry 构建官方包——于是发行交付了 master 不包含的代码。没有合并提示，因为 fork 远程同样旧；新基线只存在于发行构建引用的上游。

## 决策

- 在 `scripts/verify-plus-governance.ts` 增加源码-基线同步检查：`packages/` 下每个非 private 的 `@deepseek-ai/` 包版本必须等于 `dshPlus.runtime.version`，否则闸门带 stale 清单失败。使脱节的发行在交付前失败。
- 在 `dsh-base-upgrade` 与 `dsh-promote-deployment` 固化顺序：先把 master 官方源码刷新到新基线并提交，证明闸门绿，再构建/发行。
- 闸门在旧树上红是阻塞信号，不是可忽略警告。

## 考虑过的替代方案

**旧树只给警告。** 否决：闸门在旧树上红是阻塞信号，不是可忽略警告。交付 master 不包含的代码的发行必须在交付前失败。

**依赖基线升级的合并提示。** 否决：没有合并提示，因为 fork 远程同样旧；新基线只存在于发行构建引用的上游。

## 后果

- 把 master 对齐到 0.2.3 是 session 子系统基座升级（core/session v3→v4、新增 v3-to-v4 与 persistence-sqlite 包、catalog 导出、p-limit、locale），不是两包拷贝；属单独授权任务。
- worker 冷读 offload 在该对齐落地前保留为当前基线上的部署补丁。
