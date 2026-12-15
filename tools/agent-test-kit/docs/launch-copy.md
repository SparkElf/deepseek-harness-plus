# Agent Test Kit — GitHub launch kit (EN / ZH copy)

This document contains ready-to-paste GitHub copy in plain language: repository identity, topics, release notes, an announcement post, and short social variants. Chinese copy lives in [launch-copy.zh.md](./launch-copy.zh.md).

## Repository identity

| Field | Suggested copy |
|---|---|
| Repo name | `agent-test-kit` |
| Short description (EN) | A semantic, reusable, incremental test management framework for the AI age: business-level tests, reusable modules, change-based selection, and closed-loop proof. |
| Short description (ZH) | 面向 AI 时代的语义化、可复用、增量化的测试管理框架：用业务语义写测试、沉淀可复用模块、按改动精准选测，并用闭环证明结果真实可用。 |
| Tagline | **A semantic, reusable, incremental test management framework for the AI age.** / **面向 AI 时代的语义化、可复用、增量化的测试管理框架。** |
| GitHub topics | `agentic-testing`, `test-governance`, `test-automation`, `impact-analysis`, `semantic-testing`, `reusable-tests`, `e2e-testing`, `ai-agents`, `developer-tools`, `typescript`, `cli` |
| License | MIT |
| Status | `0.1.0-alpha` — API may change |

## Launch assets

| Asset | Path | Use |
|---|---|---|
| Hero (EN) | [`../assets/hero-en.png`](../assets/hero-en.png) | Repository social preview / README header |
| Hero (ZH) | [`../assets/hero-zh.png`](../assets/hero-zh.png) | Chinese README / Chinese announcement |
| Architecture | [`../assets/architecture.png`](../assets/architecture.png) | "How it works" section |
| Closed loop | [`../assets/closed-loop.png`](../assets/closed-loop.png) | Five-step acceptance contract |
| Real output | [`../assets/terminal-demo.png`](../assets/terminal-demo.png) | Proof point / release notes |

## Key messages

1. **Semantic: tests expressed in business language.** Login, opening a workspace, sending a message, closing dialogs become named, documented semantic test modules with stable page identifiers instead of hard-coded click selectors.
2. **Reusable: modules, scenarios, and adapters written once and used everywhere.** The tool generates `FLOWS-CATALOG.md`; check the catalog before writing a test, reuse what exists, generate new scenarios from one template, and share adapters and config across scenarios and environments.
3. **Incremental: run only the tests a change can affect.** One impact map covers code paths, config files, dynamic plugin wiring, and business scenarios; `test-kit affected` shows what will run before running it, and the rules check catches anything left uncovered.
4. **Closed-loop proof: a pass has to survive verification.** Every scenario goes through prepare, act, check live, check after restart, recover and clean up. It checks the page, the backend, and state after restart, and fails on page errors, failed requests, or server errors.
5. **An AI-age workflow with sensible defaults.** AI assistants get a shared workflow plus automatic drift checks; ego-lite browser, Linux resource limits, a DSH reference adapter, and a local simulated AI service are the defaults, each replaceable.

## GitHub Release: v0.1.0-alpha

**Title:** `v0.1.0-alpha — a semantic, reusable, incremental test management framework for the AI age`

**Body:**

> **0.1 preview.** Agent Test Kit is tested and usable in our reference project, but it is not yet a mature, general-purpose standard.
>
> ### Goal
>
> **A semantic, reusable, incremental test management framework for the AI age.**
>
> ### Three pain points it fixes
>
> - **One-off scripts pile up with no reuse:** common operations become shared business steps with a generated catalog and a standard scenario template.
> - **Change-based testing misses dynamic wiring:** one impact map covers config, plugin wiring, and scenarios; uncovered code or scenarios fail the rules check.
> - **A click test can pass without proving anything:** five-step closed loop checks page and backend, rejects runtime errors, and re-checks after refresh or restart.
>
> ### What's inside
>
> - **Commands:** `init`, `new-journey`, `gen-catalog`, `lint`, `affected`
> - **Change-based selection:** code paths, config files, escalation rules, browser replays, and full scenarios
> - **Shared business steps:** `tests/flows/*.flow.ts` and generated `FLOWS-CATALOG.md`
> - **Five-step scenarios:** prepare, act, check live, check after restart, recover and clean up
> - **Browser driver + app adapter:** ego-lite by default; DSH reference adapter
> - **Local simulated AI service** for repeatable chat turns without an API key
>
> ### Verified in this release
>
> - 8 framework test files / 34 unit tests passing
> - 7/7 reference business scenarios passing on an isolated test server, including a real plugin switch persisted across a restart
> - Automatic checks cover framework unit tests, package build, changed-related unit tests, and a conditional browser replay job
> - The standalone package includes built JavaScript, type declarations, command-line entry, templates, agent instructions, images, and docs
>
> ### Known limits
>
> - No second real project outside ours has adopted it yet
> - The full browser replay job on hosted CI is still stabilizing and exposed existing failures in old browser tests
> - Browser scenarios default to the Windows/WSL ego-lite driver; Linux resource limits apply to the Linux/WSL side
> - Preview releases may include breaking changes
>
> ### Try it
>
> ```bash
> pnpm --dir tools/agent-test-kit test
> pnpm --dir tools/agent-test-kit run build
> node tools/agent-test-kit/bin/test-kit.mjs init --dir ../my-app
> ```
>
> Read the [README](../README.md) for the three pain points, the five-step loop, and how to replace the defaults.

