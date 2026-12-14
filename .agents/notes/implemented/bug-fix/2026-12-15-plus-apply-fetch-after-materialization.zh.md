# Agent Note：Plus apply 在物化 npm 补丁后 fetch profile store

Status: implemented

[English](2026-12-15-plus-apply-fetch-after-materialization.md) | 中文

## Problem

frozen/offline profile 安装读 pnpm store，须先由 `pnpm fetch` 填充。宿主 release 构建器与 team 镜像 `apply-plus.sh` 在 `dsh-plus apply` 物化 npm 补丁之前跑该 fetch。随带 lockfile 记录 `patchedDependencies`（anysearch 第三方补丁）后，过早 fetch 以 `ERR_PNPM_PATCH_FILE_PATH_MISSING` 拒绝：lockfile 指名的补丁载荷在 `materializePatchFiles` 拷贝前不在盘上。online boot-smoke 掩盖缺陷——online 安装不带随带 lockfile、从不校验 `patchedDependencies`；唯 frozen 消费端路径（宿主 release 建）撞它。截至 0.2.9-alpha.282 各发布随带 lockfile 正确，但构建链 fetch 先于物化。

## Decision

**`dsh-plus apply` 在其安装_pass 内、npm 补丁物化后拥有 fetch。** `applySelectedPatches` 跑 `materializePatchFiles`＋`profilePatchConfiguration`，随后——profile 带 lockfile 且安装为 frozen/offline 时——跑 `pnpm fetch` 填 store，再 frozen install。宿主构建器与 `apply-plus.sh` 删过早 fetch，仅在调 apply 前复制随带 lockfile。每个 apply 消费者（personal mirror、team image、未来 edition）从一处获得正确序的 fetch。

## Alternatives considered

**宿主构建器 fetch 前物化补丁。** 拒绝：只修 personal 宿主脚本；team 镜像 apply-plus.sh 仍过早 fetch 不受益，且投影 manifest 物化会写 carrier self-pin 与 carrier-excluded 随带 lockfile 冲突。

**fetch 带跳过补丁校验旗标。** 拒绝：绕过 reviewed install 模型而非正确排序。

## Consequences

- frozen 消费端安装（宿主 release 建）成功：fetch 见到已物化 patchedDependencies 载荷，offline install 读已填 store。
- 0.2.9-alpha.282 及更早随带 lockfile 正确，但须 283 carrier（apply 拥有 fetch）＋宿主/team 脚本修才能 frozen 建；任何发布 online 安装不受影响。
- 物化前 fetch 以 ERR_PNPM_PATCH_FILE_PATH_MISSING 拒绝；负对照 spec 钉该拒绝。

## Testing

`packages/bundle/plus/tests/install-merge.spec.ts` 钉源序（物化→fetch→frozen install）＋真实 pnpm fetch 负对照：patchedDependencies 载荷缺失的 lockfile 以 ERR_PNPM_PATCH_FILE_PATH_MISSING 拒绝。`scripts/deploy/build-release-scripts.spec.ts` 钉宿主构建器与 apply-plus.sh 不再过早 fetch 且仍复制随带 lockfile。宿主 release 建的 frozen apply install 为端到端回归门。

## Related

[随带 lockfile npm 补丁 Agent Note](2026-12-14-plus-shipped-lockfile-npm-patches.zh.md) 拥有 patchedDependencies 内容；本 note 拥有让 frozen 消费端安装它的 fetch 时序。
