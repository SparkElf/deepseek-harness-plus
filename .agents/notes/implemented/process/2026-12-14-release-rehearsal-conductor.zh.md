# Agent Note: 发布预演 conductor

Status: implemented

[English](2026-12-14-release-rehearsal-conductor.md) | 中文

## 问题

Plus 发布波的 chicken-egg 缺陷此前每轮串行只暴露一个：members 先于 lockfile 发布、carrier 自 pin 在发布前从 registry 解析、police edition 的相对 `file:` 规格从安装 tmp 目录解析、apply 路径 repoint 缺 member tarball、303 launch-token 交换被误读、tarball 内携带未发布 pin。每轮代价一个 fix PR＋CI＋merge＋retry（约 20–30 分钟）；本会话损失六轮。各 publisher 与 gate 孤立看都正确——缺的是单次隔离跑全链、对着已打包产物一次暴露所有 join 缺陷。

## 决策

[scripts/release/rehearse-release.mjs](../../../../scripts/release/rehearse-release.mjs)（`pnpm run release:rehearse`）是一个 conductor，复用单源 publisher 与 gate，绝不重打包或重实现：

1. pack-members——对每个 plus-line member（release-wave.mjs 的 `pluginDirectories`＋`plusMemberDirectories`）跑 `plugins/publish-package.mjs --dry-run --pack-out`，逐个收集失败。
2. pack-dist——`publish-plus.mjs --dry-run --pack-out` 构建、跑 governance、生成各 edition lockfile、打包并验证 payload；tarball 携带 lockfile。
3. lockfile-audit——从 dist tarball 读出每个 edition 随附的 lockfile manifest，拒绝 carrier 自 pin、相对或悬空 `file:` 规格（police 兄弟 symlink）、未展开 `workspace:` range。
4. packs-complete——edition pin 的每个 plus-line member 版本必须在 packs 里有 tarball，使 apply 路径 repoint（`DSH_PLUS_PACKS_DIR`）在隔离安装前解析。
5. boot-smoke——逐 edition 跑 `registry-boot-smoke.mjs --packs --skip-turn`；`-L` cookie-jar 303 语义在该 gate 内，carrier root 非 200 即该 phase 失败。
6. publish-plan——`release-wave.mjs --dry-run` 加 publish-plus 强制的 boot-evidence/tarball 摘要 join。

`--pack-out` 是 publish-package.mjs 与 publish-plus.mjs 新增的附加选项：清理前把已验证 tarball 拷到目标路径，使预演把确切打包产物喂给 boot-smoke `--packs` 而无需重打包。产出下游所需产物的 phase 失败时把下游标记 blocked；phase 内独立失败全部收集。conductor 的 `run` 可注入，spec 绝不构建、打包、boot 或发布。

## 曾考虑的替代

**预演内重打包。** 拒绝：第二条打包路径会偏离 publisher，并重复 tarball gate 旨在遏制的构建副作用。`--pack-out` 保留 publisher 自己的已验证产物。

**首个失败即停。** 拒绝：价值在于单次暴露所有 join；独立失败全收集，仅依赖产物的 phase 才 block。

**为 audit 重新生成 lockfile。** 拒绝：audit 必须读 tarball 内实际随附的内容，而非可能不同的第二次生成。

## 后果

发布波在发布前跑一次 `pnpm run release:rehearse`，一次拿到所有发布顺序缺陷；六轮串行坍缩为单次隔离跑。[scripts/release/rehearse-release.spec.ts](../../../../scripts/release/rehearse-release.spec.ts) 把五类缺陷钉为负对照（carrier 自 pin、相对 `file:` 基、缺 pack repoint、303 boot 误读、`workspace:` pins-in-tarball），加干净正例与 conductor 的失败暴露和 blocking。下方 runbook 为 wave 前必跑。publisher 的 `--pack-out` 是附加且 spec 覆盖；真实发布不变。

## Runbook（wave 前必跑）

1. 在带隔离 node_modules 的干净 worktree（`/root/.dsh/dsh-wt-setup`）里跑 `pnpm run release:rehearse -- --out /root/.dsh/evidence/<wave>/rehearse`。
2. 读 phase 汇总；每个 `failed`/`blocked` phase 列出其 findings。一批修完所有 findings，而非一轮一个。
3. 重跑直到 `PASSED`。对挂载模型面向工具的发布，加 `--with-turn` 跑真实 turn；默认 `--skip-turn` 跑无 key 的 boot/recovery 子集。
4. 然后才跑真实 wave（`release-wave.mjs`／带 boot-smoke evidence 的 `publish-plus.mjs`）。预演的 boot evidence 按 edition 且绑定 tarball 摘要；真实发布仍需对其所打包的确切 tarball 有自己的绿色 registry-boot-smoke 跑。