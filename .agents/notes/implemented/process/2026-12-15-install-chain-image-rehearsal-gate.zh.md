# Agent Note：install-chain 改动合入前预演 team 镜像

Status: implemented

[English](2026-12-15-install-chain-image-rehearsal-gate.md) | 中文

## Problem

自 #931 起 install-chain 改动合入前未跑过完整 team 镜像构建，每个安装缺陷都在生产镜像批以一轮串行修-建-重试暴露：#974–#1004 缺陷波（pnpmfile 校验和分叉、tsbuildinfo 残留跳 emit、third-party 补丁生成期不物化、fetch 先于补丁物化、hoisted fetch ENOENT、carrier 滞留 .ignored）每个都花一次完整镜像构建才发现。hosted CI 刻意快（2 job、15min 帽），每 PR hosted 镜像构建不是受支持的解法。

## Decision

治理提案 B（用户 2026-12-15 批准）新增合入前本机预演门，三部分。

`scripts/ci-pr-scope.mjs` 发布 `install-chain`：对钉死的路径清单 any-match（`apply.ts`、`profile.ts`、`profile-pnpmfile.ts`、`install-merge.spec.ts`、`profile-lockfile/**`、`generate-profile-lockfile.mjs` 及其 spec、`build-personal-release.sh`、`build-release-scripts.spec.ts`、`apply-plus.sh`、`Dockerfile.plus-cli-src`）。`base-upgrade` 标签强制命中，因 source-base 推进重跑镜像整个源安装；显式 `install-chain` 标签让作者断言清单外安装面；`bump-only` 不能隐藏清单内路径。`scripts/ci-pr-scope.spec.ts` 逐路径钉准入与拒绝邻居。

`scripts/deploy/rehearse-team-image.mjs` 在 `serial-heavy --heavy` 下跑全链（不新建并发锁）：preflight（clean tracked tree 使证据绑 HEAD、docker 可达、base 镜像在场、sourceBase/upstream-lock 一致）→ 单源 carrier 打包（`publish-plus.mjs --dry-run --pack-out`，完整消费 lockfile 生成器与 pnpmfile 模板；`--tarball` 复用已打包候选）→ `prepare-inputs.sh --public` 以 `file://` 源仓库 → base 镜像别名进预演命名空间＋`SKIP_BASE=1 build-workspace-final.sh`（source 相位、profile 相位 frozen apply 含 carrier 恢复、构建内 stage gates、runtime 层）→ verify 子集（`verify-runtime-paths.sh`＋`verify-workspace-image.mjs` 含镜像内 boot 探针）→ evidence JSON 归档 `$DSH_HOME/evidence/gov-b-image-gate/`，绑 head sha、carrier sha256、base/plus/final 镜像 id。任一相位失败或阻塞即非零退出：红即禁合。

ci.yml `pr-scope` job 发布 `Install-chain rehearsal` commit status：非 install-chain PR 直接 success；install-chain PR 保持 pending，直到 `rehearse-team-image.mjs --post-status` 对同一 head sha 报判定（绿 success、红 failure；gh 发布失败把绿翻红）。不新增 hosted 重 job。master ruleset 第三必需检查仅为提案（`/root/.dsh/evidence/gov-b-image-gate/ruleset-proposal.diff` 向 ruleset 20839256 追加该 context，其余逐字保留）；PUT 须 lead 转用户批。批准前该 context 只报告不必需。

与提案 A 门的分工：B 合入前预演镜像面（源 tarball＋carrier＋镜像 apply 链）；A 发布前预演 registry 面（tarball frozen-apply＋绑发布的 boot 证据）。B 的 carrier 打包复用 A conductor 消费的同一条单源发布器；互不替代。

## Alternatives considered

**每 PR hosted 镜像构建。**拒：破坏刻意快的 CI 预算；镜像构建重且宿主特定（Docker Desktop VM、locked pnpm 缓存挂载）。

**workflow_dispatch CI 预演 job 作必需检查。**缓：本机 serial-heavy 门是最小受支持改动；dispatch job 仍是可选后续，且仍需证据发布方。

**lefthook pre-push 提醒注入**（提案 B 第三条）。缓至后续批：宿主 wrapper 是共享工具，本批批准的交付清单为预演入口、分类器、spec、Note、ruleset 提案。

## Consequences

- install-chain PR 带可见 pending 检查，直到绿预演绑定其 head sha；rebase 使证据失效（strict up-to-date 政策）须重跑。
- 预演 tag 只落 `dataops-ai-workspace-rehearsal`；生产与 candidate 命名空间被拒，预演绝不覆盖发布 tag 或 candidate release binding。
- `--admin` agent 波次合并路径仍可越 ruleset；红即禁合纪律由 lead 合序执行。
- evidence JSON 归档完整绑定；commit status 描述为其在 PR 面的摘要。

## Testing

`scripts/ci-pr-scope.spec.ts` 钉每个准入 install-chain 路径、拒绝邻居、标签语义与 ci.yml 发布接线（共享 context 常量、pending/success 分支、无 hosted docker 作业）。`scripts/deploy/rehearse-team-image.spec.mjs` 以注入 runner 测入口：绿路径命令/env 接线与证据绑定，加负对照（dirty tree、base 缺失、docker 不可达、禁命名空间、pin 不一致、pack/prepare/build/verify 失败阻塞下游相位、复用 tarball 身份、dry-run 零构建、status 发布绿/红/gh 失败）。删 `apply.ts` 模式的变异检查使分类器 spec 红；真实 CLI 对 candidate 与生产命名空间归档红证据。

## Related

- [Release rehearsal conductor](2026-12-14-release-rehearsal-conductor.zh.md)——提案 A 的 registry 面 conductor。
- [Release and image gates shift left](2026-12-14-release-and-image-gates-shift-left.zh.md)——预演消费的构建内 stage gates。
- [Master ruleset align real checks](2026-12-14-master-ruleset-align-real-checks.zh.md)——本提案扩展的两检查基线。
