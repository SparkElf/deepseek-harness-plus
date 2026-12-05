---
name: test-governance
description: 治理正常功能开发后的 ego-browser UI 系统测试，以及测试脚本、fixture/SDK、CI 门禁和既有测试清理。系统测试只经 UI 操作完成真实前后端联调；只跑本次 diff 最小测试，本地并发上限 LOCAL_TEST_PARALLELISM_CAP=8。
---

# 测试治理（ego-browser 版）

## 验收载体
- **浏览器/UI/E2E 一律 ego-browser（ego-lite）**；Playwright 与普通 Chrome 已退役（仅远端 CI 门禁保留 Playwright 套件）。
- WSL 调用式：`powershell.exe -NoProfile -Command "& 'C:\Program Files\Citro Labs\ego lite\Application\Current\ego-browser.exe' nodejs -e \"<script>\""`；多行/中文写 UTF-8 `.mjs`（Windows 可访问绝对路径）后 `nodejs -e "await import('file:///C:/.../task.mjs')"`。先跑 `ego-browser.exe skill` 取 guide。
- **动作成功 ≠ 状态改变**：判据用应用自身状态（计数/列表/接口返回），DOM 回读只作辅助；先单点实测再批量。
- 桌面视口默认 1440×900；截图存 gitignored `docs/evidence/.local/`。

## 最小测试范围（硬约束）
- 只跑**本次 diff 覆盖的最小测试**：focused（直接覆盖改动合同）→ affected（合同受影响）；**禁止全量套件**（曾 16 worker×1GB+spawn chrome 挤死 3080）。
- 本地并发上限 `LOCAL_TEST_PARALLELISM_CAP=8`（workers+并行进程合计 ≤8）。
- 未改动的 spawn 子进程/Chrome 重 spec **不跑**；必须跑时串行（`--workers=1`/fileParallelism:false）并计入上限。
- build/typecheck 取最小相关命令；全量仅 CI 或用户明确要求。

## 治理原则（保留）
- 系统测试只经 UI 操作完成真实前后端联调；E2E prompt 用自然用户请求，内部编排细节留在 harness 断言。
- fixture/SDK 复用与隔离：每 spec 自有端口/临时路径/子进程并 teardown；只独跑才过的 spec 是缺陷。
- 既有测试清理：过时行为随改动更新其测试；删除前确认无唯一覆盖；CI 门禁与本地最小范围分工明确。
- 大阶段节奏：focused→affected→（CI）full；验收截图+console/pageerror 检查+未跑检查报告。
