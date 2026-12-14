# Agent Note：session-query 优化补丁对纯官方源零 fuzz 重放

Status: implemented

[English](2026-12-14-session-query-patch-official-base.md) | 中文

## 问题

IO 风暴重移植与后续 restore 登记的 session-query 优化补丁，是按 fork 已改源生成的 delta。Plus patchSet 模型对纯官方 `sourceBase` 重放每个登记补丁，故每个补丁上下文必须对官方源零 fuzz。对官方修订逐个 `git apply --check` 实测，`session-query-worker-cold-read-offload`（jsonl `README.i18n.yaml`）、`session-query-async-document-build`（`documents.ts`）、`session-query-sqlite-cjk-async-title`（sqlite `README.i18n.yaml`）均失败，282 boot-smoke 停步。

基线错误之下还藏一层：这些补丁与现存 `residual-packages-session-query-session-query`、`residual-packages-session-query-session-query-sqlite`、`session-query-sqlite-plus`、`residual-packages-session-session-persistence-jsonl` 条目在共享文件（`documents.ts`、sqlite `src/index.ts`、README、tests、jsonl README）上重叠。按声明序以 `git apply --3way` 重放会在这些文件产冲突标记。

## 决策

**把优化补丁重生为整包 official→master 零 fuzz delta，并让每个文件由单一补丁独占。** `session-query-worker-cold-read-offload`（session-persistence ＋ jsonl）、`session-query-async-document-build`（session-query）、`session-query-sqlite-cjk-async-title`（sqlite）各自成为其包全部文件的唯一补丁，吸收重叠的 residual/plus 改动。被吸收的四个条目——`residual-packages-session-query-session-query`、`residual-packages-session-query-session-query-sqlite`、`session-query-sqlite-plus`、`residual-packages-session-session-persistence-jsonl`——退役并删除其载荷文件（203→199 条目）。`tool-session-query-plus` 本就对官方零 fuzz，不变；`residual-packages-session-query-session-log-export` 本就 `--check` 过，保留。

**不改任何源码与行为。** restore 携带的全部优化——worker 冷读卸载、异步校验、异步建文档、CJK 分词、schema 迁移、title 索引、`_reconcileBestEffort`、SQLite snippet 窗口投影、会话 byte ceiling、tool stale-cursor 重试——以及 graceful `reconcileBudgetMs` 预算与 stale-cursor 续搜，原样随重生补丁携带。inventory 守卫的 `reconcileBudgetMs` 标记改指吸收后的 `session-query-sqlite-cjk-async-title` 条目。

## 备选方案

**仅对官方重生失败补丁，保留 residual/plus 条目。** 拒绝：重生补丁仍会在共享文件上重复 residual/plus 改动，顺序 `--3way` 重放仍冲突。单所有权是干净重放的必要条件。

**保留退役条目名，把文件所有权拆给互不重叠的补丁。** 拒绝：同一文件仍可由两个条目触及，留下未来重叠回归隐患，且补丁名实不符（async-document-build 条目将只携带一个测试）。吸收保持每文件单一所有者，且名实相符。

## 影响

patchSet 从纯官方源干净重放：五个 session-query 补丁对官方修订 `git apply --check` 全过，按声明序重放全部 199 源补丁逐字节复现 master 源（仅 gitignored `lib` 构建产物差异）。282 boot-smoke 补丁应用门通过。退役四条目永久消除共享文件重叠隐患；graceful 预算与 stale-cursor 行为保留在吸收补丁内。优化理据见 [IO 风暴重移植 Note](2026-12-14-session-query-io-storm-re-port.zh.md)，restore 面见 [restore Note](2026-12-14-restore-session-search-plus-patches.zh.md)。

## 测试

验收即重放不变量：五补丁对纯官方 `git apply --check` 全过；199 补丁声明序 `--3way` 重放 applied=199 fail=0 且源逐字节复现。`verify:plus-governance` 绿；inventory ＋ patches ＋ budget spec 24 绿；focused ＋ 消费者套件 575 绿；tsrs typecheck 绿。源不变，故无行为测试差异。