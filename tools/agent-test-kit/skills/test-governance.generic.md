---
name: test-governance
description: Closed-loop, impact-routed UI and persistence testing workflow for agents.
---

# Test Governance Workflow

Follow this mandatory workflow whenever you add, modify, or debug behavioral tests.

## 1. Check Impact Before Writing (`test-kit affected --plan`)

Before editing or writing tests, run:

```bash
test-kit affected --plan
```

Inspect:
- `Changed files` and `Escalated` status
- `Matched domains` and subtags (e.g. `chat.abort`)
- `Selected tiers` and `Selected journeys` (including `nonMutationReason` annotations)
- `Unmapped modules` and `Unmapped journeys` (fix any drift in `tests/impact-domains.yaml` immediately)

## 2. Read `tests/FLOWS-CATALOG.md` First

Never write raw DOM click chains inside a journey file. Always read `tests/FLOWS-CATALOG.md` first:
- Reuse existing functions exported from `tests/flows/*.flow.ts`.
- If a needed UI interaction does not exist yet:
  1. Add a stable `data-testid` attribute in the UI component.
  2. Export a well-documented flow helper in `tests/flows/<domain>.flow.ts` using `ui.byTestId(...)` (with JSDoc).
  3. Regenerate the catalog via `test-kit gen-catalog`.

## 3. Scaffold With `test-kit new-journey` (5-Step Closed Loop)

Never hand-write journey boilerplate from an empty file. Generate a compliant skeleton:

```bash
test-kit new-journey --domain <domain> --id <domain.feature> --tier both
```

Journey lanes (`tier`): `ci-ego` runs in the CI ego lane, `real-carrier` runs against the local isolated real-machine target, and `both` runs in both lanes. Every lane drives the same sole carrier, ego-lite. ego lite has no headless mode and no Linux build: the CI ego lane needs a Windows self-hosted ego runner; until one is registered, closed-loop journeys run in the local gate lane and CI runs the unit/replay tiers plus `affected --plan`.

Every journey MUST implement the closed-loop contract:
1. `setup(ctx)` — Seed fixtures / authenticate via `ctx.adapter`.
2. `act(ui, state)` — Drive the UI **exclusively** through `UiFlowSession` and `tests/flows/*.flow.ts` (zero backend write handles, zero direct DB/API mutation shortcuts).
3. `assertLive(ctx, state)` — Assert visible UI state **and** backend state via read-only `ctx.readBackendState(query)`, with zero `pageerror`, `console.error`, failed requests, or unexpected HTTP `5xx`.
4. `persistenceCheck` — Reload (`mode: 'reload'`) or restart (`mode: 'restart-carrier'`), wait for semantic readiness, and re-verify both UI and `ctx.readBackendState(query)` in `assertAfterRecovery`.
   - Only read-only / purely visual checks may set `mutatesState: false`, and MUST explain why in `nonMutationReason` (at least 8 characters).
5. `negativeOrRecovery(ctx, state)` (when applicable) + `cleanup(ctx, state)` — Always runs in `finally` even on failure.

Do NOT import Playwright (`playwright`, `@playwright/test`, `playwright-core`) in journeys, flows, configs, or adapters — the ban is zero-exception. Keep `disablePlaywright: true` and `enforceCarrier: 'ego'` enabled. Journeys execute through `UiFlowSession` built by `createEgoSession(egoPage, ...)`. The native escape hatch is `session.egoPage` (ego Page / `cdp`); when a flow uses it, branch on `session.carrier` or document the carrier restriction. Arm runtime-error capture with `armEgoRuntimeCapture(page)` and pass it as `runtimeErrorSource` so `pageerror` / `console.error` / `5xx` / failed-request assertions read real CDP events instead of an empty queue.

## 4. Cold-Start SOP for Empty Projects

When bootstrapping a new or unconfigured repository:
1. Run `test-kit init` to generate `tests/test-kit.config.ts` (preconfigured with `enforceCarrier: 'ego'` and `disablePlaywright: true`), `tests/impact-domains.yaml`, starter `tests/flows/auth.flow.ts`, starter journey, `tests/FLOWS-CATALOG.md`, and CI/hook snippets.
2. Scan your `sourceRoots` / `governedRoots` and map every high-risk package/module into `tests/impact-domains.yaml` (use `staticLeafPatterns` for pure utility leaves).
3. Establish 1–2 core end-to-end flows in `tests/flows/*.flow.ts` and wire `adapter.readBackendState`, `adapter.resolveEnv`, `adapter.authenticate`, and `adapter.restartApp` alongside an `ego-lite` / custom driver calling `createEgoSession(...)` + `runJourney(...)`.
4. Run `test-kit gen-catalog` and `test-kit lint` until zero violations remain. Use `test-kit affected --skip-carrier` when you want to run non-carrier checks without invoking the `journeys` runner.

## 5. Consume Structured Failure Diagnostics

Failures throw `JourneyExecutionError` formatted with four sections:

```text
FAILED PHASE: <phase>
DIAGNOSTICS: <summary + runtime errors>
ARTIFACTS: <screenshot/trace paths>
NEXT HINT: <actionable root-cause guidance>
```

- Always inspect `FAILED PHASE`, `DIAGNOSTICS`, and attached `ARTIFACTS` screenshots before changing code.
- If `FAILED PHASE` is `persistenceCheck`, fix the underlying write durability or startup hydration bug. **NEVER** mask persistence or race failures by inserting `waitForTimeout(...)`.
- Before finishing any task, verify:
  - `test-kit gen-catalog --check`
  - `test-kit lint`
  - `test-kit affected`
