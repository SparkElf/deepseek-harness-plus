# Agent Note：Plus carrier 暂存依赖：由 apply 负责恢复，构建器保留临时重复代码

Status: implemented

[English](2026-12-15-carrier-staged-dep-ownership.md) | 中文

## Problem

registry 发布流程随 tarball 携带按 edition 生成的 profile lockfile，其中排除了 carrier `@sparkelf/dsh-plus` 的自身版本锁定（self-pin），因为生成 lockfile 时待发布的版本还不在 registry 上（[install-merge wave note](2026-12-14-install-merge-wave-lockfile-abi-gate.zh.md) 说明了 `excludeCarrierSelfPin` 以及 `file:` 完整性无法成立的原因）。四件事互相冲突：

- 随包锁文件和 edition manifest 不能固定 carrier 的版本（`scripts/release/rehearse-release.mjs` 的 `auditEditionManifest` 会报告 `carrier-self-pin` 问题），但 profile 又要以这个 carrier 作为启动发行版。
- `packages/bundle/plus/src/apply.ts` 的 `projectBundleVersions` 必须为 bundle lock 解析 carrier 版本，但 carrier 既不是 profile manifest 的依赖，也不是官方 workspace 名单（roster）里的包；构建器就手工把它暂存到 `node_modules/@sparkelf/dsh-plus`（`build-personal-release.sh`：从 registry `npm pack` 或本地 dist 打包；`apply-plus.sh`：解开已安装的 distribution）。
- 冻结安装（`pnpm install --frozen-lockfile --offline`）因为锁文件里没有 carrier，把暂存的 carrier 当作多余文件，移进 `node_modules/.ignored`。
- carrier 丢失和 bundle 解析被拒是同一个原因：apply 在 `projectBundleVersions` 里抛错、没有返回，所以构建器在 apply 之后做的恢复（#1004）在冻结安装路径上从来没执行。

如果暂存 carrier 的保证没有单一负责人，每个走冻结安装流程的使用者都会再撞上同一个失败，两个构建器里的恢复副本也会和它们重复的 apply 流程各自变化、出现差异。

## Decision

**`dsh-plus apply` 单独负责保证暂存 carrier 存在；构建器里的恢复副本是额外的保险重复，等去重批次删除。** 约定：构建器暂存的 carrier 在 `linkOfficialPackages` 与 `projectBundleVersions` 运行时必须在 `node_modules/@sparkelf/dsh-plus` 存在，由 apply 保证。`runApply` 在 `applySelectedPatches`（冻结安装）之后、link 和 bundle lock 之前调用 `restoreStagedCarrier`（#1008）：目标位置缺失且 `node_modules/.ignored` 里存在时把它移回，重复执行结果相同。`projectBundleVersions` 对既不是 manifest 依赖也不是 roster 包的 bundle，如果暂存的 `node_modules/<name>/package.json` 存在就从它解析版本，否则拒绝。

构建器暂存仍是把 carrier 交给 apply 的前置步骤，不是第二个负责恢复的地方。`build-personal-release.sh` 与 `apply-plus.sh` 在 apply 之后的恢复（#1004）改为额外的重复保险：它重复调用 `restoreStagedCarrier`，不承担保证责任，去重实现批次负责删除它，并同时改掉 `build-release-scripts.spec.ts` 里对应的断言目标。该批次完成前，这份重复是刻意保留并已注明的。

## Alternatives considered

**安装后把 carrier 作为 `file:` 依赖重新加回 profile manifest。** 拒绝：这会改变 manifest 与锁文件的既有约定——随包锁文件排除了 carrier，再把它加回 manifest 有触发 `ERR_PNPM_OUTDATED_LOCKFILE` 拒绝的风险——而且临时 tarball 记录的 `file:` 完整性永远不可能匹配随包锁文件所在的已发布 tarball。在 apply 内解析暂存 manifest 能保持冻结安装的约定不变，改动也更小。

**让每个构建器自己恢复 carrier。** 拒绝：两份恢复副本是重复实现，会和 apply 流程各自变化；而且 apply 后的恢复太晚——apply 在 bundle lock 内抛错、没有返回（0.2.9-alpha.284 冻结安装失败）。apply 内一个恢复点覆盖冻结安装流程的所有使用者，包括以后新增的；构建器副本只作为已注明的额外保险保留到去重批次删除它们。

## Consequences

- 同一原因造成的两个缺陷不会再通过冻结安装流程复发：carrier 在 bundle lock 前恢复，`check-deploy-pins` 在 apply 后能找到它；manifest、roster、`node_modules` 三处都没有的 bundle 仍然会明确报错拒绝。
- 构建器里的恢复副本是明确标注的重复实现，等待清理：去重实现批次负责删除它们并改动对应测试，registry-flow 回归检查批次负责在汇总清单里加一条差异检查（只有 apply 一个恢复点、构建器没有重复），防止 re-fork 时悄悄丢掉修复，和 patchSet 清单检查的做法相同。
- 这里只保留一个负责方的做法，对应补丁模型里「一个文件只有一个所有者」的规则，目的是让补丁能直接套在官方源码上、重放时无需人工调整（[session-query official-base note](../bug-fix/2026-12-14-session-query-patch-official-base.zh.md)）；共享 carrier manifest 本身在发布版本递增提交暂存它时，仍受 [shared-manifest 提交归属核对](2026-12-15-shared-manifest-commit-ownership-check.zh.md) 约束。

## Testing

`packages/bundle/plus/tests/apply.spec.ts` 固定检查：manifest 排除 self-pin 时从 `node_modules` 解析暂存 carrier、bundle 缺失时仍然拒绝、执行顺序（install→`restoreStagedCarrier`→`linkOfficialPackages`）以及从 `.ignored` 恢复可重复执行。`scripts/deploy/build-release-scripts.spec.ts` 按当前实现固定检查两个构建器里的恢复副本；去重批次会把这些断言改为检查唯一的恢复位置。宿主 release 构建时的冻结 apply 安装、`projectBundleVersions` 和 `check-deploy-pins` 一起构成端到端回归检查。

## Related

[apply 暂存 carrier 解析 note](../bug-fix/2026-12-15-plus-apply-staged-carrier-resolution.zh.md) 说明了 apply 内的恢复与暂存 manifest 解析机制（#1008）；[frozen fetch isolated-linker note](../bug-fix/2026-12-15-plus-frozen-fetch-isolated-carrier-restore.zh.md) 说明了 fetch linker 与已实现的构建器侧恢复（#1004）；本 note 是两者之上的唯一归属依据。[install-merge 回归 apply note](2026-12-14-plus-install-merge-return-apply.zh.md) 说明了 apply 的单次安装流程与 edition 投影，[install-merge wave note](2026-12-14-install-merge-wave-lockfile-abi-gate.zh.md) 说明了排除 carrier self-pin 的原因。
