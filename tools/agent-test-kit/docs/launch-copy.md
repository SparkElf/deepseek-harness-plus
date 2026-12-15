# Agent Test Kit — GitHub launch kit (EN / ZH copy)

This document contains ready-to-paste GitHub copy: repository identity, topics, release notes, an announcement post, and short social variants. Chinese copy lives in [launch-copy.zh.md](./launch-copy.zh.md).

## Repository identity

| Field | Suggested copy |
|---|---|
| Repo name | `agent-test-kit` |
| Short description (EN) | Incremental, semantic, reusable test governance for AI-built apps: change-aware test selection, `data-testid` flows, and closed-loop journeys. |
| Short description (ZH) | 面向 AI 应用的增量、语义化、可复用测试治理框架：按变更选测、语义 flows、可复用 journey 与闭环证据。 |
| Tagline | **Incremental. Semantic. Reusable. Not a click test — a closed-loop proof.** / **增量、语义化、可复用 —— 不是点一下就算过，而是完整闭环的可验证证明。** |
| GitHub topics | `agentic-testing`, `test-governance`, `test-automation`, `impact-analysis`, `semantic-testing`, `reusable-tests`, `e2e-testing`, `ai-agents`, `developer-tools`, `typescript`, `cli` |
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

1. **Incremental testing — run only what a change can affect.** `test:affected` routes a diff through `impact-domains.yaml` to exact domains, subtags, and tiers (`unit` / `replay` / `journeys`), including config, dynamic wiring, escalation globs, replay specs, and journey mappings. Unmapped modules and journeys fail lint so the routing map cannot drift.
2. **Semantic testing — describe intent, not DOM click chains.** Reusable flows call the UI through `data-testid` anchors (`loginWithCredentials`, `selectOrCreateWorkspace`, ...); journeys compose flows into explicit phases: setup → act → assert live → persistence → recovery + cleanup.
3. **Reusable testing — one flow library, many scenarios.** `FLOWS-CATALOG.md` is generated from flows; the same flows, adapter, tiers, and escalation map serve every journey, lane, and profile; `init` / `new-journey` scaffold from the same templates.
4. **Closed-loop proof — the guardrail that makes the pillars trustworthy.** `assertLive` checks UI + backend readback; `persistenceCheck` reloads or restarts and re-verifies; runtime capture fails on pageerror / console.error / failed requests / unexpected 5xx; failures include phase, diagnostics, artifacts, and next hint.
5. **Opinionated best-practice defaults.** ego-lite as the default UI carrier, Linux cgroup resource budgets, keyless mock LLM, and a DSH reference adapter — with explicit override seams (env/config/adapter).

## GitHub Release: v0.1.0-alpha

**Title:** `v0.1.0-alpha — incremental, semantic, reusable test governance for AI-built apps`

**Body:**

> **Alpha release.** Agent Test Kit is usable and verified in our reference integration, but its API is pre-1.0 and external adoption is still being validated.
>
> ### Three core pillars
>
> - **Incremental testing:** change-aware routing across unit / replay / journeys, with drift lint.
> - **Semantic testing:** reusable `data-testid`-anchored flows + five-phase closed-loop journeys.
> - **Reusable testing:** generated flow catalog, one adapter/impact map, template-scaffolded journeys.
>
> ### What's inside
>
> - **CLI core:** `init`, `new-journey`, `gen-catalog`, `lint`, `affected`
> - **Impact routing:** path/domain/subtag mapping with escalation globs, static leaves, replay specs, and journey selection
> - **Closed-loop journeys:** setup, act, assert live, persistence, recovery + cleanup
> - **Carrier + adapter model:** opinionated ego-lite default; DSH reference adapter
> - **Determinism:** keyless mock LLM + replay evidence
> - **Packaging:** standalone `dist/*.js` + `*.d.ts`, dual-mode `bin`, bundled templates and agent skill
>
> ### Verified in this release
>
> - 8 framework test files / 34 unit tests passing
> - 7/7 reference closed-loop journeys passing on an isolated source target (`:3091`), including a real plugin bundle toggle persisted across restart
> - PR CI runs framework tests, package build, affected plan, affected unit selection, and a gated replay job
> - `npm pack --dry-run` includes the built dist, bin, templates, skills, assets, and docs
>
> ### Known limits
>
> - First external-project onboarding is not done yet
> - Hosted-runner build + replay has exposed existing upstream e2e baseline failures; replay is still being stabilized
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
> Read the [README](../README.md) for architecture, the three pillars, the five-phase journey contract, and override seams.

