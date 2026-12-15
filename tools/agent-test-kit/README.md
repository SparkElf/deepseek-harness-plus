# Agent Test Kit

English | [中文](README.zh.md)

<p align="center">
  <img src="./assets/hero-en.png" alt="Agent Test Kit — incremental, semantic, reusable test governance for AI-built apps" width="100%" />
</p>

<p align="center">
  <a href="README.zh.md">中文文档</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#opinionated-defaults">Defaults</a> ·
  <a href="#alpha-maturity">Alpha status</a>
</p>

<p align="center">
  <img alt="Status: alpha" src="https://img.shields.io/badge/status-0.1%20alpha-7c3aed" />
  <img alt="Node 24+" src="https://img.shields.io/badge/node-24%2B-0f172a" />
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-0f766e" />
  <img alt="Default carrier: ego-lite" src="https://img.shields.io/badge/carrier-ego--lite-0369a1" />
</p>

**Incremental. Semantic. Reusable. Test governance for AI-built apps.**

AI coding agents can ship a feature faster than a reviewer can manually verify it. A click test is not enough: the button may work, the backend write may fail, the refresh may lose the state, and the evidence may vanish with the terminal scrollback.

Agent Test Kit makes testing three things at once:

1. **Incremental testing** — route every change to the exact domains, subtags, and tiers it can affect, including config, dynamic wiring, and escalation paths that import graphs miss.
2. **Semantic testing** — describe user intent as reusable `flows` anchored on `data-testid`; compose them into explicit journey phases instead of raw DOM click chains.
3. **Reusable testing** — share one flow library, catalog, adapter, and impact map across journeys, lanes, and profiles; scaffold new scenarios from the same templates.
4. **Closed-loop proof** — verify live UI, backend readback, zero runtime errors, reload/restart persistence, recovery, and cleanup.

It is deliberately opinionated about defaults — ego-lite for UI, cgroup resource budgets on Linux, and a DSH reference adapter — while keeping the seam replaceable for teams with a different stack.

---

## Three core pillars

**Incremental. Semantic. Reusable.** Everything else in Agent Test Kit exists to make these three properties real for agent-built software.

| Pillar | What it means | What it gives you |
|---|---|---|
| **Incremental testing** | A change routes through `tests/impact-domains.yaml` to exact domains, subtags, and tiers (`unit` / `replay` / `journeys`) — including config, escalation globs, replay specs, and journey mappings. | Runs only what the change can affect; unmapped modules and journeys fail lint so the route cannot drift. |
| **Semantic testing** | Tests express business intent: reusable flows (`loginWithCredentials`, `selectOrCreateWorkspace`, ...) drive the UI through `data-testid` anchors; journeys compose flows into explicit phases. | Tests stay readable and survive UI refactors; failures name the failed phase instead of a selector line. |
| **Reusable testing** | One flow library serves every journey, lane, and profile; `FLOWS-CATALOG.md` is generated from flows; adapters, tiers, and escalation are declared once. | New scenarios assemble from existing parts instead of growing a second test suite. |

### Guarantees built on the pillars

| Guarantee | Mechanism |
|---|---|
| Closed-loop truth | Five-phase journey contract: `setup` → `act` → `assertLive` (UI + backend) → `persistenceCheck` (reload/restart) → recovery + cleanup; `act(ui)` has no adapter write handle. |
| Zero silent runtime errors | `armEgoRuntimeCapture` fails on page errors, console errors, failed requests, and unexpected 5xx. |
| Deterministic AI turns | Keyless mock Messages API + replay/golden evidence path. |
| Agent-safe governance | AST lint + impact-domain drift + catalog freshness + generic `test-governance` skill workflow. |
| Host-safe local runs | ego-lite default carrier, Linux cgroup resource budgets, serialized heavy slots; every seam is replaceable. |

> **Not just a browser wrapper.** The framework model is *journey = contract*. Incremental routing decides what to run; semantic flows decide how to act; reusable journeys compose proof; the carrier and adapter keep the implementation replaceable.

---

