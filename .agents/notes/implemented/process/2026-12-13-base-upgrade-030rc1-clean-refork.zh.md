# Agent Note: 通过干净重做把 Plus 基座升级到 0.3.0-rc.1

Status: implemented

[English](2026-12-13-base-upgrade-030rc1-clean-refork.md) | 中文

## Problem

Plus 基座须从官方 `dsh-v0.3.0-alpha.1` 移到 `dsh-v0.3.0-rc.1`，且不得留下混合官方层。delta 很小：21 个提交、693 个文件，其中 451 个是纯版本号 bump。唯一的公共 breaking 是删除 `@deepseek-ai/dsh-client-ui-rewind`；生产 profile、四个 edition、全部 Plus-only 插件对它的引用均为零，部署面无需迁移。由于 monorepo 历史清零，该 tag 不是 `master` 的祖先，merge 会引入不相关历史。

## Decision

从纯 rc.1 tag 重建官方层，Plus 分叉只经 `dshPlus.patchSet`（197 条：61 功能、136 residual）与 Plus-only 包重新声明。逐字节复现断言把全部 197 条补丁按序应用到纯 tag 的 `packages`/`apps`，要求结果与合并官方层完全相等（`hard 0 / diffs 0`）。两条补丁需真 rebase：plugin-manager 的 CUA 测试（上游把 Computer Use 移到主列表，Plus 的 `detailBack` 语义落到剩余的返回点击），以及 experimental `README.i18n.yaml` residual（rc.1 改了 packages 表格哈希上下文）。九个按基线版本线定版的 Plus-only 包（e2b、code-runtime、invariants、web-search）对齐到 rc.1；knowledge-base 与 cockpit-3d-generator 插件把精确 `0.3.0-alpha.1` peer pin 扩为 `>=0.3.0-alpha.1`（保留旧基线可用）并 bump。republish 代际重置为 `0.3.0-rc.1-sparkelf.1`，因为代际号计的是同一基座的 republish 次数，而 rc.1 是新基座。

## Rationale

铁律保持官方层可审计：读者能从纯上游加声明式补丁重建分叉。逐字节断言证明声明是完整的而非近似的。按基座重置 sparkelf 代际保持溯源清晰；兼容性补丁对任意 `-sparkelf.N` 后缀归一化，故无需跨基座单调性。

## Alternatives considered

逐文件增量替换官方包被拒：会留下新 provider/旧 consumer 混合态（2026-12-02 事故）。把 rc.1 tag merge 进 `master` 被拒，因为历史清零使 tag 非祖先。只修两条失败 residual、其余不动被拒：residual 重新声明的是 alpha.1 era 的 baked 态，官方层刷新后必须全量过逐字节断言，而非只修失败条。先 publish 后隔离双 edition 装 boot 被拒（alpha.261→271 十轮教训）；发布前置闸先 pack tarball 并 boot 双 edition。

## Consequences

再生管线的 emit 步有一个名字碰撞 bug，正好解释上一 alpha.1 批未解决的 58-diff 断言：residual 命名条目同时经归属路径（`entry_hunks`）与 residual 桶（`res_groups`）收到 hunk，旧 emit 让 residual 组补丁覆盖归属补丁，丢掉 `SidebarRight.tsx`、`official-bundles/bundles.ts`、bundle/base `README.i18n.yaml` 哈希等文件。按名合并 hunk 并按行号排序即可解决；断言随后达到 `hard 0 / diffs 0`。另有三个口径陷阱浮现：历史清零误丢一个 cua-animations 测试 fixture（master 的 Swift 测试仍加载它，且无功能补丁覆盖 cua-animations），按 rc.1 恢复而非重新声明为删除 residual；desktop branding 二进制资产无法经文本模式 regen 承载，故保留原始二进制补丁；`.gitattributes` 强制 `*.cmd` 在工作树为 CRLF 而 `git show` 返回 LF blob，故 regen 必须忽略纯行尾差异而非产出伪 CRLF 补丁。合并的 `write_out` 以默认 umask 建文件、丢掉 git 的 `100755` 可执行位，使 typecheck 闸的 `serial-heavy.sh` spawn 报 `EACCES`；sweep 后须按 `git ls-files -s` 恢复可执行位。六条 session-panel/sidebar-right focused 测试失败（docking/section-order 持久化、global-panel glow）是 master 存量基线红灯：同样六条在 alpha.1 master 头失败且失败集逐字节相同，故本重做零新增回归，那些失败属另一个治本批。declarations verdict 闸（`scripts/compare-declarations.ts`）加了 allowlist 机制（`scripts/declarations-allowlist.json`，`{file, reason, guide}` 条目，`guide` 须解析到实存升级指南）：上游 rewind 删除掉了七个公共声明文件，allowlist 经 `docs/upgrade-guide/v0.3.0-alpha.1/client-ui-rewind-removed/guide.md` 正当化它们，而非 skip 闸。未列 drop 仍 fail、guide 不存在拒该条目、allowlist 缺失保持原 fail-on-any-drop 行为。本 note 承接 [alpha.1 干净重做](2026-12-12-base-upgrade-030a1-clean-refork.zh.md)；此处的 emit 碰撞修复解决了该 note 留待后续的 residual 路由问题，而其 alpha.1 专属教训仍然有效。