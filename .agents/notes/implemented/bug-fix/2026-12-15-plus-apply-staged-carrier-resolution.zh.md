# Agent Note：Plus apply 恢复暂存 carrier 并解析其 bundle 版本

Status: implemented

[English](2026-12-15-plus-apply-staged-carrier-resolution.md) | 中文

## Problem

frozen registry release 建在 official build 成功后于 bundle lock 失败。随带 lockfile 排除 carrier @sparkelf/dsh-plus self-pin（未发布 pin 鸡生蛋），frozen install 把构建器手工暂存的 node_modules/@sparkelf/dsh-plus 移到 node_modules/.ignored，projectBundleVersions 遂拒 carrier bundle：它既非 profile manifest 依赖又非 official workspace 包。构建器 carrier 恢复在 dsh-plus apply 返回后跑，但 apply 在 projectBundleVersions 内抛、未返回，恢复从未跑。online boot-smoke 掩盖（online 安装把 carrier 解析进 lockfile 保留）。截至 0.2.9-alpha.284 各发布带 isolated-fetch 修但仍缺 apply 内 carrier 恢复与 bundle 解析。

## Decision

**dsh-plus apply 在 apply pass 内恢复暂存 carrier 并从暂存 manifest 解析其 bundle 版本。** runApply 在 applySelectedPatches（frozen install）后、linkOfficialPackages/projectBundleVersions 前调 restoreStagedCarrier：node_modules/@sparkelf/dsh-plus 缺失且在 node_modules/.ignored 存在时移回（幂等）。projectBundleVersions 对既非 manifest 依赖又非 roster 包的 bundle，若 node_modules/<name>/package.json 暂存 manifest 存在则从中解析——staged distribution carrier 情形——再拒。构建器脚本 apply 后恢复保留为 belt-and-braces 幂等守卫。

## Alternatives considered

**install 后把 carrier 以 file: 依赖重添 profile manifest。** 拒绝：改 manifest/lockfile 契约面（frozen lockfile 排除 carrier）且有 outdated-lockfile 拒绝风险；解析暂存 manifest 是更小、与现设计一致的改动。

**仅在构建器脚本 apply 后恢复 carrier。** 拒绝：apply 在 bundle lock 内抛、未返回，apply 后恢复太晚——284 失败根因。

## Consequences

- frozen registry release 建完成：carrier 在 bundle lock 前恢复，版本从暂存 manifest 解析，check-deploy-pins 找到 node_modules/@sparkelf/dsh-plus。
- 0.2.9-alpha.284 及更早须 285 carrier（apply 内恢复＋暂存解析）才能 frozen 建；任何发布 online 安装不受影响。
- manifest、roster、node_modules 三者皆无的 bundle 仍拒（暂存回退只解析存在的 manifest）。

## Testing

packages/bundle/plus/tests/apply.spec.ts 钉 projectBundleVersions 从 node_modules 解析暂存 carrier（manifest 排除 self-pin）、缺失 bundle 仍拒、源序（install→restoreStagedCarrier→linkOfficialPackages）＋幂等 .ignored 恢复。宿主 release 建 frozen apply install＋projectBundleVersions＋check-deploy-pins 为端到端回归门。

## Related

[frozen fetch isolated-linker Agent Note](2026-12-15-plus-frozen-fetch-isolated-carrier-restore.zh.md) 拥有 fetch linker 与构建器侧恢复；本 note 拥有使 frozen 建完整的 apply 内恢复与 bundle 解析。[carrier 暂存依赖所有权 note](../process/2026-12-15-carrier-staged-dep-ownership.zh.md) 为所有权权威：apply 单一拥有暂存 carrier 保证，构建器恢复为待去重批的 belt-and-braces 重复。
