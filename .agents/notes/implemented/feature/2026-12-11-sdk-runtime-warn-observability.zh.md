# Agent Note：SDK 运行态把警告 surfaced 到 stderr；产品面保持静默

状态：implemented

[English](2026-12-11-sdk-runtime-warn-observability.md) | 中文

## 问题

Python SDK release-shaped authoring smoke 无法观测技能 discovery 为何不齐全。exe 技能目录仅列 `office` 与 `official-plugins` 并报「Some skills could not be checked」，而已打包的 `dsh-agent-preset` 技能（`dsh-doc`、`dsh-upgrade-plugin`、`personalized-pages`）未确认。`skill-filesystem` 经 `ctx.logger.warn` 记录被跳过的根，但产品 profile 故意不为 `ctx.logger` 挂 console exporter，`session-log-deepseek` 不注册 logger exporter，`app-boot` diagnostics exporter 仅在 `boot()` 局部数组保留 startup 警告。运行态 discovery 警告因此无 exporter sink 而被丢弃：既不到 stderr（Python SDK 仅保留其 tail），也不到 session log，故 smoke 与 CI job log 都拿不到原因。

## 决策

SDK stdio profile（`@deepseek-ai/dsh-sdk-app`，Python SDK 运行态所选的 `sdk` profile）与 headless runner（`@deepseek-ai/dsh-headless`，CLI headless 面）各在 `apply` 注册 warn 级 stderr exporter：`levels.default = WARN(1)` 准入 warn/error、丢弃 info/debug，export 把 `dsh: <格式化 args>` 写入 stderr（headless 用 `internals.stderr`，sdk-app 用 `process.stderr`）。Python SDK stderr tail 与 authoring smoke `runtime_diagnostics()` 遂把 discovery 警告带入 CI job log。exporter 仅限 SDK/headless 面；web/desktop 产品 profile 保留其故意静默设计，不挂 console exporter。

## 备选方案

surface 既有 sink 被否，因无既有 sink 捕获运行态 discovery 警告：`app-boot` buffer 是 startup 局部，`session-log-deepseek` 记录 session 事件而非 logger 警告。给所有产品 profile 挂 console exporter 被否，因其在无权威依据下违背故意静默设计、改变产品运行态日志行为。读 diagnostics buffer 需新增跨层只读 accessor 与协议方法，而该 sink 本就不持有运行态警告。

## 后果

SDK/headless 运行态警告在 stderr 与 smoke 输出可观测，补全保留 authoring 契约门的可观测性而非放宽。产品 web/desktop 面不变且静默。authoring smoke 每模式 print `runtime_diagnostics()`，使未来 discovery 漂移在 CI job log 带证据。

## 验证

聚焦测试：`packages/bundle/sdk-app/tests/startup.spec.ts`（`surfaces runtime warnings to stderr for SDK-face observability`，smoke 所用 SDK 运行态 profile）与 `packages/bundle/headless/tests/headless.spec.ts`（`surfaces runtime warnings to stderr for SDK-face observability` 及负对照 `keeps product faces silent: no stderr exporter without the headless runner`）。全部 passed；sdk-app 与 headless 包 `tsrs` typecheck passed。hosted release-shaped matrix 复跑携带精确 `discoverRoot` error 供后续 SEA-aware 文件系统修。

## 关联

- `packages/skill/skill-filesystem/src/index.ts` discovery `complete=false` 路径。
- `packages/llm/llm-deepseek-api-key/src/index.ts` 产品 profile 静默 exporter 注释。
- `scripts/smoke-python-runtime.py` authoring `runtime_diagnostics()` surface。