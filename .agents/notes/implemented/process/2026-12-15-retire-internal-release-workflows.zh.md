# Agent Note: 退役内部发布工作流及其辅助脚本

Status: implemented

[English](2026-12-15-retire-internal-release-workflows.md) | 中文

## Problem

`.github/workflows/dsh-internal-release.yml` 是为单独的内部构建服务写的手动工作流。它的两个辅助作业调用了 `./.github/workflows/cua-helper-package-macos.yml` 和 `./.github/workflows/cua-helper-package-windows.yml`，但本仓库没有这两个文件，手动触发会在构建开始前直接失败。它的 `wait-arm` 作业轮询 `.github/workflows/dsh-linux-arm-runtime.yml`，后者又运行 `scripts/internal-linux-arm-runtime.py`；这两个文件没有别的调用方，也没有文档、测试或技能引用。GitHub Actions 显示两个工作流整个历史都是 0 次运行。仓库现有 17 个手动或拉取请求工作流，这三个文件是一条入口已坏、只互相引用的残留链。

## Decision

删除 `.github/workflows/dsh-internal-release.yml`、`.github/workflows/dsh-linux-arm-runtime.yml` 和 `scripts/internal-linux-arm-runtime.py`。这条内部发布链没有可用入口、没有运行记录，三个文件之外也没有引用，所以不需要迁移文档或测试。其他手动发布和打包工作流保持不动。

## Alternatives considered

**补回缺失的 CUA 辅助工作流，让内部发布重新可用。** 否决：本仓库里这条链没有负责人和运行记录，补回两个跨平台签名工作流只会增加没有消费者的维护面。

**把文件留作休眠的手动入口。** 否决：触发时会因为缺少可复用工作流而失败，留着会误导操作者，清掉比保留坏链更省事。

## Consequences

这两个手动工作流文件被删除，仓库不再保留未经测试的内部发布入口。拉取请求检查不变，主分支规则要求的两个检查仍由 `ci.yml` 提供。
