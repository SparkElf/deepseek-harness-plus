# Agent Note: DataOps web profile 同步调和到 workspace 协议契约

Status: implemented

[English](2026-12-11-dataops-web-profile-sync-contract.md) | 中文

## Problem

`node downstream/tools/downstream.mjs verify` 在 master 上为红，且 CI 与 run-gates 均不引用它，漂移因此存量。两个原因叠加。dataops-web profile 的 `dsh.profile.bundles` 与 `profile.json` 以无 scope 的 `dsh-right-bg-anim` 命名，而 release manifest 命名的是带 `@sparkelf` scope 的包，bundles 等价检查失败。workspace 协议转换（[CI 基线三红](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.zh.md)）之后，profile 经 `downstream/profiles/*` 成为 pnpm workspace 成员，其成员依赖按 CI constraints 门（`checkWorkspaceProtocol`）要求携带 `workspace:*`/`workspace:~` 范围；而 verify 的依赖规则仍对 `localPackages` 之外的每个包期望 manifest 精确 pin。两门对同一文件互斥：精确 base pin 满足 verify 却违反 constraints；workspace 协议满足 constraints 却违反 verify。以 79 个 personal-line pin 对 profile 的 60 个依赖做原始对比，报 54 处范围不符与 23 个缺席 pin；其中多数不符是有意的 override/协议形态，多数缺席 pin 是本团队 profile 不挂载的个人版包。真漂移藏在噪声里：right-bg-anim 的 scoped 键、better-sidebar 的真名键、已挂载却未声明的 `dshmarket`、以及停在 0.5.4-sparkelf.1 而 pin 已是 0.6.0 的陈旧 `dsh-sql-workbench` npm alias。

## Decision

权威是 release manifest；verify 调和到转换后的契约，而不是回退协议。`downstream.mjs verify` 从 `pnpm-workspace.yaml` 解析 workspace 成员，对每个 pin 期望：`override=enabled` 的本地包用其声明的 `workspaceSpec`（默认 `workspace:*`）；`@deepseek-ai/dsh-*` 成员用 `workspace:*`，vendor/native 成员用 `workspace:~`，其他成员用任意 `workspace:` 协议；npm-only 包用精确 pin。存在性只要求 profile 实际挂载的 bundles 与 compatibility 条目，alias 感知：bundle 由其 alias 键或真名键覆盖。官方 `@deepseek-ai/*` 运行时 bundle 与 distribution 本身豁免——由底层 dsh 安装提供，与治理门的所有权规则一致。personal-line pin 表是超集；profile 不消费的 pin 合法缺席。每个已声明依赖与每个 npm/workspace alias 都按 manifest 核对，陈旧 alias 版本因此失败。静态 profile 文件直接同步到该权威：right-bg-anim 在两个 bundles 列表中带 scope 并以 `workspace:*` 声明，better-sidebar 真名键携带其 `workspaceSpec`，`dshmarket` 按精确 pin 声明，sql-workbench alias 跟随 0.6.0 pin，`profile.json` localPackages 映射 manifest 全部 35 项。不引入生成器：静态 profile 是声明记录加门禁面，现流镜像 profile 由 `dsh-plus install --edition` 生成（build-flow v2）。

## Alternatives considered

- 把成员依赖回退为精确 pin（转换前形态）：拒——重新红 CI constraints 门，撤销有意的 workspace 协议设计；发布时展开已在产物中钉住精确版本。
- 把全部 79 pin 加进 profile 依赖：拒——把个人版包（data-insight、bot-agent、proactive-agent、system-patrol、dolphinscheduler、frontend-dev、timeline、liveshare、environment 族）强塞进团队镜像 profile，跨越 edition 边界并膨胀遗留 deploy 闭包。
- 把 base/plus 成员扩进 localPackages 使旧 verify 规则接受 `workspace:*`：拒——localPackages 记录已迁移的 downstream 包；塞入上游成员会歪曲迁移清单与 status 命令的 override 计数。
- 为静态 profile 写生成器：本次拒——为遗留声明面新造机器超出 sync-debt 范围；verify 规则已编码调和契约。

## Consequences

verify 与 constraints 对同一文件达成一致，sync debt 在协议设计完整保留下收口。门禁现在拒绝陈旧 alias 版本与已挂载未声明的 bundle——旧规则到不了这些检查（它在第一个精确 pin 不符处就失败）。团队 profile 缺席的 personal-line pin 不再使 verify 失败；未来 edition 分歧由 bundles/compatibility 存在性规则与治理门捕获，而非一刀切的 pin 存在性。静态 profile 仍按 manifest 手工维护（README：先更新 manifest），profile.json 的 localPackages 映射与 manifest 完全一致。

## Verification

`node downstream/tools/downstream.mjs verify` 绿：assertConsistent、bundles 等价、依赖/alias 权威、localPackages 漂移、verify:plus-governance。对同步后 profile 的负对照各自使 verify 失败并恢复绿：错误的 npm-only 精确 pin、缺失的已挂载 bundle 声明、陈旧 alias 版本、无 scope 的 bundles 条目。`pnpm run constraints` 保持绿；成员范围未动。

## Related

- [CI 基线三红](../bug-fix/2026-12-10-ci-baseline-three-reds-aligned.zh.md)——本调和所对齐的 workspace 协议转换。