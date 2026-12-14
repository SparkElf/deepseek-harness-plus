# Agent Note：Plus 随 tarball 的 profile lockfile 与 apply 写同一份 pnpmfile

Status: implemented

[English](2026-12-14-plus-shipped-lockfile-pnpmfile-single-source.md) | 中文

## Problem

`@sparkelf/dsh-plus@0.2.9-alpha.280` tarball 内随带的 personal `profile-lockfile` 记录的 `pnpmfileChecksum`，来自生成器自有的一套 `.pnpmfile.cjs` 模板：不同的头注释、没有 xlsx hook、official roster 取自主仓工作树（486 个 `@deepseek-ai/*` workspace）。而每个消费端写的是 CLI 的模板——不同头注释、带 xlsx CDN hook（其 vendor 路径在写入时按宿主 `/opt/dsh-vendor` 是否存在解析）、roster 取自官方源码 checkout（477 个 workspace）。两套字节永不相等，因此对随带 lockfile 的 `pnpm fetch` 与 `pnpm install --frozen-lockfile --offline` 一律以 `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`（点名 `pnpmfileChecksum`）拒绝。plus-204 宿主构建实测：用主仓 roster 重建生成器模板可逐字节复现随带 checksum，而 apply 后的 CLI pnpmfile 与之不符。本地 dist 构建不会撞到此拒绝，因为它们不带随带 lockfile、走 online 安装。280 已发布；其随带 lockfile 对 frozen 消费端不可用。

## Decision

**CLI 拥有唯一一套 pnpmfile 模板，其字节在给定 official roster 下确定。** `src/profile-pnpmfile.ts` 的 `writeProfilePnpmfile(profileDirectory, omittedOfficialPackages)` 对同一 roster 总是写出同一内容；vendor xlsx 路径在 pnpm 运行时于 hook 内解析（`DSH_PLUS_VENDORED_XLSX` 覆盖，其次默认路径，`existsSync` 防护），绝不在写入时解析。`readOfficialRoster(root)` 经 `pnpm -r list --json --depth -1` 枚举 checkout 的 `@deepseek-ai/*` workspace，与 `apply` 同一命令。`dsh-plus manifest --official-roster-from <checkout>` 经该 writer 写 pnpmfile，并在 JSON 输出中报告 roster 数；lockfile 生成器把钉住的 `sourceBase.revision` 从主仓 `git archive`（只读）解出裸树传入，使生成期与 apply 期对同一 revision 枚举同一 roster。`dsh-plus install --dry-run --dsh-root <checkout>` 让骨架 pnpmfile 直接带上活 roster，宿主构建在 apply 前的 `pnpm fetch` 看到的就是 lockfile 生成时的字节。写入时的 `vendoredXlsxPath` 参数退役。

## Alternatives considered

**保留生成器模板，让消费端复刻它。** 拒绝：两套模板下次改动仍会漂移，且主仓工作 roster 仍不同于 apply 链接的官方 checkout roster。

**剥掉或放宽 lockfile 的 pnpmfile checksum 检查。** 拒绝：这是绕过 pnpm 的配置守卫，而不是让两边配置一致。

**把 `pnpm fetch` 移进 apply 的 pnpmfile 重写之后。** 拒绝为不必要：骨架带上活 roster 后，构建脚本现有的 fetch 位置看到的字节已一致。

**宿主发布弃随带 lockfile 走 online 构建。** 被部署所有者拒绝：丢失 frozen-offline 可复现证，且以登记漂移债代替修 bake 链。

## Consequences

- 截至 0.2.9-alpha.280 的各发布随带 lockfile 对 frozen 消费端不可用；0.2.9-alpha.281 以单一源 pnpmfile 重新生成，`latest` 移至 281。
- 每个 profile 的 `.pnpmfile.cjs` 字节改变（xlsx 路径改为运行时解析）；hook 行为保留——覆盖与 tarball 存在性防护仍生效，只是改由 pnpm 而非 writer 求值。
- `manifest --check --official-roster-from` 被拒绝，而非静默忽略 roster 旗标。
- 生成器要求主仓持有 `sourceBase` revision（先 fetch 官方 tag），并拒绝未声明 sourceBase 的发行版。

## Testing

`packages/bundle/plus/tests/install-merge.spec.ts` 实跑 pnpm frozen 安装：`pnpmfileChecksum` 与所写 pnpmfile 一致的 lockfile 被接受；字节不同则以 `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` 点名 `pnpmfileChecksum` 拒绝。同时钉住环境覆盖下的 roster 确定性字节、roster 去重排序、以及无 `node_modules` 裸 checkout 上的 `readOfficialRoster`。`scripts/release/generate-profile-lockfile.spec.ts` 钉住生成期/apply 期 checksum 一致及负对照（roster 超集与退役生成器模板各自改变 checksum）。`packages/bundle/plus/tests/cli.spec.ts` 实测已构建 CLI：`manifest --official-roster-from` 写出与 apply 逐字节一致的 pnpmfile，`install --dry-run --dsh-root` 骨架带 roster，`--check` 拒绝组合。

## Related

[发行版 Agent Note](../architecture/2026-08-29-ranged-plus-patchset-distribution.zh.md) 拥有 apply 各阶段；[republish 退役升级指南](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-republish-retired/guide.zh.md) 拥有本 note 修复的单次安装 frozen/offline profile 流。
