# Agent Note: 两条必经路径上的 release 链接完整性闸门

Status: implemented

[English](2026-12-07-release-link-integrity-gate.md) | 中文

## Problem

profile 里的 `pnpm install` 会把 profile 的 hoisted 依赖图与指向 release 源码的 union 链接做调和。当 profile 清单自上次安装以来发生变化时，这次调和会用 registry 副本替换 union 符号链接，并删掉被链接的 release 目录自己的 `node_modules`。release 随后启动即被 interlock 拒绝，或每个工具调用都因无法解析的导入而失败；而运行中的服务靠内存存活，把损坏掩盖到下一次重启。

这在各 release 间反复发生。plus-134 靠手工补回 1321 个 workspace 链接和 17 个嵌套副本链接才能启动。修复是事后由人运行的 `python3 scripts/release/repair-release-links.py <release>`。该脚本遍历 `packages/`、`vendor/`、`apps/`，但跳过 `node_modules` 下的每条路径，因此从不修复已发布包的嵌套安装副本（例如 `packages/session/session-format-v1-to-v2/node_modules/@deepseek-ai/dsh-session-format-v0-to-v1`），也从不拒绝——它报告无法解析的名字并以 0 退出，把坏 release 留到之后失败。

## Decision

`scripts/deploy/supervisor/repair-release-links.mjs` 是产品化的闸门。它从 `packages/`、`vendor/`、`apps/` 下的清单收集 release 的 workspace 名册，然后遍历每个 workspace 包，以及清单名字同样被 release 发布的每个嵌套实体目录副本。对每条声明的依赖，它按 pnpm 拓扑恢复缺失或断裂的链接：先 workspace 源码（每个发布名字一个模块实例），再 release 根 `node_modules`，再 profile `node_modules`，再 `.pnpm` virtual store。实体安装目录保持不动；符号链接的 workspace 依赖通过其源码自己的 `node_modules` 解析。

闸门仅在某平台受支持包的硬 `dependencies` 条目在任何位置都无来源时拒绝（退出 1）。peer 与 optional 依赖在有来源时恢复，但永不拒绝，因为 `autoInstallPeers: false` 与平台可选包会让它们合法地缺席。`os`/`cpu` 排除本机的包被跳过，与 pnpm 实际安装的一致。`--check` 只报告不写入，缺链接时退出 1；`--json` 输出报告。

闸门在两条必经路径上运行。`preflight-start.mjs` 把它作为步骤 0c，在 profile-scope 检查之前、对即将启动的树运行：修复、把逐链接明细回显到 journal，并在退出 1 时拒绝启动。检查器缺失或崩溃则报告并放行，与其它 interlock 步骤「仅对阳性缺陷 fail-closed」同一原则。`dsh-plus-build` 在根 install 之后、build 之前运行它，先经 `release-in-use.mjs` 证明该 mirror 不是运行中部署所用的那个；修复只对空闲 mirror 安全。闸门自身不检查存活，因为启动单元点名的 release 按其 ExecStart 算「在用」，却仍必须被修复。

`scripts/release/repair-release-links.py` 退役。`install-deploy-tools.sh` 在其 SUPERVISOR 列表中发布新模块，`downstream/README.md` 把该模块指为手工兜底。

## Alternatives considered

**扩展 `fix-nested-links.mjs` 而非新模块。** 它只恢复 profile-scope 检查器点名的链接，而检查器遍历的是 workspace 源码，不是 `node_modules` 下的安装副本。拓宽它会改变 scope-repair 兜底的契约，且仍漏掉嵌套副本。闸门是独立的整 release 遍历；两者各保自己的触发点。

**保留 `.py` 并从 build 调用它。** 它跳过嵌套副本、从不拒绝，因此当不了闸门。产品化进 supervisor 家族（单一 CLI、`--check`/`--json`、拓扑感知修复、REFUSED）取代它，不留第二份扫描逻辑。

**对每条无法解析的声明依赖都拒绝。** 平台可选包与未安装的 peer 在健康 release 上合法缺席；拒绝它们会挡住每次启动。只有平台受支持包的硬依赖才拒绝。

## Consequences

被裁链接的 release 在服务之前自动愈合，在 build 路径与启动路径上皆然，不再依赖事后由人跑脚本。`.py` 漏掉的嵌套安装副本现在被覆盖。闸门在健康 release 上不增加误拒：已对 plus-135（健康，0 链接）与 plus-134（17 个嵌套副本链接待恢复，0 个无法解析的硬依赖）验证。代价是每次启动一次整 release 遍历（受名册与 seen 集合约束），以及发生修复时的逐链接 journal 行。

## Testing

`scripts/deploy/supervisor/repair-release-links.spec.ts` 构造微型 release 夹具并 spawn CLI：健康与 `--check` 模式、被裁 workspace 的自动修复及幂等、嵌套副本修复、断裂符号链接替换、把非发布的 registry 依赖留给 pnpm、无法解析硬依赖时 REFUSED、软缺席不拒绝、平台跳过的包。夹具套件在 Windows 上跳过——那里目录符号链接需要提权，且部署仅 POSIX。
