# Agent Note：治理机械补救三面（staged 归属、wrapper errexit、漂移债核销）

Status: implemented

[English](2026-12-15-governance-mechanical-remedies.md) | 中文

## Problem

四类编排失误在 `~/.dsh/AGENTS.md` 已有制度覆盖，但无机械执行面，规则仍被违例：personal 284 bump 提交了 cockpit 会话在途 carrier pin，尽管 staged 归属规则已在（[共享 manifest Note](2026-12-15-shared-manifest-commit-ownership-check.zh.md) 记录该违例与补救）；team 构建 wrapper 漏 `set -e` 产无效 v2 镜像（ops 侧已纠）；两次手改在服 plus-203 profile pin（better-sidebar .2→.1）留漂移债却无核销判据。提交时靠人记忆的规则仍会失守。

## Decision

三面机械补救支撑既有规则，各为 lead 检查点例行＋最小台账，不建新 hook 系统。

1. **staged 归属核对。** 集成/合 PR 前 lead 跑 `scripts/deploy/check-staged-attribution.mjs --batch <集成批名>`：把 `git diff --cached --name-only -z`（或经 `--files-from` 的 PR changed-files 清单）对照 `/root/.dsh/evidence/governance-ledger/inflight-paths.tsv`（批名→owned 路径前缀）。staged 路径命中他批在途前缀即拒（exit 1）并点名归属批；lead 不碰不提交、报协调。台账缺失或无归属行 exit 2，空核对不得放行。此机械化[共享 manifest Note](2026-12-15-shared-manifest-commit-ownership-check.zh.md) 的逐行归属纪律。
2. **wrapper errexit 钉。** `scripts/deploy/build-workspace-image.spec.mjs` 断言 `images/workspace/scripts/*.sh` 每个构建 wrapper 启用 errexit（`set -e` / `-euo pipefail` / `-o errexit`），负对照证明检测器拒漏 `-e` 的 wrapper（无效 v2 事故）。`context/` 运行时入口不在本 corpus：`dataops_workspace_entrypoint.sh` 仅 `set -u`，使非关键 sidecar 失败不杀容器。
3. **漂移债核销。** `/root/.dsh/evidence/governance-ledger/drift-debt.tsv` 当轮登记每次手改在服 pin/libs。核销判据：下一正规 switch 后 `scripts/deploy/check-deploy-pins.mjs` PASS **且**漂移包 profile pin == 已装 libs；lead 确认、记证据路径、报用户。只有正规 switch 能核销；手改不能。两条 open（better-sidebar .2→.1 于 ~21:59 与 23:32:33，lead 自报＋profile mtime＋`/root/.dsh/backups/profile-package-json-pre-relief-215844.json`）期望核销批＝plus-204（285）正规 switch。

## Alternatives considered

**为 staged 归属建新 git hook 系统。** 拒：lead 已有合序例行；检查点核对器＋最小台账不增 hook 面，复用既有 `git diff --cached` 证据。

**漂移债归档但无机械核销判据。** 拒：`check-deploy-pins` 已守 pin/lib/bundle 三方一致；把核销绑到其 PASS＋显式 pin==libs 等式，使收口可核而非靠记忆。

## Consequences

在途台账由 lead 维护；未登记批不带 `--batch` 集成时任何台账命中都视为他批（保守拒绝）。wrapper 钉覆盖 monorepo 源权威；ops 副本 `dataops/infra/docker-workspace/build-workspace-final.sh` 带同一 errexit，ops 侧已纠。漂移债条目保持 open 直到正规 switch 关闭，半截晋升不会被静默遗忘。

## Testing

`scripts/deploy/check-staged-attribution.spec.mjs` 覆盖他批命中拒绝、本批/无归属分离、前缀边界与精确文件匹配、无批名保守模式、空/缺台账守卫。`scripts/deploy/build-workspace-image.spec.mjs` 的 wrapper errexit 块钉全部七个 wrapper 并拒六个漏 errexit 夹具。漂移债判据由 plus-204 switch 时 `check-deploy-pins.mjs` 实证（lead 确认）。

## Related

[长任务介入执行面](2026-12-15-long-task-intervention-execution-face.zh.md)拥有暴露这些缺口的介入；[构建时长预算](2026-12-15-build-duration-budget-base-reuse.zh.md)为共享台账的第三项已批提案。
