# Agent Note: 把 monorepo 远程历史清零重建到单一 orphan root

Status: implemented

[English](2026-12-12-monorepo-history-reinit.md) | 中文

## Problem

SparkElf/deepseek-harness-plus 远程带着完整的合并前开发历史：fork、monorepo 重新 fork 与 alpha 发布列车累积出 91 个分支、177 个 tag。用户拍板（2026-12-10）把远程历史清零到一条干净 master，让公开仓不再暴露这段累积的开发记录，同时本地留全量备份供回滚。只删分支去不掉 master 自身的历史，而 master 的服务端 ruleset 禁止强推，所以重建需要一个 orphan root 提交加一段短暂、可审计的 ruleset 绕过。

## Decision

远程 master 重建为单一 orphan 提交，其 tree 与清零前 master  tip 逐字节全等（本地以分支 `backup/pre-reinit-20261212` 保全）。root 用 `git commit-tree master^{tree}` 创建，只写一个 commit 对象、不动任何工作树与 index，作者 SparkElf，subject「chore: 历史清零重建（用户批；全量 bundle 备份在案）」并带 provenance body。任何破坏步骤之前先做并验证全量 `git bundle create --all` 备份（`monorepo-history-pre-reinit-20261212.bundle`，sha256 `f74890d72fb271a7d6a2c9400c58bb4a30668be0532a52e46a5cf7fa01cb40d5`）；旧 master、三个 detached worktree HEAD 与全部九条 stash 固化在绝不 push 的本地 `refs/backup/reinit-20261212/*`。master ruleset `plus-main-protection` 仅在 force-push 窗口内置 `enforcement=disabled`，推完立即恢复 `active` 并与存证的变更前 JSON 逐字段核验。`git push --force-with-lease` 把远程 master 改写到 orphan root（tag `plus260-source-base`）；本地 master 移到同一 root，因 tree 全等工作树零变化。远程 tag 收敛到 `plus260-source-base` 重指新 root——其唯一活消费者是 `downstream/tools/downstream.mjs sync` 与 `prepare-inputs.sh`——其余 176 个 tag 删除。删 87 个非 master 分支（73 个有 merged PR，14 个版本全部落后 master 的已取代 pin 分支）；保留 master 与三个 orphan 资产分支（`env-default-mount-verify-assets`、`qwen4-4e97-assets`、`scene-membership-semantic-assets`），因为它们承载上传的 PR 证据图片。源基线 pin 重锚到新 root：`downstream/upstream.lock.json`、`packages/bundle/plus/package.json`（`dshPlus.sourceBase.revision`）以及 `images/workspace` 下的 `DSH_SOURCE_REVISION` fallback（`inputs.lock.json` supply 文本、`docker-bake.hcl`、`build-plus-staged.sh`、`Dockerfile.plus-cli-src` 并刷新其 mirrored digest）；`build-workspace-final.sh` 里陈旧的 better-sidebar vendor 名对齐到 `0.33.0-sparkelf.1`；retire-three-baked-plus-patches 笔记里两处 prose commit-hash 引用改成 tag 表述，使 `verify-repository-references` 在备份 refs 仍保留旧对象可解析的本地保持绿。

## Alternatives considered

**在主工作树里 orphan checkout。** `git checkout --orphan` 加提交能得到同一 root，但会切主仓分支、可能扰动未提交的在途构建产物；`commit-tree` 不动任何工作树，故胜出。

**连 plus260-source-base 一起删全部 tag。** `downstream.mjs sync` 要把该 tag 解析到 lock revision，`prepare-inputs.sh` 默认取它，删了会断 workspace 源拉取；把它重指新 root 既保住活消费者又去掉 176 个历史 tag。

**保留 master 历史只删分支和 tag。** 那会把累积的开发记录留在 master 上，正是用户要去掉的；orphan root 是去掉 master 自身历史的唯一办法。

**不动 ruleset 直接强推。** `non_fast_forward` 与 `pull_request` 规则加仅 pull_request 的 bypass 会在服务端拒（GH013）；短暂、可审计、推完即恢复的 enforcement disable 是受支持路径。

## Consequences

公开远程不再暴露合并前历史；全新克隆只看到一个 root 提交。回滚在本地完整保全：已验证的 bundle 加备份 refs，经同样短暂的 ruleset 绕过与 force-with-lease 推回清零前 tip 即可恢复旧 master。CI 实质不受影响：`release.yml`/`release-vendor.yml` 的 master-push rehearsal 不校验 tag（`verifyTag` 仅在 `RELEASE_PUBLISH` 下跑），`ci.yml` 仅 PR 触发且 `fetch-depth: 0`，现在只拉一个提交。在役的 plus-199 release mirror 读已构建 `lib/`、不依赖 git history，故 3080 不受影响（不重启、不切 pin）。代价：远程 tag 与分支 provenance 没了（只留在本地 bundle），且本地对象库经备份 refs 仍保留旧历史，所以 prose 必须不再含可解析的旧 commit hash——笔记引用因此改成 tag 表述。

## Verification

`git bundle verify` 报 complete history，从 bundle fetch 旧 master 能逐字节复现清零前 tip。改写后 `git ls-remote` 显示 master 在 orphan root、四个 head（master 加三个资产分支）、一个 tag（`plus260-source-base` 在 root）。恢复后的 ruleset 与存证的变更前 JSON 在 name、target、source_type、source、enforcement、conditions、rules、bypass_actors 上全等。重锚后本地门跑绿：`verify-repository-references`、`downstream/tools/downstream.mjs sync`（tag 解析到 lock revision 等于 sourceBase）与 `images/workspace/scripts/check-parity.sh`。

## Related

- [退役被收编进 master 的三个 Plus 补丁](2026-12-11-retire-three-baked-plus-patches.zh.md)——本次把其 prose 引用从旧源基线 commit hash 改成 `plus260-source-base` tag 表述。