## Announcement post

We built **Agent Test Kit** because we kept running into the same three testing problems while building software with AI coding assistants:

1. **Every task left behind another one-off verification script.** Login, navigation, and closing dialogs were copied again and again, and there was no shared library of business steps.
2. **Test selection was either too narrow or ran everything.** A change to a config file or plugin wiring could be missed by static import-based test selection, so we either shipped untested or waited for the whole suite.
3. **A test could click a button, exit green, and still prove nothing.** It did not check whether the backend saved anything, whether the state survived a refresh or restart, or whether the page threw errors.

Agent Test Kit fixes those three problems with one workflow:

- **Write common operations once as semantic test modules.** Login, workspace creation, messaging, and dialog cleanup become named, documented semantic modules; the tool generates a catalog of reusable modules, and new scenarios are created from one standard five-step template.
- **Pick tests from the actual change.** One impact map covers code paths, config files, plugin wiring, and business scenarios. `test-kit affected --plan` shows exactly which unit tests, browser replays, and scenarios will run; uncovered code or scenarios fail the rules check.
- **Make "passed" mean something.** Every scenario must go through prepare → act → check live → check after restart → recover and clean up. It checks the page against real backend data, rejects page errors, failed requests, and unexpected server errors, and checks both sides again after a refresh or restart.

Our reference project has 7/7 business scenarios passing on an isolated test server, and automatic checks for framework tests, changed-related unit tests, and a conditional browser replay job. This is still a **0.1 preview**: the core workflow works and is tested, while external adoption, replay stability, and API stability are still being worked on.

**Know what to test. Reuse what you write. A green click is not a pass.**

## Short social posts

| Channel | Copy (EN) |
|---|---|
| GitHub / X | Tired of writing a new verification script for every task and waiting for the whole suite after a one-line change? Agent Test Kit turns common operations into reusable business steps, picks tests from the actual change, and checks page + backend + restart state. `0.1 preview` is open for feedback. |
| LinkedIn | We open-sourced the 0.1 preview of Agent Test Kit. It fixes three everyday testing problems: one-off scripts with no reuse, change-based test selection that misses config and plugin wiring, and click tests that pass without proving backend or restart persistence. It ships simple commands, shared business steps with a catalog, a five-step acceptance loop, and sensible defaults (including a default browser driver, Linux resource limits, and a reference adapter). |
| GitHub / X (ZH) | 每次验证从零写脚本？改一行代码等整套测试？点了按钮没报错就算过？Agent Test Kit 把常用操作变成可复用步骤，按改动精准挑测试，并用五步闭环核对页面、后台和重启后的状态。0.1 预览版开放试用。 |
| LinkedIn (ZH) | 我们开源了 Agent Test Kit 的 0.1 预览版。它针对三个日常测试痛点：一次性脚本没有复用、按改动选测试漏掉配置和插件装配、只点页面不验证后台和重启后状态。提供共享业务步骤与步骤清单、五步验收闭环、按改动挑测试，以及一套可直接替换的默认配置（默认浏览器驱动、Linux 资源限制、参考适配器）。 |

## Messaging guardrails

| Do say | Don't say |
|---|---|
| "Fixes three testing pain points: scripts with no reuse, coarse change-based selection, click tests that don't prove persistence" | "Just another E2E runner" |
| "0.1 preview, tested in our reference project" | "Production-ready" or "battle-tested at scale" |
| "7/7 reference business scenarios green on an isolated test server" | "Works for every app out of the box" |
| "Defaults you can replace" | "Zero-config" |
| "One shared library of business steps" | "Drop-in Playwright replacement" |
| "External adoption, replay stability, and API stability still being worked on" | "Industry-standard / big-tech proven" |