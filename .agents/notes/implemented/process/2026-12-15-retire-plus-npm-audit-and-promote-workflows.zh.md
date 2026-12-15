# Agent Note: 退役 Plus npm 内容核对和 dist-tag 修改工作流

Status: implemented

[English](2026-12-15-retire-plus-npm-audit-and-promote-workflows.md) | 中文

## Problem

Plus 发布现在在本机跑 `scripts/release/publish-plus.mjs`，`release-publish-plus.yml` 已在构建与发布流程简化里删除。还有两个手动工作流依赖这个已删的工作流：`audit-plus-npm-publication.yml` 要下载一次 `Release publish (Plus)` 运行产出的 `plus-npm-tarballs` 文件，再把包内容逐个和公开 npm 包核对；`promote-plus-npm.yml` 要求有一个在匹配 tag 上成功的 `Release publish (Plus)` 运行，才肯修改 npm dist-tag。生产者已经不在，这两个工作流没有可接受的运行记录或产物，已经用不了。全仓也没有文档、测试或脚本引用它们。

## Decision

删除 `.github/workflows/audit-plus-npm-publication.yml` 和 `.github/workflows/promote-plus-npm.yml`。同步更新 `.github/AGENTS.md`，把剩余手动触发的工作流写清楚（`docs-pages.yml`、`release-publish.yml`、`release-vendor-publish.yml`），并记下 Plus 发布走 `scripts/release/publish-plus.mjs`。需要核对公开包内容或修改 npm dist-tag 时，直接用 npm 命令仍然可以做。

## Alternatives considered

**保留这两个工作流，改成对接新的发布流程。** 否决：`publish-plus.mjs` 在本机发布，不会上传 `plus-npm-tarballs` 文件，也不会生成 `Release publish (Plus)` 的 Actions 运行记录，两个工作流的运行名和产物检查无法满足；另做一个本机核对工具目前也没有人提出需求。

**把文件留作休眠的手动入口。** 否决：每次触发都会在运行名或产物检查上失败，会误导操作者；仓库对已经退役的手动入口按删除处理，不保留坏掉的入口。

## Consequences

工作流目录少了两个在 Plus 发布路径改变后已经跑不了的手动工作流。拉取请求检查不变。操作者需要公开包内容比对或移动 dist-tag 时，直接用 npm 命令，等有人提出需求再做专用本机工具。
