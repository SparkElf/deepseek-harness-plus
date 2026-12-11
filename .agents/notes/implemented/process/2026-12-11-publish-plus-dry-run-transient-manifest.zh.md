# Agent Note: publish-plus 瞬态重写源码 manifest，该窗口内禁提交

Status: implemented

[English](2026-12-11-publish-plus-dry-run-transient-manifest.md) | 中文

## Problem

`scripts/release/publish-plus.mjs` 在构建打包期间把 `packages/bundle/plus/package.json` 顶层 `dependencies`、`peerDependencies`、`devDependencies`、`optionalDependencies` 从 workspace 协议瞬态重写为精确 pin，结束后恢复 workspace 形态。alpha.260 批在该瞬态窗口内 staged/commit，把 exact 形态捕获进 #869，而随同提交的 `pnpm-lock.yaml` 保持 workspace 形态——即 master/#782 的权威状态。七个依赖 specifier 不符使 CI 四个 job（Dependency layout、Pack npm tarballs×2、contract gates、declarations after）在 `Install (immutable)` 步报 `ERR_PNPM_OUTDATED_LOCKFILE`，并会使 mirror 构建的 frozen install 失败。

## Decision

Plus bundle 运行时依赖四节的权威源码形态是 workspace 协议；publish-plus 的精确 pin 重写是打包期瞬态，绝非提交目标。publish-plus（干跑或正式）运行期间禁 staged/commit。结束后先核 `git status` 确认 manifest 已恢复 workspace 形态、树干净再提交；恢复目标是 master 的 workspace 形态，而非已捕获瞬态的提交。编辑 profile 依赖的发布 bump PR 须从已提交 manifest 再生 lockfile，并在 push 前证明 `pnpm install --frozen-lockfile` 通过，使 manifest 与 lockfile 一致。#870 把四节恢复 pre-PR workspace 形态，version/sourceBase/pins/patchSet 不变，frozen install 转绿。

## Alternatives considered

- 提交 exact 形态并把 lockfile 改写为 exact：拒——workspace 协议是 master/#782 权威，`check-workspace-constraints.ts` 对成员引用强制要求；源码 manifest 写精确 pin 会重新红 constraints。
- 干跑后用 `git checkout` 把 manifest 恢复到已提交状态：当已提交状态本身捕获了瞬态时拒——那恢复的是错误而非权威。

## Consequences

发布 bump PR 携带 frozen-lockfile 证明，发布窗口为禁提交区。alpha.260 批 REPORT 在交接旁记录同一教训。

## Verification

#870 后 `pnpm install --frozen-lockfile --ignore-scripts --offline` 绿（6s，exit 0）；恢复的四节与 pre-PR master 形态逐字节一致，version/sourceBase/pins/patchSet 不变。

## Related

- [DataOps web profile 同步契约](2026-12-11-dataops-web-profile-sync-contract.zh.md)——同一 alpha.260 批的 profile 同步调和。