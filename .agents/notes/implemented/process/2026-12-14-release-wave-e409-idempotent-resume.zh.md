# Agent Note: release-wave 把 npm E409 归类为已发布

Status: implemented

[English](2026-12-14-release-wave-e409-idempotent-resume.md) | 中文

## 问题

续跑的 release wave 会重发上一次中断运行已发布版本的成员。npm 回 E409（"Cannot publish over previously published/staged version"），publish-package.mjs 与 publish-plus.mjs exit 1，指挥器把整波标 failed。failed 标记跳过 readback 与 npmmirror sync，被阻塞的 plus 波也到不了 publish-plus 尾部的 latest-tag sync，于是每次重试都撞同一堵 E409 墙，发布无法收尾。deploy-reconcile-unify 的 wave-state 记录全部 31 个插件成员在已发布版本上 "command failed exit 1"。

## 决定

[release-wave.mjs](../../../../scripts/release/release-wave.mjs) 捕获每个成员命令的输出，把 npm 的 E409 冲突消息（`Cannot publish over previously published version` / `previously staged version`）归类为已发布：成员记 `published`，波继续，readback 证明 registry 供应该版本且 `latest` 解析到它。任一命令被 E409 跳过时，指挥器在 readback 前对 `distributionSyncNames` 跑 `syncLatestTags`，补上中断的 publish-plus 尾部未完成的 tag 同步。其他任何非零退出仍使波 failed、写 failed 标记并跳过 readback 与 sync。成员输出在其命令完成时回显，因为归类需要完整缓冲。

## 备选与否决

**在各 publisher 内部容忍 E409。** 否决：续跑语义归指挥器所有，其注入 runner 的 spec 在一处归类结果；publisher 对手动运行保持响亮——手动场景的 E409 可能是版本被别的构建占用，而非本波自己的早前发布。

**任何失败只要 registry 已供应该版本就视为成功。** 否决：把构建或校验失败与已发布状态混为一谈。E409 冲突消息是精确信号，readback 仍是供给证明。

**跳过 E409 但不做 readback。** 否决：staged 但未供给的版本仍须使波失败；readback 的 pending/staleTags 判定就是该证明。

## 后果

中断后启续的波幂等收尾：E409 成员被跳过、latest tag 被同步、readback 与 npmmirror sync 照跑。[release-wave.spec.ts](../../../../scripts/release/release-wave.spec.ts) 钉住负对照：published 与 staged 两种 E409 变体带 sync 完成，非 E409 的 409 冲突仍使波 failed 并阻塞 plus，真失败仍跳过 readback 与 sync。同版本不同内容的占用无法从 npm 的 E409 语义检出；ship 前的版本占用核对仍是该场景的守卫。
