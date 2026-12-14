# Agent Note: 以干净重做把 Plus 基线升级到 0.3.0-alpha.1

Status: implemented

[English](2026-12-12-base-upgrade-030a1-clean-refork.md) | 中文

## 问题

Plus 基线从官方 `dsh-v0.2.3-alpha.4` 迁到 `dsh-v0.3.0-alpha.1`。升级令禁止对官方包做增量文件替换：官方层必须纯上游且自洽，每个 Plus 分叉必须经 `dshPlus.patchSet` 或 Plus 自有包承载。

## 决定

从纯新 tag 重建官方层，把 59 个既有补丁条目按新官方 API rebase，并把此前 baked 的 Plus 行为重新声明为 137 个 residual 条目（`republish: false` 附理由），共 196 条。逐字节重现断言把全部 196 补丁按序应用到纯新 tag 的 `packages`/`apps`，要求结果与合并官方层完全相等。Plus 自有对齐把 knowledge-base guardian 迁到 `ctx.agents`，把 Plus 自有 MCP server 迁到 `packages/plus/mcp-server` 并改名 `@sparkelf/dsh-mcp-server`，并扩插件 requirements 地板而不丢旧基线支持。

## 理由

铁律让官方层可审计：读者能从纯上游加已声明补丁重建分叉。重新声明 baked residual 防止补丁退役时丢行为，逐字节断言证明声明完整而非近似。

## 备选与否决

**对官方包做增量文件替换。** 升级令否决：官方层必须纯上游且自洽，每个 Plus 差异经 `dshPlus.patchSet` 或 Plus 自有包承载，而非不可追踪的文件改动。

**baked 的 Plus 行为保持未声明。** 否决：补丁退役会静默丢失从未重新声明的行为。137 个附理由的 residual 条目让每处 baked 差异可审计，逐字节重现断言证明声明完整而非近似。

## 后果

基线重做触及运行时代码之外的文档、manifest 与导出面。首次 push 只跑了 focused 测试，漏了六个契约门，其散文/manifest/导出面随 exec-host 改名、MCP server 迁包、connectors detail 退役而漂移：product-use、plugin-entry-exports、plugin-packages、persistence-formats、persistence-changes、package-paths。教训：基线重做 push 前须本地跑全量 `check:ci:contracts`，而非仅 focused 测试。持久化历史在 Plus 确认与新上游 note 同继一个父节点处分叉；按上游新基线把 Plus 记录重新挂到上游 tip 并从合并源再生快照（`persistence-changes --update`）来调和。`base-upgrade` PR 的 declarations before 基线是新官方 tag，故有意的上游 breaking 由 upgrade guide 承载，而 verdict 仍对分叉丢新上游导出报红。declarations verdict 还暴露发射口径不对称：官方 tag 用 typescript6 编译（逐个 `export declare const a`），分叉锁定 tsrs（单个解构 `export declare const { a, b }`），而声明清单只读 identifier 名的变量导出，于是把解构名误报为 dropped。清单现经对象/数组绑定模式递归收名，使 verdict 对两种发射形都准确；丢名仍报红。发布须待所有 manifest 修复合入：alpha.261 bundle 实发早于散文 residual 路径修复合入，registry tarball 带的 manifest 致 `dsh-plus apply` 失败，坏 registry 消费者。缺陷 alpha.261 已 deprecate（非破坏性），全族 bump alpha.262 承载修复。sparkelf 代际归一化须同时用于需求满足校验与精确版本豁免键比较：只剥离前者会让一个已挂载的生产 bundle（personal/team 的 dshmarket 市场插件）在 sparkelf runtime 下被 skip（其豁免键带官方基线拼写），属可见回归，由发布前置闸在出门前拦下。republish alias 版本上的 `-sparkelf.N` 后缀标记同一官方基线的 Plus republish 代际（npm 禁同版本重发且 unpublish 破坏性）；代际与基线 API 同一，故插件兼容性比较剥离该后缀（上报与豁免键保留全拼写），而真正不同的基线如 0.3.0-rc.1 仍不满足基线 pin。逐字节断言的治理基线是源基线合并层 M，非移动的 master 头：patchSet 在纯官方 tag 上重现本批 plus 分叉，post-M master 由他批拥有的 prose 改动是另行对账的 residual 债（follow-up 负责 regen 归因器把 prose 修改 hunk 路由到既有 residual 条目）。publish 时 sourceBase re-anchor 到 M2（携带新载体的已合 master 头），源基线 tag 指 M2 使 mirror 克隆到载体；断言基线 M 与 publish 锚 M2 是不同口径。mirror 构建克隆源基线 tag 带 workspace 链接，掩盖上游官方 manifest 未声明的传递依赖（新基线 session-store import session-data 却不声明）。唯有 registry 隔离装＋boot 才暴露：personal edition 因 session-data/session-query 不在 profile.dependencies、proactive-agent 被 plus bundle 挂载却不在 edition packages 而启动失败。教训：registry 隔离装＋boot smoke 才是基线升级的真验收，mirror workspace 不算。`republish:false` 条目的 packages 可选须在 redirect 派生（`manifest.ts deriveRedirects`）与补丁集解析（`patch-set.ts sourceTarget`）**两处同口径**放松；只放松一处会让 `dsh-plus apply` 仍拒源承载散文条目，致 alpha.262/alpha.263 连环修正。教训：publish dry-run 与实发之间 master 会前进；须对打包 tarball 的 manifest 对照已合入源码复验，绝不发布 manifest 修复尚未合入的发行版。lockfile 再生须对齐上游 committed 代际；见 [pi-ai 兄弟包 pin](2026-12-12-pi-ai-sibling-version-pinning.zh.md)。
