# Agent Note: Plus latest-tag 政策

Status: implemented

[English](2026-12-14-plus-latest-tag-policy.md) | 中文

## 问题

不带 tag 的 `npm install <pkg>` 解析 `latest` dist-tag，而陈旧的 `latest` 会把修复前的旧构建交给消费者、再被新基线拒绝：DataOps 叠加层的 required-plugins 安装曾按 `latest` 装到旧版、对新基线报错。2026-12-14 对 94 包已发布包群（34 个 downstream 插件、9 个 packages/plus 成员、50 个 republish 的 patched-official 包、外加分发 bundle）的审计发现 13 个陈旧 `latest`——4 个 downstream 插件与全部 9 个 plus 成员——而 republish 流程的逐版本提升使 50 个 repaired-official 包保持对齐。publish-plus 的插件路径按 `alpha` tag 发布、从不移动 `latest`，plus 成员则完全没有提升步骤。lead 拍板：「repaired/plus-line 插件的 npm latest tag 应追踪最新兼容版」，bundle 显式例外。

## 决策

三条规则、一个 owner。部署面（release mirror、工作区镜像、profile）继续显式 pin 版本；registry tag 只是消费者的入口，不是部署的版本来源。每个 repaired/plus-line 包的 `latest` 追踪其最新兼容版，定义为 semver 最高的已发布版本：这些包群的每个已发布版本都是我们发布流程的门禁构建，最高者即当前基线所发行的线。分发 bundle `@sparkelf/dsh-plus` 例外：其 `latest` 按产品发行通道决策冻结在 0.2.9-alpha.253，新线由 `alpha` tag 承载。bundle 冻结例外已于 2026-12-14 经用户批准退役；见 [bundle-latest-unfreeze](2026-12-14-bundle-latest-unfreeze.zh.md)。

[sync-latest-tags.mjs](../../../../scripts/release/sync-latest-tags.mjs) 拥有该政策：`planLatestMoves` 从 registry packument 计算移动计划，`LATEST_TAG_EXEMPT` 与 `BUNDLE_FROZEN_LATEST` 编码 bundle 例外，`syncLatestTags` 用 `npm dist-tag add` 执行——从不 publish、从不 unpublish。`publish-plus.mjs` 在成功的非 dry-run 发布后同步 plus-line 包群；`publish-patched-official.mjs` 以同一共享同步替换其逐版本 `promoteLatest`，顺带修复 registry 已存在高于本次 republish 版本的情形。CLI `--check` 模式审计在线漂移（含 bundle `latest` 偏离冻结值），只报告不写、漂移时 exit 1。2026-12-14 的对齐移动了 13 个陈旧 tag 并逐包 readback 证明（证据：/root/.dsh/evidence/latest-tag-policy/）。

## 曾考虑的替代

**逐包手工 dist-tag 修复。** 否决：下一次不提升的发布就会让漂移复发；修复必须落在发布流程里。

**直接按 `--tag latest` 发布。** 否决：prerelease 发布会把移动 `latest` 变成发布的副作用，bundle 绝不可移动，且 tag 写入可能独立于发布失败——两次写入保持分离。

**CI spec 里做在线 registry 断言。** 否决：网络不确定性；[sync-latest-tags.spec.ts](../../../../scripts/release/sync-latest-tags.spec.ts) 离线钉住排序、例外与包群逻辑，在线断言由 CLI `--check` 承担。

## 后果

repaired/plus-line 包的无 tag 安装解析到当前线；部署面因显式 pin 不受影响。bundle 的发行通道不变，冻结值漂移会被报告而非静默纠正。未发布的包（如 @sparkelf/dsh-dataops-model-default）被跳过并点名，本模块不代为发布。spec 钉住数字 prerelease 排序（alpha.279 > alpha.253、sparkelf.10 > sparkelf.9）、冻结 bundle 例外、以及包群边界（排除 private 包与 bundle）。
