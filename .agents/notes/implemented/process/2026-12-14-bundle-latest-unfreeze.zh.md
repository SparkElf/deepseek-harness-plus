# Agent Note: Bundle latest 解冻

Status: implemented

[English](2026-12-14-bundle-latest-unfreeze.md) | 中文

## 问题

[Plus latest-tag 政策](2026-12-14-plus-latest-tag-policy.zh.md)曾对分发 bundle `@sparkelf/dsh-plus` 设例外：其 `latest` 冻结在 0.2.9-alpha.253，新线由 `alpha` tag 承载。因此即便更新版本已发布，不带 tag 的 `npm install @sparkelf/dsh-plus` 仍解析到旧线。用户批准退役该例外：「移 latest 随发布」——bundle 的 `latest` 每次发布随移最新已发布版。

## 决策

bundle 与所有 repaired/plus-line 包同规则：`latest` 追踪 semver 最高已发布版。[sync-latest-tags.mjs](../../../../scripts/release/sync-latest-tags.mjs) 移除 `BUNDLE_FROZEN_LATEST` 与 `LATEST_TAG_EXEMPT`；`planLatestMoves` 不再跳过任何包。`publish-plus.mjs` 在成功的非 dry-run 发布后同步 `distributionSyncNames`（plus-line 包群＋bundle），故 0.2.9-alpha.280 发布即把 `latest` 移到 0.2.9-alpha.280，此后每次发布随移。CLI `--check` 对 bundle 与其他包一视同仁：bundle `latest` 陈旧即漂移、exit 1。部署面继续显式 pin，不受影响。

## 曾考虑的替代

**保留冻结、每次发布手工移 latest。** 否决：用户已退役冻结，且手工步骤会像本政策要防的陈旧插件 tag 一样漂移。

**保留空集豁免机制。** 否决：死机制；豁免常量与跳过分支直接移除。

## 后果

0.2.9-alpha.280 发布后 `latest` 指向 0.2.9-alpha.280；无 tag 安装解析到当前线。spec 钉住反转（bundle latest 停在旧冻结值时计划移向最新 alpha）、对齐 bundle 不动、publish-plus 同步集含 bundle。[政策 note](2026-12-14-plus-latest-tag-policy.zh.md) 保持活跃并交叉链接本退役；其冻结决策为历史记录，非现行权威。
