# Agent Test Kit

English | [中文](README.zh.md)

<p align="center">
  <img src="./assets/hero-en.png" alt="Agent Test Kit — know what to test, reuse what you write, prove it works" width="100%" />
</p>

**Turn business actions into reusable semantic test modules. Test only what your change affects. Make "passed" mean it really passed.**

AI coding assistants can write code faster than a person can check it. Testing a product should not mean writing a new one-off script every time, copying login and navigation into every test, waiting for every test after a one-line change, or clicking a button and calling it "passed" while the data was never saved. The missing foundation is semantic reuse: business actions written once as reusable test modules.

---

## Three testing pain points from the design document

| Pain point | What it looks like | What it causes |
|---|---|---|
| **One-off scripts keep piling up, with no semantic reuse** | Every task adds another `tests/*-verify.mjs` or shell script; login, navigation, and closing dialogs are rewritten in each one. Business actions are never captured as named, documented, reusable semantic modules with a shared catalog | Duplicate code grows, a page change breaks many scripts, and AI assistants keep generating more of the same |
| **Change-based testing is too coarse and misses dynamic wiring** | The app assembles plugins and pages through config files and runtime wiring, which a static import graph cannot see; a narrow test selector misses affected browser checks, or falls back to running everything | Changes slip through untested, or every small change becomes a slow full run |
| **No closed-loop contract, so tests can "pass" without proving persistence** | A script clicks the page but never checks page errors, failed requests, server errors, what the backend stored, or what remains after refresh/restart; cleanup is missing or not repeatable | A test can be green while the feature is broken after refresh, restart, or another user action |

---

## How we solve them

These three fixes build on each other: first turn business actions into reusable semantic modules; only then can a change be mapped to the business scenarios it affects; once the right tests are selected, a five-step closed loop proves they are not merely green on paper; finally, rules keep the whole practice from degrading back into one-off scripts.

### Pain point 1 → Semantic reuse: turn business actions into reusable test modules

Write login, opening a workspace, sending a message, and closing dialogs as named, parameterized, documented test modules in `tests/flows/*.flow.ts`. Each module owns one clear business action and locates page elements through stable test identifiers (`data-testid`), instead of scattering CSS selectors and click sequences across scenarios. The tool generates a module catalog (`FLOWS-CATALOG.md`): before writing a new scenario, check the catalog — reuse what exists and add only what is missing. A business scenario composes these semantic modules step by step, like calling functions. When a page changes, update the one module and every scenario using it gets the fix. The rules check blocks new one-off scripts, duplicated click chains, and stale catalogs.

### Pain point 2 → Pick tests from the actual change, without missing dynamic wiring

One impact map (`tests/impact-domains.yaml`) declares which code paths, config files, plugin wiring, and business scenarios each change can affect. The `test-kit affected` command reads the actual change, selects only the needed unit tests, browser replays, and full scenarios, and prints the decision before running anything. If a code area or scenario is not covered by the map, the rules check fails instead of silently skipping it.

### Pain point 3 → A five-step closed loop that prevents false passes

A scenario is not "click and exit". It must go through five steps: prepare, act, check live, check after restart, recover and clean up. During the action step the test can drive the page but cannot touch backend write handles. The check step compares what the page shows with what the backend stored, and rejects page errors, failed requests, and unexpected server errors. After a refresh or restart it checks both sides again. Any failure records the failed step, diagnostics, screenshots or logs, and a next hint.

---

## The five-step closed loop

<p align="center">
  <img src="./assets/closed-loop.png" alt="Five steps: prepare, act, check live, check after restart, recover and clean up" width="100%" />
</p>

| Step | What must be proven | What to check on failure |
|---|---|---|
| **01 Prepare** | Test data, login, and app conditions are ready | The adapter's environment, data seeding, and login steps |
| **02 Act** | The page is driven only through reusable semantic test modules | Move fragile page interactions back into `tests/flows/*.flow.ts` |
| **03 Check Live** | The page matches the backend, with no page errors, failed requests, or unexpected server errors | Where the page and backend data disagree |
| **04 Check After Restart** | Refresh or restart the app, wait for it to be ready, and check page and backend again | How data is saved or restored; never hide it with a fixed sleep |
| **05 Recover and Clean Up** | The recovery path works and test data is cleaned up | Cleanup must run even when the test fails |

---

## Where things live in the repository

<p align="center">
  <img src="./assets/architecture.png" alt="How a change is mapped to the tests and scenarios it needs" width="100%" />
</p>

| What you want to do | Where it lives |
|---|---|
| Declare which changes affect which tests and scenarios | `tests/impact-domains.yaml` |
| Share reusable semantic test modules (one module = one business action) | `tests/flows/*.flow.ts` |
| Check which reusable business actions already exist | `FLOWS-CATALOG.md` (generated automatically) |
| Define a full business acceptance scenario | `tests/journeys/*.journey.ts` |
| Connect your app's login, backend reads, and restart | `tests/adapters/dsh.adapter.ts` |
| Generate a new scenario from the standard template | `test-kit new-journey` |

---

## Real run results

<p align="center">
  <img src="./assets/terminal-demo.png" alt="Real run: seven scenarios pass with the local simulated AI service" width="86%" />
</p>

