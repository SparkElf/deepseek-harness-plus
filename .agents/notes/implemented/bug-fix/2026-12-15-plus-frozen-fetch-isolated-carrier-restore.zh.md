# Agent Note：Plus frozen fetch 用 isolated linker，构建器恢复暂存 carrier

Status: implemented

[English](2026-12-15-plus-frozen-fetch-isolated-carrier-restore.md) | 中文

## Problem

随带 lockfile 携带 patchedDependencies 后，两个缺陷阻塞 frozen registry release 建。其一，dsh-plus apply 在 profile hoisted nodeLinker 下 fetch store；hoisted pnpm fetch 边布局 node_modules 边打补丁，chdir 进 node_modules/@anysearch/anysearch-dsh 时该目录尚未存在，ENOENT（exit 254）失败。anysearch 补丁是合法 thirdPartyPatches 条目、载荷已物化——失败是 fetch 布局序，非孤儿补丁引用。其二，registry 构建器手工把 carrier @sparkelf/dsh-plus 暂存进 node_modules，但随带 lockfile 排除 carrier self-pin，frozen install 把暂存 carrier 移到 node_modules/.ignored，check-deploy-pins 再也解析不到它。online boot-smoke 掩盖两者：online 安装把 carrier 解析进 lockfile、从不跑 hoisted fetch。

## Decision

**frozen fetch 用 isolated linker，构建器 apply 后恢复暂存 carrier。** applySelectedPatches 以 --config.node-linker=isolated fetch：isolated fetch 只填 content-addressable store，hoisted frozen install 再从 store 链接、在自己的布局_pass 打补丁。build-personal-release.sh 与 apply-plus.sh apply 后幂等恢复 carrier——node_modules/@sparkelf/dsh-plus 缺失且在 node_modules/.ignored 存在时移回。截至 0.2.9-alpha.283 各发布随带 lockfile 正确，但 carrier fetch 仍 hoisted、registry 建丢失暂存 carrier。

## Alternatives considered

**hoisted linker fetch 带跳过补丁应用旗标。** 拒绝：pnpm fetch 无此旗标，跳过补丁校验会绕 reviewed install 模型。

**随带 lockfile 保留 carrier self-pin。** 拒绝：lockfile 生成时 carrier 未发布（carrier 排除解决的鸡生蛋）；frozen install 会拒未发布 pin。

**install 后重解 carrier tarball 而非从 .ignored 恢复。** 拒绝为更重；被移目录逐字节相同，恢复它是幂等最小动作。

## Consequences

- frozen registry release 建成功：isolated fetch 填 store，hoisted frozen install 链接＋打补丁，恢复的 carrier 过 check-deploy-pins。
- 0.2.9-alpha.283 及更早须 284 carrier（isolated fetch）＋构建器 carrier 恢复才能 frozen 建；任何发布 online 安装不受影响。
- hoisted fetch 带 patchedDependencies 以 ENOENT/exit 254 失败；carrier 缺失 check-deploy-pins 失败。spec 钉 isolated fetch、carrier 恢复、载荷缺失 fetch 拒绝。

## Testing

packages/bundle/plus/tests/install-merge.spec.ts 钉源序（物化→isolated fetch→frozen install）＋isolated-linker 旗标＋真实 pnpm fetch 负对照（载荷缺失拒）。scripts/deploy/build-release-scripts.spec.ts 钉两构建器从 .ignored 恢复 carrier 且不再过早 fetch。宿主 release 建 frozen apply install＋check-deploy-pins 为端到端回归门。

## Related

[apply fetch-after-materialization Agent Note](2026-12-15-plus-apply-fetch-after-materialization.zh.md) 拥有 fetch 时序；本 note 拥有 fetch linker 与暂存 carrier 恢复。[carrier 暂存依赖所有权 note](../process/2026-12-15-carrier-staged-dep-ownership.zh.md) 将构建器恢复降为 belt-and-braces 重复：apply 单一拥有暂存 carrier 保证，去重批拥有移除构建器副本。
