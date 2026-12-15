# Agent Test Kit — GitHub launch kit (EN / ZH copy)

This document contains ready-to-paste GitHub copy: repository identity, topics, release notes, an announcement post, and short social variants. Chinese copy lives in [launch-copy.zh.md](./launch-copy.zh.md).

## Repository identity

| Field | Suggested copy |
|---|---|
| Repo name | `agent-test-kit` |
| Short description (EN) | Closed-loop test governance for AI-built apps: impact routing, semantic flows, persistence-proof journeys, and agent-ready evidence. |
| Short description (ZH) | 面向 AI 应用的闭环测试治理框架：按影响面选测、语义 flows、持久化闭环旅程、Agent 可读证据。 |
| Tagline | **Not a click test. A closed-loop proof.** / **不是点一下就算过，而是完整闭环的可验证证明。** |
| GitHub topics | `agentic-testing`, `test-governance`, `test-automation`, `impact-analysis`, `e2e-testing`, `ai-agents`, `developer-tools`, `typescript`, `cli` |
| License | MIT |
| Status | `0.1.0-alpha` — API may change |

## Launch assets

| Asset | Path | Use |
|---|---|---|
| Hero (EN) | [`../assets/hero-en.png`](../assets/hero-en.png) | Repository social preview / README header |
| Hero (ZH) | [`../assets/hero-zh.png`](../assets/hero-zh.png) | Chinese README / Chinese announcement |
| Architecture | [`../assets/architecture.png`](../assets/architecture.png) | "How it works" section |
| Closed loop | [`../assets/closed-loop.png`](../assets/closed-loop.png) | Five-phase journey contract |
| Real output | [`../assets/terminal-demo.png`](../assets/terminal-demo.png) | Proof point / release notes |

## Key messages

1. **AI-generated code needs proof, not just clicks.** Every journey verifies live UI, backend readback, zero runtime errors, reload/restart persistence, recovery, and cleanup.
2. **Route the change, not the whole suite.** The impact router handles config files, dynamic plugin wiring, escalation globs, replay specs, and journey mappings that a static import graph misses.
3. **Reusable semantic flows, not copy-pasted selectors.** Flows are anchored on `data-testid`; the catalog and AST lint keep them fresh and discoverable.
4. **Deterministic tests for AI features.** A keyless mock Messages API and replay path remove real-model flakiness from closed-loop runs.
5. **Opinionated defaults, replaceable seams.** ego-lite, Linux cgroup budgets, and the DSH reference adapter are the blessed defaults; each has an explicit override path.

## GitHub Release: v0.1.0-alpha

**Title:** `v0.1.0-alpha — Closed-loop test governance for AI-built apps`

**Body:**

> **Alpha release.** Agent Test Kit is usable and verified in our reference integration, but its API is pre-1.0 and external adoption is still being validated.
>
> ### What's inside
>
> - **CLI core:** `init`, `new-journey`, `gen-catalog`, `lint`, `affected`
> - **Impact routing:** path/domain/subtag mapping with escalation globs, static leaves, replay specs, and journey selection
> - **Closed-loop journeys:** five phases — setup, act, assert live, persistence, recovery + cleanup
> - **Carrier + adapter model:** opinionated ego-lite default; DSH reference adapter
> - **Determinism:** keyless mock LLM + replay evidence
> - **Packaging:** standalone `dist/*.js` + `*.d.ts`, dual-mode `bin`, bundled templates and agent skill
>
> ### Verified in this release
>
> - 8 framework test files / 34 unit tests passing
> - 7/7 reference closed-loop journeys passing on an isolated source target (`:3091`), including a real plugin bundle toggle persisted across restart
> - PR CI runs framework tests, package build, affected plan, affected unit selection, and a gated replay job
> - `npm pack --dry-run` includes 30 files (dist, bin, templates, skills)
>
> ### Known limits
>
> - First external-project onboarding is not done yet
> - Full hosted-runner build + Chromium + replay path has not yet been exercised by a replay-selected PR
> - UI journeys default to the Windows/WSL ego-lite carrier; the cgroup budget applies to the Linux/WSL side
> - API may change between alpha releases
>
> ### Try it
>
> ```bash
> pnpm --dir tools/agent-test-kit test
> pnpm --dir tools/agent-test-kit run build
> node tools/agent-test-kit/bin/test-kit.mjs init --dir ../my-app
> ```
>
> Read the [README](../README.md) for architecture, the five-phase journey contract, and override seams.

## Announcement post

We built **Agent Test Kit** because AI coding agents made writing code faster than verifying it. A test that clicks a button and exits 0 can miss the real failures: the backend write failed, state is lost after refresh, or a runtime error was silently ignored.

Agent Test Kit turns acceptance testing into a closed loop:

- **Impact-routed execution**: a change selects the right domains and tiers — unit, replay, and closed-loop journeys — including config, dynamic wiring, and escalation paths that import graphs miss.
- **Semantic flows**: reusable `data-testid`-anchored interactions live in flows and are projected into a generated catalog.
- **Closed-loop journey contract**: setup → act → assert live (UI + backend + zero runtime errors) → persistence (reload/restart) → recovery + cleanup.
- **Agent-friendly evidence**: every failure reports the failed phase, diagnostics, artifacts, and a next hint; the mock LLM path makes AI-app turns deterministic without API keys.
- **Opinionated best-practice defaults**: ego-lite as the default UI carrier, cgroup resource budgets on Linux, and a complete DSH reference adapter — with explicit override seams.

Our reference integration already has 7/7 journeys green on an isolated `:3091` target and a CI pipeline that runs framework unit tests, affected unit selection, and a gated replay job.

This is **0.1 alpha**: the core loop works and is tested, but we are still validating external adoption, full hosted replay, and API stability. If you use coding agents and care about tests that prove behavior, follow the repository and share your first integration blockers.

**Not a click test. A closed-loop proof.**

## Short social posts

| Channel | Copy (EN) |
|---|---|
| GitHub / X | AI agents write code fast; tests should prove it works. Agent Test Kit routes changes, drives real UI flows, verifies backend + persistence, keeps evidence. `0.1 alpha` is open for feedback. |
| LinkedIn | We just open-sourced the alpha of Agent Test Kit — a CLI framework for closed-loop testing of AI-built apps: impact-routed CI, semantic flows, five-phase journeys, mock-LLM determinism, and evidence-first failures. ego-lite + cgroup + reference adapter are opinionated defaults; replaceable seams included. |
| GitHub / X (ZH) | AI 写代码越来越快，测试不能只停留在“点一下没报错”。Agent Test Kit 把影响面选测、语义 flows、五步闭环旅程、Mock LLM 和证据归档串起来，0.1 alpha 开放试用。 |
| LinkedIn (ZH) | 我们开源了 Agent Test Kit 的 0.1 alpha：一套面向 AI 应用与 Coding Agent 的闭环测试治理框架。按变更选测、同时验证界面/后端/持久化、失败输出阶段诊断和证据；默认内置 ego-lite、cgroup 资源预算与 DSH 参考适配器，同时保留替换入口。 |

## Messaging guardrails

| Do say | Don't say |
|---|---|
| "0.1 alpha, usable and verified in our reference integration" | "Production-ready" or "battle-tested at scale" |
| "7/7 reference journeys green on isolated :3091" | "Works for every app out of the box" |
| "Opinionated defaults with override seams" | "Zero-config" |
| "Built around ego-lite as the default UI carrier" | "Drop-in Playwright replacement" |
| "Impact-routed unit/replay/journeys" | "Replaces all your existing test tooling" |
| "External adoption still being validated" | "Industry-standard / big-tech proven" |