## Architecture

<p align="center">
  <img src="./assets/architecture.png" alt="Architecture — one change, one routing decision, three execution lanes" width="100%" />
</p>

- **Impact Router** maps changed files to domains/subtags, selects `unit` / `replay` / `journeys`, and reports unmapped modules so drift is visible.
- **Flows** are the semantic layer: typed, reusable UI interactions anchored on `data-testid`; `FLOWS-CATALOG.md` is generated from them.
- **Journeys** are closed-loop contracts with five explicit phases.
- **Adapters** expose backend readback, auth, seed/cleanup, and restart hooks.
- **Carriers** drive the UI. The reference default is **ego-lite**; the core exposes a narrow `UiFlowSession` seam (`byTestId`, `locator`, `evaluate`, `keyboardPress`, runtime error capture).
- **Evidence** captures phase diagnostics and artifacts so an agent or engineer can inspect a failure without re-running blindly.

---

## The closed-loop journey contract

<p align="center">
  <img src="./assets/closed-loop.png" alt="The five-step closed-loop journey contract" width="100%" />
</p>

| Phase | Must prove | Failure hint |
|---|---|---|
| **01 Setup** | Fixtures, auth, and adapter preconditions are ready | Check adapter env/seed/auth steps — never hardcode pre-existing state |
| **02 Act** | Drive the UI only through `UiFlowSession` and flows | Move brittle DOM interactions into `tests/flows/*.flow.ts` |
| **03 Assert Live** | Visible UI state matches backend state; zero runtime errors / 5xx | Inspect live UI + backend readback mismatch |
| **04 Persistence** | Reload or restart carrier, wait for readiness, re-verify UI + backend | Fix durable write / hydration — never mask with sleeps |
| **05 Recovery + Cleanup** | Negative/recovery path runs and state is restored | Ensure cleanup runs in `finally` even on failure |

Failures are structured:

```text
FAILED PHASE: persistenceCheck
DIAGNOSTICS: state did not survive carrier restart
ARTIFACTS: screenshot / log / trace paths
NEXT HINT: verify backend persistence and startup hydration
```

---

## Real run, real proof

<p align="center">
  <img src="./assets/terminal-demo.png" alt="Real baseline output — 7/7 journeys pass with keyless mock LLM" width="86%" />
</p>

In the reference DSH integration, seven closed-loop journeys pass on an isolated source target on port `:3091` — including real plugin bundle toggle + restart persistence, workspace/session lifecycle, settings toggle persistence, and conversation export with a keyless mock LLM (4 replies served):

| Journey | What it proves |
|---|---|
| `auth.persistent-token-restart` | Launch-token auth issues a persistent cookie surviving carrier restart |
| `workspace-chat.lifecycle` | Workspace grouping, session creation, chrome layout, persistence |
| `sidebar-right.docking-persistence` | Right sidebar docking/fullscreen layout survives restart |
| `session-export.lifecycle` | Export picker defaults/schema + brief export + cancellation |
| `settings.proactive-and-resident` | Proactive toggle persists across restart as a single resident target |
| `skills-plaza.browse-and-toggle` | Skill center health + real plugin bundle toggle persisted across restart |
| `knowledge.nav-and-smoke` | Knowledge Base navigation renders a healthy API-backed surface |

