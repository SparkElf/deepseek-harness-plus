# Agent Test Kit

English | [中文](README.zh.md)

<p align="center">
  <img src="./assets/hero-en.png" alt="Agent Test Kit — write a business action once, reuse it in every test" width="100%" />
</p>

## Goal

**A semantic, reusable, incremental test management framework for the AI age.**

- **Semantic**: tests are expressed and preserved in business language; each test step maps to a clear business action instead of hard-coding clicks and page details inside every scenario.
- **Reusable**: test steps, business scenarios, and application adapters follow one convention and produce a catalog, so they can be reused across scenarios, environments, and projects.
- **Incremental**: every change selects and runs only the tests it can affect, including indirect effects through config files and plugin wiring, avoiding both missed coverage and needless full runs.

## Why it is needed

The design document records three recurring testing problems:

- **Tests are not captured as semantic assets, so reuse does not happen.** Every task adds another temporary verification script, and login, navigation, and closing dialogs are rewritten in each one. Business actions are never captured as named, parameterized, documented test modules that can be found and called.
- **Incremental selection is too coarse and misses dynamic wiring.** The app assembles pages through config files, plugin wiring, and runtime mounting. A static import graph cannot see those relationships, so test selection either misses affected checks or falls back to running everything.
- **Tests lack a closed loop, so they cannot prove a real pass.** Many scripts click controls without checking page errors, failed requests, server errors, what the backend stored, or what remains after a refresh or restart. The page looks green while the feature is broken.

## How it is implemented

To reach that goal, the framework lands in this order: semantic, reusable, incremental, closed-loop, then anti-degradation. Turn business actions into reusable semantic test modules first, because only then can a change be mapped to the tests it affects; once the right tests are selected, a five-step closed loop proves the result is trustworthy; finally, rules and automatic checks keep the practice from sliding back into one-off scripts.

### Step 1: Semantic reuse — turn business actions into reusable test modules

Write login, open workspace, send message, and close dialog as named, parameterized, documented semantic test modules under `tests/flows/*.flow.ts`.

Each module owns one clear business action and locates page elements through stable test identifiers (`data-testid`), instead of scattering selectors and click order across every test.

The tool generates a module catalog, `FLOWS-CATALOG.md`: before writing a new test, check the catalog — reuse what exists and add only what is missing. A business acceptance scenario just composes modules in business order. When a page changes, update the one module and every scenario using it is fixed at once. The rules check blocks new one-off scripts, duplicated click chains, and stale catalogs.

### Step 2: Pick tests from the actual change, without missing dynamic wiring

Use one impact map, `tests/impact-domains.yaml`, to declare which code paths, config files, plugin wiring, and business scenarios affect each other, and which unit tests, browser replays, and business scenarios each kind of change needs.

When you run `test-kit affected --plan`, the tool reads the actual change, prints what will run and why, and then runs only what is needed. If a code area or business scenario is not covered by the map, the rules check fails instead of silently skipping it.

### Step 3: A five-step closed loop that prevents false passes

Every business acceptance scenario must go through five steps:

1. **Prepare**: test data, login state, and app conditions are ready.
2. **Act**: drive the page only through shared semantic test modules; the action step cannot touch backend write handles.
3. **Check live**: the page matches real backend data, and page errors, failed requests, and unexpected server errors fail the test.
4. **Check after restart**: refresh the page or restart the app, wait until ready, and check page and backend again.
5. **Recover and clean up**: the recovery path works and test data is cleaned up even when the test fails.

Any failed step records the failed step, diagnostics, screenshots or logs, and the next place to look.

### Step 4: Rules and automatic checks prevent degradation

- Generate and check the semantic module catalog so it cannot drift from the code;
- Check the impact map for uncovered code modules or business scenarios;
- Generate new scenarios from one standard template instead of hand-written boilerplate;
- Run rules checks, change-affected tests, and package build checks before commit and on every pull request;
- Give AI assistants a clear workflow: check the impact first, check the module catalog before writing, add missing semantic modules first, and never write another one-off script.

