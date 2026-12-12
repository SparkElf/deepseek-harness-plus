# Agent Note: CI bump-only 跳过过滤器

Status: implemented

[English](2026-12-12-ci-bump-only-skip-filters.md) | 中文

## 问题

[KEEP17 重建](2026-12-11-ci-rebuild-keep17-contracts.zh.md)与[孤儿模式退役](2026-12-12-ci-orphan-modes-and-doc-graphs-retirement.zh.md)之后，每个 pull request 仍在 hosted runner 上跑契约套件（约 3–4 分钟）、declarations before/after/verdict 链（约 4 分钟）与两个 release pack 作业（约 4 分钟）。发布 bump 类 pull request 只携带版本/pin manifest、lockfile 与 Agent Notes；面向源码的套件在每次 bump 上重复验证未改动的源码。用户的裁量：「CI 太冗余能删就删」。

## 决策

`ci.yml`、`release.yml`、`release-vendor.yml` 各设一个 `pr-scope` 作业，对 pull request 的改动文件清单运行 [scripts/ci-pr-scope.mjs](../../../../scripts/ci-pr-scope.mjs)（base 与 head 之间 `git diff --name-only --no-renames`；`--no-renames` 保留 rename 两侧，源码文件改名进 note 路径无法蒙混）。作业 checkout merge ref 而非 head：`pull_request` 的 workflow 来自 merge commit，切自过滤器落地前的 head 枝自身树里没有分类器脚本，merge 树从 base 携带脚本，head sha 只 fetch 来做 diff。作业输出不能跨 workflow，故每个 workflow 自带同构副本；release 侧副本仅在 `pull_request` 事件运行。每个受门控作业的条件显式引用分类器结果（`needs.pr-scope.result != 'success'`）：GitHub 对 needs 链上游失败做传递性跳过，除非该作业自身 `if` 带状态函数，故 scope 作业失败或被跳过时所有受门控作业全量照跑。

bump 白名单取实际 bump 面：`packages/bundle/*/package.json`（profile pins 就在此 manifest 内）、`packages/plus/*/package.json`（[bump-plus](../../../../scripts/release/bump-plus.mjs) 成员 glob）、`downstream/packages/plugins/*/package.json`、`downstream/upstream.lock.json`、`pnpm-lock.yaml`、`.agents/notes/**`。docs、scripts、workflows、源码、tsconfig、vendor、patches 均不在白名单：触及即全量 CI。`bump-only` label 是作者的显式断言，即使 diff 超出白名单也跳过契约套件与 declarations；`base-upgrade` label 恒优先，因为 declarations before 侧必须度量新上游基线。默认 `pull_request` 事件类型生效：label 在下一次 opened/synchronize/reopened 运行时生效，打 label 事件本身不重触发。

契约套件在 bump-only 时整作业跳过。KEEP17 是单一 `ci-contracts` 模式；其读 manifest 的门（product-use、plugin-packages、package-paths、repository-references）在 bump-only pull request 上不在 hosted 运行。这些记录由本地覆盖承接：pre-commit 的 pairing、archived-note、whitespace、vendor-manifest 钩子，每次发布 bump 推送前的 spec/governance 实跑，以及全 PR 保留的 Dependency layout——它验证 manifest/lockfile 安装真相（`verify-package-dependencies`、`verify-npm-install-layout`）。declarations 链经 `declarations-base` 跳过传导，矩阵与 verdict 各自在 needs 与条件里显式携带分类器子句：无状态函数的条件会在 needs 链上游失败时被传递性跳过，令 verdict 对着缺失产物比较。

两个 pack 作业按不含 label 的机械白名单跳过（`pack-skippable`），源码改动即使挂 `bump-only` label 也保留 pack 验证，`base-upgrade` pull request 恒 pack。两作业是不同发布序列而非重复：`release.yml` pack `@deepseek-ai` dsh 族（另为自身 packed-install 验证附带 vendor 与 Landlock tarball），`release-vendor.yml` pack 九个 vendored Cordis 包。dsh 族的 scope 过滤排除 `@sparkelf` plus 成员，且 [verify-packed-install](../../../../scripts/release/verify-packed-install.ts) 只安装 `--from` 下的 tarball 并驱动 `@deepseek-ai/dsh`；plus bundle tarball 不进入任一验证，故 plus bump 不改变 pack 作业所证明的内容。Dependency layout、issue policy、issue lifecycle 与 upstream-only 的 Cloudflare preview 零改动。

## 曾考虑的替代

**按 paths 把 KEEP17 拆成 source-gates 与 doc-gates 两作业。** 否决：需新增 run-gates 模式并对十七门逐门分类，有错分风险，而保留的 doc 门恰是 bump-only 改动从不触及的。

**paths-filter action 或 workflow 级 `paths` 过滤。** 否决：外部 action 违背本仓自包含 CI；workflow 级跳过根本不产生 check run；作业级跳过保持可见，且不触碰必需检查（`Required PR evidence`、`Diff and composition metadata`）。

**仅在 `packages/bundle/` 未触时跳过 pack。** 初始保守规则，经上述 scope 核证后由 lead 批准取代：plus bump 不改 dsh/vendor tarball 源，为 bundle manifest bump 保留 pack 是在重复验证未改动的族。

**用 GitHub API files 清单取三点语义。** 否决：为边际收益引入分页与 token 面；两点树 diff 下 base 侧漂移只会添加无关路径，分类保持保守。

**为分类器 checkout head。** 否决：head 枝早于过滤器落地时，merge-ref workflow 仍会调度该作业，而 head-only checkout 无分类器脚本可跑；merge ref 从 base 携带脚本。

## 后果

bump-only pull request 跳过契约套件、declarations 链与两个 pack 作业（约 11 分钟 hosted 时间）；Dependency layout 与 issue 工作流照跑。源码改动 pull request 的每个作业与此前完全一致——引入本机制的 pull request 自身即 hosted 负对照，一个 notes-only scratch pull request 在关闭前演示了跳过，一个 pre-filter scratch pull request（head 切自过滤器落地前、diff 非白名单）演示了分类器从 merge ref 运行且全量 CI。[scripts/ci-pr-scope.spec.ts](../../../../scripts/ci-pr-scope.spec.ts) 钉住白名单正负例、label 优先级、merge-ref checkout、每个受门控作业的 fail-open 子句与 workflow 接线。`bump-only` label 为本仓新增；`base-upgrade` 保持其 declarations 含义。KEEP17 重建 note 仍是保留套件本身的权威。