In our reference project, seven full business scenarios pass against an isolated test server. They include a real plugin switch that keeps its state after a restart, the workspace and conversation lifecycle, a settings switch that survives a restart, and conversation export using a local simulated AI service (4 replies served):

| Scenario | What it proves |
|---|---|
| Sign-in survives a restart | The login cookie still works after the test browser restarts |
| Workspace and conversation lifecycle | Workspace grouping, creating a conversation, layout, and saving |
| Right sidebar layout survives a restart | Docked and full-screen sidebar layouts are restored after restart |
| Conversation export | Default choice, brief export, and cancel all work |
| Settings switch survives a restart | The assistant switch keeps its state and leaves one active target |
| Skill center and plugin switch | The skill center loads and a real plugin switch persists across restart |
| Knowledge base navigation | The knowledge base page opens and its API responds correctly |

> These results are real. The project itself is still a **0.1 preview** — see [how mature it is right now](#how-mature-is-it-right-now) for what is ready and what is still being worked on.

---

## Quickstart

> **0.1 preview packaging note:** `@dsh/agent-test-kit` is being prepared for its first open-source release. Until it is on npm, run it from this repository or build and pack it locally.

### Run from this repository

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

### Planned usage after npm publish

```bash
pnpm add -D @dsh/agent-test-kit
pnpm exec test-kit init
pnpm exec test-kit affected --plan
```

### Check the package

```bash
pnpm --dir tools/agent-test-kit run build
node tools/agent-test-kit/dist/core/cli.js --help
npm pack --dry-run --json   # run inside tools/agent-test-kit; confirms dist/bin/templates/skills ship
```

---

## Commands

| Command | What it does |
|---|---|
| `test-kit init` | Create the test setup, impact map, a starter step library, a starter scenario, the step catalog, and automation snippets |
| `test-kit new-journey` | Create a new business scenario from the standard five-step template |
| `test-kit gen-catalog` | Generate or check the catalog of reusable steps and their page identifiers |
| `test-kit lint` | Check for rule violations, stale catalogs, uncovered code or scenarios, and banned browser drivers |
| `test-kit affected --plan` | Show which tests and scenarios this change will run, without running them |
| `test-kit affected` | Run the selected tests and scenarios |

---

## Defaults

| Default | Why we chose it | How to change it |
|---|---|---|
| **ego-lite browser** | Gets real browser events and errors; one default driver keeps results consistent | Set `EGO_BROWSER_EXE`, or provide your own runner and adapter |
| **DSH reference adapter** | A complete real-world example for login, backend reads, disk fallback, and restart | Replace `tests/adapters/dsh.adapter.ts` with your app's adapter |
| **Linux resource limits** | Limits memory, swap, and CPU for the whole job so one runaway test cannot freeze the machine | Use the light / medium / heavy presets, or turn the system limit off on unsupported hosts |
| **Local simulated AI service** | Chat turns are repeatable and do not need a real API key | Point the test setup at your own local fixture or service |
| **Strict browser rule** | Prevents a second, conflicting test stack from creeping in | Change the configuration explicitly if your project needs another driver |

---

## How mature is it right now?

**Status: 0.1 preview — tested and usable in our reference project, but not yet a mature, general-purpose standard.**

### Ready now

- The core command-line tool: project setup, new scenario, step catalog, rules check, and change-based test selection.
- Change-based selection covers config files, plugin wiring, global rules, browser replays, and full scenarios, and reports uncovered areas.
- A scenario runner with multiple environment profiles, a local simulated AI service, and 7 passing reference business scenarios.
- Failure evidence: failed step, diagnostics, screenshots or logs, and a next hint.
- A standalone package build with JavaScript output, type declarations, command-line entry, templates, and AI-assistant instructions.
- Automatic checks for framework unit tests, package build, changed-related unit tests, and a conditional browser replay job.

### Still in progress

- No second real project outside ours has adopted it yet.
- The full browser replay job on hosted CI is still stabilizing; its first full run exposed existing failures in old browser tests.
- More guides and examples are needed, especially for writing an adapter for another application.
- API stability: before 1.0, preview releases may include breaking changes.
- Teams not using our defaults need more optional browser drivers and resource-limit wrappers.

### Who it is for

- Teams using AI coding assistants who want tests that prove the feature really works.
- Teams that prefer a chosen set of defaults (the ego-lite browser, Linux resource limits, a reference adapter) over assembling a stack from scratch.
- Platform engineers who can read a TypeScript config and write an adapter for their application.

---

## Repository map

- [`core/`](./core) — the reusable core: semantic test modules, business scenarios, change-based test selection, catalog, rules check, project setup, and command line.
- [`templates/run-ego-journey.mjs`](./templates/run-ego-journey.mjs) — the browser scenario runner template generated by project setup.
- [`skills/test-governance.generic.md`](./skills/test-governance.generic.md) — the workflow instructions for AI assistants.
- [`tests/`](./tests) — framework unit tests (34 cases across 8 files).
- [`docs/launch-copy.md`](./docs/launch-copy.md) — ready-to-use GitHub promotional copy and messaging rules in English and Chinese.

## Contributing and feedback

This is a 0.1 preview: a bug report with a minimal reproduction is more useful than a feature wishlist. If you try it on your project, please share (1) which adapter and browser driver you used, (2) the first two things that blocked you, and (3) the scenario you wish were easier to write.

## License

MIT © 2026 DeepSeek