## How the steps fit together

Semantic reuse is the foundation: without reusable business modules, test code cannot be organized by business capability, so change-based test selection has nothing reliable to select.

With semantic modules and an impact map, a change runs only what it affects — without missing indirect effects from config and plugin wiring, and without running everything every time.

After selecting tests, the five-step closed loop makes sure a pass is real: page, backend, and state after refresh or restart must all agree. Rules, templates, and automatic checks then lock the practice in so it does not slide back into temporary scripts.

**What it ultimately solves: turn tests from one-off consumables into accumulating engineering assets, so every change costs only the necessary verification effort and still produces a trustworthy result.**

## The five-step closed loop in practice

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

## Real run results

<p align="center">
  <img src="./assets/terminal-demo.png" alt="Real run: seven scenarios pass with the local simulated AI service" width="86%" />
</p>

In our reference project, seven full business acceptance scenarios pass against an isolated test server. They include a real plugin switch that keeps its state after a restart, the workspace and conversation lifecycle, a settings switch that survives a restart, and conversation export using a local simulated AI service (4 replies served):

| Scenario | What it proves |
|---|---|
| Sign-in survives a restart | The login cookie still works after the test browser restarts |
| Workspace and conversation lifecycle | Workspace grouping, creating a conversation, layout, and saving |
| Right sidebar layout survives a restart | Docked and full-screen sidebar layouts are restored after restart |
| Conversation export | Default choice, brief export, and cancel all work |
| Settings switch survives a restart | The assistant switch keeps its state and leaves one active target |
| Skill center and plugin switch | The skill center loads and a real plugin switch persists across restart |
| Knowledge base navigation | The knowledge base page opens and its API responds correctly |

> These results are real. The project is currently a **0.1 preview**; what is ready and what is still being worked on is below.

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

## Defaults

The defaults match our best practices, and every one can be replaced:

| Default | Why we chose it | How to change it |
|---|---|---|
| **ego-lite browser** | Gets real browser events and errors; one default driver keeps results consistent | Set `EGO_BROWSER_EXE`, or provide your own runner and adapter |
| **DSH reference adapter** | A complete real-world example for login, backend reads, disk fallback, and restart | Replace `tests/adapters/dsh.adapter.ts` with your app's adapter |
| **Linux resource limits** | Limits memory, swap, and CPU for the whole job so one runaway test cannot freeze the machine | Use the light / medium / heavy presets, or turn the system limit off on unsupported hosts |
| **Local simulated AI service** | Chat turns are repeatable and do not need a real API key | Point the test setup at your own local fixture or service |
| **Strict browser rule** | Prevents a second, conflicting test stack from creeping in | Change the configuration explicitly if your project needs another driver |

## How mature is it right now?

**Status: 0.1 preview — tested and usable in our reference project, but not yet a mature, general-purpose standard.**

### Ready now

- Core command-line tool: project setup, new scenario, module catalog, rules check, change-based test selection.
- Change selection covers config files, plugin wiring, global rules, browser replays, and full business scenarios, and reports uncovered areas.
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

## Repository map

- [`core/`](./core) — the reusable core: business scenarios, change-based test selection, module catalog, rules check, project setup, and command line.
- [`templates/run-ego-journey.mjs`](./templates/run-ego-journey.mjs) — the browser scenario runner template generated by project setup.
- [`skills/test-governance.generic.md`](./skills/test-governance.generic.md) — the workflow instructions for AI assistants.
- [`tests/`](./tests) — framework unit tests (34 cases across 8 files).
- [`docs/launch-copy.md`](./docs/launch-copy.md) — ready-to-use GitHub promotional copy and messaging rules in English and Chinese.

## Contributing and feedback

This is a 0.1 preview: a bug report with a minimal reproduction is more useful than a feature wishlist. If you try it on your project, please share (1) which adapter and browser driver you used, (2) the first two things that blocked you, and (3) the scenario you wish were easier to write.

## License

MIT © 2026 DeepSeek