# Agent Note：Plus carrier 暂存依赖：apply 拥有恢复，构建器保留临时重复

Status: implemented

[English](2026-12-15-carrier-staged-dep-ownership.md) | 中文

## Problem

registry 发布流随 tarball 携带按 edition 的 profile lockfile，其中排除 carrier @sparkelf/dsh-plus self-pin，因为生成 lockfile 时待发布版本尚未上 registry（[install-merge wave note](2026-12-14-install-merge-wave-lockfile-abi-gate.zh.md) 拥有 excludeCarrierSelfPin 与 file: integrity 不可能性）。四个事实相互拉扯：

- 随带 lockfile 与 edition manifest 不得 pin carrier（scripts/release/rehearse-release.mjs 的 auditEditionManifest 报 carrier-self-pin finding），但 profile 以该 carrier 为启动器发行版。
- packages/bundle/plus/src/apply.ts 的 projectBundleVersions 必须为 bundle lock 解析 carrier 版本，但 carrier 既非 profile manifest 依赖又非 official workspace roster 包；构建器手工暂存到 node_modules/@sparkelf/dsh-plus（build-personal-release.sh：registry npm pack 或 local-dist pack；apply-plus.sh：解包已安装 distribution）。
- frozen install（pnpm install --frozen-lockfile --offline）因 lockfile 排除而视暂存 carrier 为多余，移入 node_modules/.ignored。
- carrier 丢失缺陷与 bundle 解析拒绝同根：apply 在 projectBundleVersions 内抛、未返回，构建器侧 apply 后恢复（#1004）在 frozen 路径从未跑。

暂存 carrier 保证无单一所有者时，frozen 流的每个消费者都重新撞同一失败，两份构建器恢复副本独立于其所重复的 apply pass 漂移。

## Decision

**dsh-plus apply 单一拥有暂存 carrier 保证；构建器恢复副本为 belt-and-braces 重复，待去重批移除。** 契约：构建器暂存的 carrier 在 linkOfficialPackages 与 projectBundleVersions 运行时必须在 node_modules/@sparkelf/dsh-plus 在场，由 apply 保证。runApply 在 applySelectedPatches（frozen install）后、link 与 bundle lock 前调 restoreStagedCarrier（#1008）：目标缺失且 node_modules/.ignored 存在时移回，幂等。projectBundleVersions 对既非 manifest 依赖又非 roster 包的 bundle，若暂存 node_modules/<name>/package.json 存在则从中解析，否则拒绝。

构建器暂存仍是喂给 apply 的交付步骤，不是第二个恢复所有者。build-personal-release.sh 与 apply-plus.sh 的 apply 后恢复（#1004）降为 belt-and-braces 幂等守卫：它重复 restoreStagedCarrier、不带所有权，去重实现批拥有其移除连同 build-release-scripts.spec.ts 断言改靶。该批落地前，重复是刻意且已标注的。

## Alternatives considered

**install 后把 carrier 以 file: 暂存依赖重添 profile manifest。** 拒绝：改 manifest/lockfile 契约面——随带 lockfile 排除 carrier，重添它的 manifest 有 ERR_PNPM_OUTDATED_LOCKFILE 拒绝风险——且临时 tarball 记录的 file: integrity 永不能匹配内含 lockfile 的已发布 tarball。在 apply 内解析暂存 manifest 保持 frozen 契约完整，是更小的改动。

**让每个构建器各自恢复 carrier。** 拒绝：两份恢复副本是重复所有权，独立于 apply pass 漂移，且 apply 后恢复太晚——apply 在 bundle lock 内抛、未返回（0.2.9-alpha.284 frozen 失败）。apply 内单一恢复点覆盖 frozen 流所有消费者含未来消费者；构建器副本仅作已标注 belt-and-braces 存活至去重批移除。

## Consequences

- 同根缺陷对无法经 frozen 流再发：carrier 在 bundle lock 前恢复，check-deploy-pins 在 apply 后找到它，manifest、roster、node_modules 三者皆无的 bundle 仍响亮拒绝。
- 构建器恢复副本是显式重复所有权债：去重实现批拥有其移除与 spec 改靶，registry-flow 回归门批拥有 inventory-diff 钉（单一恢复点在 apply、构建器无重复），防 re-fork 静默丢修复，与 patchSet inventory 守卫同型。
- 此处单一所有权呼应 patch 模型一文件一所有者规则（保零 fuzz 重放干净，[session-query official-base note](../bug-fix/2026-12-14-session-query-patch-official-base.zh.md)）；共享 carrier manifest 本身在发布 bump 暂存它时仍受 [shared-manifest 提交归属核对](2026-12-15-shared-manifest-commit-ownership-check.zh.md) 约束。

## Testing

packages/bundle/plus/tests/apply.spec.ts 钉 manifest 排除 self-pin 时从 node_modules 解析暂存 carrier、缺失 bundle 仍拒、源序（install→restoreStagedCarrier→linkOfficialPackages）＋幂等 .ignored 恢复。scripts/deploy/build-release-scripts.spec.ts 按现状钉两份构建器恢复副本；去重批把这些断言改靶单一恢复点。宿主 release 建 frozen apply install＋projectBundleVersions＋check-deploy-pins 为端到端回归门。

## Related

[apply 暂存 carrier 解析 note](../bug-fix/2026-12-15-plus-apply-staged-carrier-resolution.zh.md) 拥有 apply 内恢复与暂存 manifest 解析机制（#1008）；[frozen fetch isolated-linker note](../bug-fix/2026-12-15-plus-frozen-fetch-isolated-carrier-restore.zh.md) 拥有 fetch linker 与已落地的构建器侧恢复（#1004）；本 note 是两者之上的唯一所有权权威。[install-merge 回归 apply note](2026-12-14-plus-install-merge-return-apply.zh.md) 拥有 apply 单次安装 pass 与 edition 投影，[install-merge wave note](2026-12-14-install-merge-wave-lockfile-abi-gate.zh.md) 拥有 carrier self-pin 排除理由。