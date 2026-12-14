# Agent Note：共享 manifest 提交须逐行核归属

Status: implemented

[English](2026-12-15-shared-manifest-commit-ownership-check.md) | 中文

## Problem

0.2.9-alpha.284 bump 提交为版本递增 staged packages/bundle/plus/package.json，但该工作树文件同时携带并行会话在途改动——把 @sparkelf/dsh-cockpit-3d-generator profile pin 从已发 0.1.2 抬到未发 0.1.3。整文件 staged 把他会话 pin 改动与 bump 一并 committed。master 遂声明 cockpit 0.1.3 而 registry 最新 cockpit 0.1.2，carrier lockfile 生成以 ERR_PNPM_NO_MATCHING_VERSION 拒绝——半截晋升由该提交引入，非 cockpit 会话。既有规则已要求确认 staged 文件归属、绝不提交他会在途改动；本次为实证违例。

## Decision

**为单一改动 staged 的共享 manifest 提交前须逐行 diff 核归属，pin 只可指名已发布版本。** remediation 仅回退 carrier cockpit pin 到已发 0.1.2，保留并行会话 downstream cockpit worktree 意图不动（其发布 0.1.3 时再抬 pin）。触及他会话正在编辑的 manifest 的 release bump 须隔离自身 hunk（部分 staged 或合入基线的净 worktree），而非 staged 整共享文件。

## Alternatives considered

**等并行 cockpit 会话发布 0.1.3。** 拒绝：其为 lead 无法令的独立会话，耗时不可控，master 期间持续半截晋升。

**连 downstream cockpit worktree 文件一并回退。** 拒绝：那会触他会话在途意图；仅我误提交的 carrier pin 是我可纠正的。

## Consequences

- master carrier pin 与已发 registry 版本一致；lockfile 生成解析每个 pin。
- 并行 cockpit 会话保留其未提交 0.1.3 意图，发布后自行抬 pin。
- remediation 后 bump 提交 diff 可审为纯版本。

## Testing

verify-plus-governance 与 carrier lockfile 生成（generate-profile-lockfile）对 registry 解析 cockpit pin；回退恢复无 ERR_PNPM_NO_MATCHING_VERSION 生成。教训为程序性（提交归属）；既有 AGENTS 规则现由机械 staged 归属核对（`scripts/deploy/check-staged-attribution.mjs`，spec `scripts/deploy/check-staged-attribution.spec.mjs`）支撑，lead 集成前命中他批在途前缀的 staged 路径即拒。

## Related

[release bump 流](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-frozen-fetch-isolated-carrier-restore/guide.zh.md) 消费 carrier manifest；本 note 拥有保持其 pin 与已发版一致的提交归属纪律。
