# Agent Note：提交共享 manifest 前必须逐行确认改动归属

Status: implemented

[English](2026-12-15-shared-manifest-commit-ownership-check.md) | 中文

## Problem

0.2.9-alpha.284 的版本递增提交把 `packages/bundle/plus/package.json` 放进了暂存区，但该工作树文件里同时带着另一个并行会话尚未提交的改动——把 `@sparkelf/dsh-cockpit-3d-generator` 的 profile pin 从已发布的 0.1.2 改成尚未发布的 0.1.3。整个文件一暂存，就把另一个会话的 pin 改动和版本递增一起提交了。于是 master 声明 cockpit 0.1.3，而 registry 上最新的 cockpit 还是 0.1.2，carrier 锁文件生成以 `ERR_PNPM_NO_MATCHING_VERSION` 拒绝——这个只改版本号、不装新包、不检查、不重启的升级是由这次提交引入的，不是 cockpit 会话引入的。原有规则已经要求提交前确认暂存文件的归属、绝不提交别的会话正在改的内容；这次就是实际发生的违例。

## Decision

**为某一项改动把共享 manifest 放进暂存区时，提交前必须逐行对照 diff 确认归属，pin 只能指向已发布的版本。** 补救只把 carrier 里的 cockpit pin 改回已发布的 0.1.2，保留并行会话在 downstream cockpit worktree 里的改动意图不动（它发布 0.1.3 时自己再把 pin 改上去）。如果一次版本递增要碰到另一个会话正在编辑的 manifest，就必须只暂存自己那部分改动（部分暂存，或在一个干净的、基于合并后基线的 worktree 里改），不能把整个共享文件暂存。

## Alternatives considered

**等并行 cockpit 会话发布 0.1.3。** 拒绝：那是一个 lead 无法指挥的独立会话，时间不可控，master 在等待期间会一直处于「只改版本号、不装新包、不检查、不重启」的状态。

**连 downstream cockpit worktree 里的文件一起回退。** 拒绝：那会动到另一个会话正在进行的改动；只有我误提交的 carrier pin 是应该由我更正的。

## Consequences

- master 上的 carrier pin 与已发布的 registry 版本一致；锁文件生成能解析每个 pin。
- 并行 cockpit 会话保留其未提交的 0.1.3 改动，发布后自行修改 pin。
- 补救后，这次版本递增提交的 diff 可以核对为只包含版本号变化。

## Testing

`verify-plus-governance` 和 carrier 锁文件生成（`generate-profile-lockfile`）会按 registry 解析 cockpit pin；回退后恢复为不报 `ERR_PNPM_NO_MATCHING_VERSION` 的生成。这是流程上的教训（提交归属）；现在原有 AGENTS 规则由自动的已暂存改动归属检查（`scripts/deploy/check-staged-attribution.mjs`，测试 `scripts/deploy/check-staged-attribution.spec.mjs`）保障，lead 集成前如果已暂存路径命中别的批正在改的前缀就会拒绝。

## Related

[release 版本递增流程](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-frozen-fetch-isolated-carrier-restore/guide.zh.md) 会读取 carrier manifest；本 note 规定了提交归属规则，保证其中的 pin 与已发布版本一致。