> The reference run is real; this project is still an **alpha**. See [Alpha status](#alpha-maturity) for what is and is not hardened yet.

---

## How it works

### 1. Declare your impact route

`tests/impact-domains.yaml` is the single source of truth for “what must run when this changes”:

```yaml
escalation:
  - tests/test-kit.config.ts
  - tools/agent-test-kit/**
domains:
  chat:
    paths:
      - src/chat/**
      - tests/flows/chat.flow.ts
    tiers: [unit, replay, journeys]
    journeys:
      - session-export.lifecycle
```

The router handles things static import graphs miss: config files, dynamic plugin wiring, bundles, and escalation globs. It reports **unmapped modules** and **unmapped journeys** so the map cannot silently rot.

### 2. Write semantic flows, not click chains

```ts
// tests/flows/auth.flow.ts
export async function loginWithCredentials(ui: UiFlowSession, creds: LoginCredentials) {
  await ui.goto('/login')
  await ui.byTestId('auth-username-input').fill(creds.username)
  await ui.byTestId('auth-password-input').fill(creds.password)
  await ui.byTestId('auth-submit-btn').click()
  await ui.byTestId('app-shell').waitFor?.({ state: 'visible', timeout: 10000 })
}
```

Add stable `data-testid` anchors in components, keep flows small and reusable, then regenerate `FLOWS-CATALOG.md`.

### 3. Author a closed-loop journey

```bash
test-kit new-journey --domain auth --id auth.login-persistence --tier both
```

Every generated journey has `setup`, `act`, `assertLive`, `persistenceCheck`, `negativeOrRecovery`, and `cleanup`.

### 4. Let CI run the right lanes

- **PR CI**: framework unit tests + package build + `affected --plan` + affected `unit` specs.
- **Replay**: gated job — only builds `apps/web` and installs Chromium when the impact plan actually selects replay specs.
- **Journeys**: closed-loop runs with evidence archived per journey.

---

## Quickstart

> **Alpha packaging note:** `@dsh/agent-test-kit` is being prepared for its first open-source release. Until it is published to npm, run it from a checkout (or build and `npm pack` it locally).

### From this repository

```bash
# 1. Run framework unit tests and build the packable CLI + types
pnpm --dir tools/agent-test-kit test
pnpm --dir tools/agent-test-kit run build

# 2. Scaffold a project with flows, journey, impact map, catalog, CI snippets
node tools/agent-test-kit/bin/test-kit.mjs init --dir ../my-app

# 3. Verify governance
node tools/agent-test-kit/bin/test-kit.mjs lint --config ./tests/test-kit.config.ts
node tools/agent-test-kit/bin/test-kit.mjs gen-catalog --check --config ./tests/test-kit.config.ts
node tools/agent-test-kit/bin/test-kit.mjs affected --plan --config ./tests/test-kit.config.ts
```

### Planned installed usage (after npm publish)

```bash
pnpm add -D @dsh/agent-test-kit
pnpm exec test-kit init
pnpm exec test-kit affected --plan
```

### Verify the package itself

```bash
pnpm --dir tools/agent-test-kit run build
node tools/agent-test-kit/dist/core/cli.js --help
npm pack --dry-run --json   # run inside tools/agent-test-kit; confirms dist/bin/templates/skills ship
```

---

## Commands

| Command | What it does |
|---|---|
| `test-kit init` | Scaffold `tests/` config, impact map, starter flow, journey (+ index + ego runner), catalog, CI snippets, and generic governance skill |
| `test-kit new-journey` | Generate a compliant five-step journey skeleton |
| `test-kit gen-catalog` | Generate or `--check` `tests/FLOWS-CATALOG.md` with `data-testid` hints |
| `test-kit lint` | AST rules, catalog freshness, impact-domain drift, carrier/Playwright guards |
| `test-kit affected --plan` | Print the impact plan without running tests |
| `test-kit affected` | Execute impacted tiers; supports `--tier`, `--skip-carrier`, `--json`, `--base`, `--changed` |

### `affected --plan` output (example)

```text
Changed files (6): packages/client/ui-conversation/src/..., tests/flows/chat.flow.ts
Escalated: yes (tests/flows/_shared.ts)
Matched domains: auth, chat, knowledge, settings, sidebar, skills-plugins, workspace
Selected tiers: unit, replay, journeys
Selected journeys:
  - session-export.lifecycle (both)
  - workspace-chat.lifecycle (both)
```

---

## Opinionated defaults

Defaults are not afterthoughts — they encode what we consider the current best practice for agent-driven verification:

| Default | Why we chose it | Override seam |
|---|---|---|
| **ego-lite carrier** | Real CDP events + OPAQUE runtime-error capture; one carrier keeps journeys consistent | `EGO_BROWSER_EXE` for the executable path; custom runner/adapter for another carrier |
| **DSH reference adapter** | A complete real-world adapter (launch-token auth, Typert RPC readback, disk fallback, restart) to copy from | Replace `tests/adapters/dsh.adapter.ts` with your app adapter |
| **cgroup resource budget** (Linux) | Kernel-enforced memory/swap/CPU fences on the whole process tree, so one runaway job cannot freeze the host | `serial-heavy.sh` tiers `--light` / `--medium` / `--heavy`; `DSH_DISABLE_CGROUP=1` to run direct on hosts without cgroup v2 |
| **Keyless mock LLM** | Deterministic turns for AI apps; no API key, no flaky model output | Swap the mock endpoint / use project-owned fixtures |
| **Strict carrier policy** | `enforceCarrier: 'ego'` and `disablePlaywright: true` prevent a second test stack from creeping in | Explicit config change if your project needs a different carrier |

Why cgroup *and* tool-level limits? Vitest/Node knobs (`maxWorkers`, `--max-old-space-size`) are cooperative and only cover the JS heap; cgroup bounds the whole scope, including native tooling and child processes. See [Why a resource fence?](./docs/resource-fence.md).

---

## Alpha maturity

**Status: 0.1 alpha — usable and tested internally, not yet a mature general-purpose standard.**

### Ready now

- Generic CLI core: `init`, `new-journey`, `gen-catalog`, `lint`, `affected`.
- Impact routing including escalation globs, dynamic wiring paths, replay specs, and journey mappings.
- Multi-profile journey runner + keyless mock LLM + 7 green closed-loop reference journeys.
- Evidence capture (phase diagnostics, screenshot/log artifacts) and structured failure hints.
- Standalone package build: `dist/*.js`, `dist/*.d.ts`, dual-mode `bin`, `templates/` and `skills/` shipped; `npm pack --dry-run` verified.
- PR CI includes framework unit tests, package build, affected plan, affected unit specs, and a gated replay job.

### Still in progress

- First external-project validation (second real adopter beyond the DSH reference integration).
- Full hosted-runner build + Chromium + replay path observation (the gating path is verified; the heavy path awaits its first replay-selected PR).
- Additional docs/examples (external adapter guide, minimal example app).
- API stability: pre-1.0; breaking changes may happen between alpha releases.
- Optional carrier/resource wrapper abstractions for teams not using our default stack.

### Who it is for

- Teams using coding agents who want tests to prove behavior, not just exercise DOM.
- Teams that prefer **prescribed defaults** (ego-lite + cgroup + reference adapter) over assembling a stack from scratch.
- Platform engineers who can read a TypeScript config and write an adapter for their app.

### Who it is not for (yet)

- Teams expecting a full test-management UI / multi-tenant dashboard.
- Teams that need a drop-in zero-config Playwright replacement.
- Anyone who needs a stable 1.0 API guarantee today.

---

## Repository maps

- [`core/`](./core) — generic kernel (journeys, impact router, catalog, lint, init, CLI).
- [`templates/run-ego-journey.mjs`](./templates/run-ego-journey.mjs) — ego-lite runner template generated by `init`.
- [`skills/test-governance.generic.md`](./skills/test-governance.generic.md) — agent workflow instructions for governed tests.
- [`tests/`](./tests) — framework unit tests (34 cases across 8 files).
- [`docs/launch-copy.md`](./docs/launch-copy.md) — GitHub About/topics/release/launch copy in English & Chinese.
- In the host repo: [DSH reference adapter](../../tests/adapters/dsh.adapter.ts), [DSH config](../../tests/test-kit.config.ts), [impact map](../../tests/impact-domains.yaml), [7 journeys](../../tests/journeys), [flows](../../tests/flows).

## Contributing & feedback

This is an alpha: issues with a minimal reproduction are more useful than feature wishlists. If you try it in your project, please share (1) which adapter/carrier you used, (2) the first two things that broke during `init`, and (3) the journey you wish the kit made easier to write.

## License

MIT © 2026 DeepSeek