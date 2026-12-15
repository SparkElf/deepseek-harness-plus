# Agent Note：治理自动检查的三项措施（已暂存改动归属、构建包装脚本遇错即停、手改运行中文件遗留问题的确认）

Status: implemented

[English](2026-12-15-governance-mechanical-remedies.md) | 中文

## Problem

四类任务安排失误在 `~/.dsh/AGENTS.md` 里已有规定，但没有自动检查手段，规则仍然被违反：personal 284 的版本递增提交把 cockpit 会话在途的 carrier pin 一起提交了，尽管「已暂存改动归属」规则已经存在（[共享 manifest Note](2026-12-15-shared-manifest-commit-ownership-check.zh.md) 记录了这次违例和补救）；team 构建的包装脚本漏了 `set -e`，构建出无效的 v2 镜像（ops 侧已纠正）；先后两次手改正在运行的 plus-203 profile pin（better-sidebar .2→.1），留下了待纠正的问题，却没有何时算纠正完成的判定标准。只靠提交时人自己去记，规则仍会失守。

## Decision

三项自动检查支撑已有规则，每项都是 lead 在检查点的例行工作加一张最小记录表，不新建 hook 系统。

1. **已暂存改动的归属核对。** 集成或合并 PR 前，lead 运行 `scripts/deploy/check-staged-attribution.mjs --batch <集成批名>`：把 `git diff --cached --name-only -z`（或通过 `--files-from` 传入的 PR 改动文件清单）与 `/root/.dsh/evidence/governance-ledger/inflight-paths.tsv`（批名→该批负责的路径前缀）对照。已暂存路径命中别的批正在改的前缀就拒绝（exit 1），并指出属于哪个批；lead 不碰、不提交，上报协调。记录文件缺失或没有归属行时 exit 2，不允许空检查通过。这就把 [共享 manifest Note](2026-12-15-shared-manifest-commit-ownership-check.zh.md) 里逐行确认归属的规则交给脚本自动执行。
2. **构建包装脚本必须启用 errexit。** `scripts/deploy/build-workspace-image.spec.mjs` 检查 `images/workspace/scripts/*.sh` 下每个构建包装脚本都启用了 errexit（`set -e` / `-euo pipefail` / `-o errexit`），并用反例测试证明检测脚本会拒绝漏掉 `-e` 的包装脚本（对应那次无效 v2 镜像事故）。`context/` 下的运行时入口不在这个检查范围内：`dataops_workspace_entrypoint.sh` 只设置 `set -u`，这样非关键 sidecar 失败不会让容器退出。
3. **确认手改运行中文件留下的问题已纠正。** `/root/.dsh/evidence/governance-ledger/drift-debt.tsv` 在当轮登记每次手改正在运行的 pin/libs。算已纠正的条件：下一次正规 switch 后，`scripts/deploy/check-deploy-pins.mjs` 通过，**并且**出问题的包在 profile pin 与已安装 libs 中版本一致；由 lead 确认、记下证据路径、回报用户。只有正规 switch 才能确认问题已纠正并关闭记录；再次手改不算。两条仍未关闭的记录（better-sidebar .2→.1，时间约 21:59 与 23:32:33，线索为 lead 自报、profile mtime 与 `/root/.dsh/backups/profile-package-json-pre-relief-215844.json`）预计在 plus-204（285）正规 switch 时关闭。

## Alternatives considered

**为已暂存改动的归属新建 git hook 系统。** 拒：lead 已有合并顺序的例行流程；检查点核对脚本加最小记录表不增加 hook 机制，复用现有的 `git diff --cached` 证据。

**只归档手改留下的问题，不规定怎样算已纠正。** 拒：`check-deploy-pins` 已经校验 pin、lib、bundle 三处一致；把关闭条件定为它通过 **并且** pin==libs，才能在收尾时核对问题是否真的解决，而不是靠记忆。

## Consequences

在途批次的路径记录表由 lead 维护；未登记的批不带 `--batch` 集成时，任何命中记录表的路径都按「属于别的批」处理（偏保守地拒绝）。包装脚本要求覆盖 monorepo 里的权威源码；ops 侧的副本 `dataops/infra/docker-workspace/build-workspace-final.sh` 带同样的 errexit 设置，已在 ops 侧纠正。手改问题记录保持未关闭，直到正规 switch 把它关掉，这样「只改版本号、不装新包、不检查、不重启的升级」不会被悄悄忘掉。

## Testing

`scripts/deploy/check-staged-attribution.spec.mjs` 覆盖：命中别的批时拒绝、本批与无归属路径分开处理、路径前缀边界与精确文件匹配、不带批名时的保守模式、记录文件为空或缺失时的拦截。`scripts/deploy/build-workspace-image.spec.mjs` 的 wrapper errexit 部分要求全部七个包装脚本都通过，并拒绝了六个缺少 errexit 的测试样例。手改问题确认规则由 plus-204 switch 时的 `check-deploy-pins.mjs` 实际验证（lead 确认）。

## Related

[任务超 30 分钟介入办法](2026-12-15-long-task-intervention-execution-face.zh.md) 描述了暴露这些缺口的介入；[构建时长预算](2026-12-15-build-duration-budget-base-reuse.zh.md) 是共享同一张记录表的第三项已批准提案。
