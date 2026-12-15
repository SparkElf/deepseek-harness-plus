# Agent Note：随带 profile lockfile 的官方包名单按套完源码补丁后的工作区计算

Status: implemented

[English](2026-12-15-profile-lockfile-patched-official-roster.md) | 中文

## Problem

`generate-profile-lockfile.mjs` 以前把钉住 `sourceBase` 版本的裸 `git archive` 目录通过 `--official-roster-from` 交给 `manifest`。而 `dsh-plus apply --source-only` 会先把发行版里的 `dsh-source` 源码补丁套到官方源码上，再枚举官方工作区包名单；这些补丁会新增官方包：0.2.9-alpha.286 这批残余补丁新增了 9 个官方包（`dsh-code-runtime`、`dsh-code-runtime-worker-thread`、`dsh-e2b`、`dsh-experimental-code-runtime-python`、`dsh-fs-e2b`、`dsh-invariants`、`dsh-subprocess-e2b`、`dsh-web-search-exa`、`dsh-web-search-perplexity`）。裸归档目录里官方包是 477 个，套完补丁的检出目录是 486 个。`writeProfilePnpmfile` 会把排好序的名单写进 `.pnpmfile.cjs`，所以生成器算出的 pnpmfile 校验和（裸名单是 `sha256-6UE7K…`）和 `apply` 实际写出的文件校验和（套完补丁是 `sha256-cnVuI3…`）不一样。自从 `apply` 接管 fetch 与 frozen 安装后，团队镜像在 frozen profile 安装时就会报 `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH "pnpmfileChecksum"`。

## Decision

`scripts/release/generate-profile-lockfile.mjs` 新增 `applyOfficialSourcePatches()`：在 `materializeOfficialCheckout()` 之后，把发行版里适用的 `dsh-source` 补丁套到临时官方源码上。筛选规则与 `apply` 相同（目标类型是 `dsh-source` 且 `dsh` 版本范围匹配临时检出目录的版本），按补丁 id 排序后逐个 `git apply`（与 `apply --source-only` 的分组排序一致），补丁文件缺失就直接报错。然后把套完补丁的目录交给 `dsh-plus manifest --official-roster-from`；枚举名单仍由产品 CLI 的 `readOfficialRoster`（`pnpm -r list --json --depth -1`）完成，写文件仍由 `writeProfilePnpmfile` 完成，与 `apply` 共用同一实现，因此生成期和消费端的校验和来自同一份名单、同一个模板。

## Alternatives considered

**从 `patchSet` 的 `target.packages` 推导新增包，再和裸名单取并集。** 拒绝：补丁条目里列出的包名可能漏掉新建的包，也可能改 manifest 里的 name，只有真正枚举套完补丁的工作区才和 `apply` 一致。

**在生成器里自己再写一份 pnpmfile 模板。** 拒绝：第二份模板会和 `writeProfilePnpmfile` 漂移，这正是之前 pnpmfile 单一源修复已经退役的同一类问题。

## Consequences

- 随带 lockfile 记录的 `pnpmfileChecksum` 现在按套完补丁的官方名单（0.2.9-alpha.286 为 486 个）计算，与 frozen 消费端一致；四个 edition 都按这个校验和重新生成成功。
- 以后源码补丁新增或删除官方工作区包会自动反映到名单里，生成器不需要维护固定包清单。
- 本地重新生成仍要求该 edition 钉住的 `@sparkelf/*` 版本已经发布；发布波会先发 plus 成员再发主发行版，0.2.9-alpha.286 的这些版本在这一波跑完前还没上 registry。

## Testing

`scripts/release/generate-profile-lockfile.spec.ts` 增加了一个会新建官方工作区包的源码补丁。正对照验证生成器写出的 pnpmfile 校验和，等于消费端在套完补丁的检出目录上经 `readOfficialRoster` 枚举、经 `writeProfilePnpmfile` 写出的文件校验和；负对照验证不带这个补丁的裸名单校验和与生成结果不同。另外钉住了两条：`dsh` 范围不匹配的补丁会被跳过，补丁文件缺失会直接报错。该 spec 聚焦运行 21 个测试全部通过。`personal`、`team`、`intranet-team`、`police` 四个 edition 的 lockfile 已再生（本地生成时把 286 的版本钉临时改成了已发布的 285，因为 286 尚未发布），四份都记录 486 个官方包的校验和 `sha256-cnVuI3FykOHMDoqkHhEgWtqg0QHErLhFEJa4/HZov5k=`，区别于裸名单 477 个包的 `sha256-6UE7KDEVaOzwBfHV69UIpHrcfP1Iy6YvVSO6Z9zZoR8=`。证据在 `/root/.dsh/evidence/lockfile-roster-fix/`。

## Related

[pnpmfile 单一源 Agent Note](2026-12-14-plus-shipped-lockfile-pnpmfile-single-source.zh.md) 和 [npm 补丁 Agent Note](2026-12-14-plus-shipped-lockfile-npm-patches.zh.md)。
