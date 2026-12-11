# Agent Note: Publish gate expands wildcard exports and collects every condition

Status: implemented

[English](2026-12-11-publish-gate-wildcard-exports.md) | 中文

## Problem

`verify-package-main.mjs` 只读每个 exports 条目的 `default` 条件，并把目标当字面路径与 tarball 文件集比对。由此有两个实测失败。`@sparkelf/dsh-client-ui-skill-center@0.2.9-alpha.150` 声明 `"./assets/*": "./lib/assets/*"`；字面比对在资产齐全时也拒绝每次 pack，alpha.150 与 alpha.151 因此走 `DSH_PUBLISH_GATE=1` pnpm 覆盖路径而非本门禁（volume-gate-bars-icon 批 2026-12-10 上报）。只带 `import` 条件的通配子路径在资产目录为空时通过，因为没有 `default` 条件就完全不检查：运行时每个 `./assets/*` import 都会失败，门禁却报 ok。

## Decision

门禁收集 exports 条目承诺的每个字符串目标：直接字符串目标与全部条件（`default`、`import`、`require`、`types`、嵌套条件），label 标明条件路径（`exports["./assets/*"].import`）。`null` 目标维持跳过——被屏蔽的子路径不承诺任何文件。含 `*` 的目标是模式：tarball 必须携带至少一个匹配文件，`*` 与 Node exports 解析一致地匹配含 `/` 的任意字符串。字面目标维持精确文件检查。模式失败的消息为 `no tarball file matches <pattern>`，与字面文件缺失区分。数组回退目标与字符串形式的 `exports` 字段仍不检查；workspace 内无任何包声明这两种形态。

## Alternatives considered

**跳过通配条目。** 跳过会放行每个通配包，包括模式零匹配者——即缺口的漏检方向。manifest 承诺了该子路径，tarball 就必须携带至少一个支撑文件。

**展开通配但维持只收集 default。** 这修好合法通配包的误拒，却留下 import-only 漏检：只有 `import` 条件的子路径对 ESM 消费者是真实入口。

**为每个模式要求某个特定文件。** 模式命名的是开放集合；钉死一个字面文件会重新引入拒绝 ui-skill-center 的字面读法。至少一匹配恰是 manifest 做出的承诺。

**同批修复违规包。** 门禁修复只披露清单；每个包的 manifest 或构建修复归其 owner 的批次。

## Consequences

合法通配包（ui-skill-center 形态）通过入口文件门禁。负对照钉在 `downstream/packages/plugins/dataops-managed/tests/package-main-gate.spec.ts`：import-only 通配零匹配拒绝、通配 default 零匹配以模式消息拒绝、匹配模式跨目录分隔与后缀通过、裸目录条目绝不满足模式。修严后的收集把存量 manifest/tarball 缺口暴露为披露清单（扫描口径：对每个 tracked 非 private 包跑 `npm pack --dry-run --ignore-scripts` 文件集）；修复这些包不在本改动范围内。

## Related

- [Publish downstream plugins from the monorepo](2026-12-10-publish-downstream-plugins-from-monorepo.zh.md) 拥有本决策细化的门禁移植。