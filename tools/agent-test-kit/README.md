# Agent Test Kit

English | [中文](README.zh.md)

<p align="center">
  <img src="./assets/hero-en.png" alt="Agent Test Kit — Reusable Flows. Incremental Testing. Real-User Closed Loop." width="100%" />
</p>

**A semantic, reusable, incremental test management framework for the AI age.**

Agent Test Kit (`@dsh/agent-test-kit`) turns AI-assisted testing from throwaway verification scripts into governed, compounding engineering assets—enforced automatically by static lint rules and CI gates.

---

## The Problem with AI-Generated E2E Scripts

When AI coding agents write verification scripts on the fly, teams quickly run into three failure modes:

- **Disposable Script Sprawl:** Every task spawns another one-off `*-verify.mjs` file that rewrites login, navigation, and modal selectors from scratch. A single UI tweak breaks dozens of scripts.
- **Blind Test Selection:** Static import graphs miss configuration files, plugin wiring, and runtime mounts—forcing teams either to risk silent regressions or to run the entire test suite on every commit.
- **False-Green Verification:** A script clicks through the UI and exits `0` while uncaught console errors, failed API requests, or state that vanishes on page reload go completely unnoticed.

---

## Core Capabilities

### 1. Reusable Flows (`tests/flows/*.flow.ts`)
Encapsulate business actions (`login`, `createWorkspace`, `togglePlugin`) once as parameterized semantic functions anchored by `data-testid`, eliminating brittle click chains across test files.
- `test-kit gen-catalog` indexes every flow into `FLOWS-CATALOG.md` so humans and AI agents check existing building blocks before writing new ones.
- When UI structure changes, fix **one** flow module and every dependent scenario recovers automatically.

### 2. Incremental Testing (`tests/impact-domains.yaml`)
Map source directories, config files, and dynamic plugin registrations directly to the unit tests, browser replays, and acceptance journeys they affect.
- `test-kit affected --plan` computes the exact minimal test set for your git diff and prints why each target was selected before running.
- `test-kit lint` blocks unmapped source paths and ad-hoc verification scripts from entering `master`.

### 3. Real-User Closed Loop
Every acceptance journey drives a real browser through five sequential gates and captures step-level diagnostics, console/network logs, and screenshots on failure:

| Phase | Verification Gate | Failure Localization |
|---|---|---|
| **01 Prepare** | Seed test data, auth session, and runtime environment | Adapter environment setup, seeding, or login steps |
| **02 Act** | Simulate user actions in a real browser strictly through shared semantic flows (raw write handles stripped) | Fragile selectors or raw clicks leaking outside `tests/flows/*.flow.ts` |
| **03 Check Live** | Confirm live UI matches backend state with zero console, network, or server errors | UI rendering drift or unhandled API/runtime errors |
| **04 Check After Restart** | Reload or restart the application and verify state and session persistence | Storage persistence, session cookies, or startup hydration (no arbitrary `sleep`) |
| **05 Recover & Clean Up** | Validate error recovery paths and clean up test artifacts even after failures | Teardown hooks and idempotent cleanup logic |

---

## Quickstart

> **0.1 Preview:** `@dsh/agent-test-kit` can be built and executed directly from this repository while the 1.0 npm package API is finalized.

### Run from Repository

```bash
# 1. Run framework unit tests and build the CLI + type declarations
pnpm --dir tools/agent-test-kit test
pnpm --dir tools/agent-test-kit run build

# 2. Scaffold flows, journey template, impact map, catalog, and CI hooks into a target app
node tools/agent-test-kit/bin/test-kit.mjs init --dir ../my-app

# 3. Run governance checks and preview change-based incremental test selection
node tools/agent-test-kit/bin/test-kit.mjs lint --config ./tests/test-kit.config.ts
node tools/agent-test-kit/bin/test-kit.mjs gen-catalog --check --config ./tests/test-kit.config.ts
node tools/agent-test-kit/bin/test-kit.mjs affected --plan --config ./tests/test-kit.config.ts
```

### Planned npm Workflow

```bash
pnpm add -D @dsh/agent-test-kit
pnpm exec test-kit init
pnpm exec test-kit new-journey <journey-name>
pnpm exec test-kit affected --plan
```

---

## Core / Adapter Architecture

Agent Test Kit isolates its app-agnostic `core/` engine from your project adapter (`tests/test-kit.config.ts` and `tests/adapters/<app>.adapter.ts`), so you can adopt test governance without rewriting your stack:

| Layer | Default | Customization |
|---|---|---|
| **Browser Driver** | `ego-lite` single-driver capture for browser events and runtime errors | Set `EGO_BROWSER_EXE` or plug in a custom runner/adapter |
| **App Adapter** | Standardized lifecycle hooks for auth, backend state checks, and restarts | Implement `tests/adapters/<app>.adapter.ts` for your app |
| **Resource Limits** | Linux memory, swap, and CPU caps (`light` / `medium` / `heavy`) | Pick a preset or disable limits on unsupported hosts |
| **Simulated AI Service** | Deterministic, API-key-free mock responses in CI | Point test config to your own mock or fixture service |
| **Driver Governance** | Enforces a single unified test runner across the repository | Override explicitly in `test-kit.config.ts` when required |

---

## Directory Layout & License

- [core/](./core) — App-agnostic engine, impact router, catalog generator, linter, and CLI.
- [templates/](./templates) — Standard 5-phase real-user browser journey runner templates.
- [skills/](./skills) — Drop-in AI agent workflow skill (`test-governance.generic.md`) enforcing flow reuse and impact mapping.
- [tests/](./tests) — Framework unit test suite.

MIT © 2026 DeepSeek
