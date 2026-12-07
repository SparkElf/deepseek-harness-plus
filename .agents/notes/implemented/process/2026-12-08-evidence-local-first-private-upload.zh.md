# Agent Note: Local-first acceptance evidence and private-only screenshot upload

Status: implemented

[English](2026-12-08-evidence-local-first-private-upload.md) | 中文

## Problem

验收截图默认推送到 GitHub 资产分支，且 master 携带内部画面图片：个人会话标题与工作区名、内部仓库与业务提交名、内部评审/诊断板。仓库转私有后用户明令止泄漏，因此内部画面既不能留在 master，也不能被上传到公开仓库。

## Decision

1. master 仅保留官方图标/artwork、占位数据的上游指南截图、公开 fork 的纯组件渲染与合成测试 fixture（62 张）。22 张内部画面（ui-design-review 对比、better-sidebar 会话与多仓库截图、genui demo-thumb/achievements/template-center/image-zoom/issue-159 截图）被移除；字节归档于 `/root/.dsh/backups/evidence-archive-20261208/master-tree/` 并附 sha256 证明，Markdown 引用指向该归档路径。
2. [shot.mjs](../../../../scripts/deploy/verify-kit/shot.mjs) 新增 `EVIDENCE_ROOT`（默认 `/root/.dsh/evidence/`）与 `archiveShots`；[run-ego.mjs](../../../../scripts/deploy/verify-kit/run-ego.mjs) `--collect` 默认本地归档。`uploadShots` 与 [dsh-upload-screenshot](../../../../scripts/deploy/dsh-upload-screenshot) 要求显式 `publicOk:true` / `--public-ok` 且仓库私有，无法证明可见性时失败关闭。
3. [verify-evidence-upload-policy.ts](../../../../scripts/verify-evidence-upload-policy.ts) 与根 AGENTS 硬规则固定这些守卫；spec 证明移除任一守卫都会被拒绝。

## Alternatives considered

- **仅依赖仓库私有性并保留图片。** 拒绝：可见性是可翻回公开的设置；用户令内部画面出 master，且无论当前可见性如何都要对上传设闸。
- **连公开 fork 的营销 artwork 与组件渲染一并删除。** 拒绝：它们不含内部或个人数据，删除会破坏 fork README/站点表面而不减少泄漏面。

## Consequences

- 默认验收运行把证据留在宿主机；GitHub 资产分支上传成为显式、仅私有的 opt-in，因此公开仓库永远无法经 kit 或共享上传器收到内部画面。
- 曾引用被清理截图的 Markdown 现在指向仅本机存在的宿主本地归档路径；其他读者得到文字而看不到内部图片。