## Announcement post

We built **Agent Test Kit** around three things we kept needing in AI-built codebases: **incremental tests, semantic tests, and reusable tests** — with a closed-loop contract to keep them honest.

- **Incremental testing**: a change routes through one impact map to the exact domains, subtags, and tiers it can affect — unit, replay, and closed-loop journeys — including config files, dynamic plugin wiring, escalation paths, and replay specs that import graphs miss. Unmapped modules and journeys fail lint so the map cannot rot.
- **Semantic testing**: tests describe user intent through reusable flows anchored on `data-testid`, not raw DOM click chains. Journeys compose those flows into explicit phases — setup → act → assert live → persistence → recovery + cleanup — and drive the UI only through the semantic layer.
- **Reusable testing**: one flow library serves every journey, lane, and profile. `FLOWS-CATALOG.md` is generated from flows, adapters and tiers are declared once, and `init` / `new-journey` scaffold new scenarios from the same templates.
- **Closed-loop proof**: the guardrail around the pillars. `assertLive` checks live UI + backend readback; `persistenceCheck` reloads/restarts and re-verifies; runtime capture fails on pageerror, console.error, failed requests, and unexpected 5xx; failures report failed phase, diagnostics, artifacts, and a next hint.
- **Agent-ready workflow**: a generic `test-governance` skill tells agents to check impact before writing, read the flow catalog before adding a flow, and never hide persistence failures behind sleeps.

Our reference integration already has 7/7 closed-loop journeys green on an isolated `:3091` target and CI wired for framework unit tests, affected unit selection, and a gated replay job. This is **0.1 alpha** — the core loop works and is tested; external adoption, replay stability, and API stability are still being worked on.

**Incremental. Semantic. Reusable. Not a click test — a closed-loop proof.**

## Short social posts

| Channel | Copy (EN) |
|---|---|
| GitHub / X | Incremental tests, semantic flows, reusable journeys. Agent Test Kit routes a change to only the tests it affects, drives UI through `data-testid` flows, and proves backend + persistence in a closed loop. `0.1 alpha` is open for feedback. |
| LinkedIn | We just open-sourced the alpha of Agent Test Kit — a test governance framework built on three pillars: **incremental** change-aware test selection, **semantic** reusable flows/journeys, and **reusable** catalog + adapter + impact map. Closed-loop UI + backend + persistence + runtime-error checks keep them honest. ego-lite, cgroup budgets, and a DSH reference adapter are opinionated defaults with override seams. |
| GitHub / X (ZH) | 增量测试、语义化测试、可复用测试。Agent Test Kit 按变更只跑受影响的测试，用 `data-testid` 语义 flows 驱动 UI，并在闭环里验证后端、持久化与零运行时错误。0.1 alpha 开放试用。 |
| LinkedIn (ZH) | 我们开源了 Agent Test Kit 的 0.1 alpha：围绕三个支柱——**增量测试**（按变更路由 unit/replay/journeys）、**语义化测试**（业务 flows + 五阶段闭环 journey）、**可复用测试**（flow catalog + adapter + 单一影响面映射）。默认内置 ego-lite、cgroup 资源预算与 DSH 参考适配器，同时保留覆盖入口。 |

## Messaging guardrails

| Do say | Don't say |
|---|---|
| "Three pillars: incremental, semantic, reusable testing" | "Just another E2E runner" |
| "0.1 alpha, usable and verified in our reference integration" | "Production-ready" or "battle-tested at scale" |
| "7/7 reference journeys green on isolated :3091" | "Works for every app out of the box" |
| "Opinionated defaults with override seams" | "Zero-config" |
| "Built around ego-lite as the default UI carrier" | "Drop-in Playwright replacement" |
| "External adoption and replay stability still being validated" | "Industry-standard / big-tech proven" |