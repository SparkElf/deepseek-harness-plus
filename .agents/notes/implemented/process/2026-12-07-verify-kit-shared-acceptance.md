# Agent Note: Shared verify-kit owns UI acceptance

Status: implemented

English | [中文](2026-12-07-verify-kit-shared-acceptance.zh.md)

## Problem

Every worker wrote acceptance scripts from scratch: login and launch-token exchange, target boot, screenshots, and upload were re-implemented per task. About fifty ad-hoc scripts under `tests/` carried Playwright imports, a plaintext portal password, and hardcoded carrier ports (3000/8080/19999); the portal→`/ai/dsh` iframe walk and the knowledge/skills navigation were duplicated dozens of times. Nothing enforced reuse, so each round rediscovered the same carrier traps and folklore (launch-token lifetime, `localhost` resolving to `::1` under TUN, onboarding overlays blocking shots).

## Decision

`scripts/deploy/verify-kit/` is the single logic source, declared as the private repo-level tool package `@sparkelf/dsh-verify-kit` outside the pnpm workspace: not published, not a runtime capability. `fixtures.mjs` provides Playwright-style `test.extend` semantics over ego-browser with worker/test scopes and an auto worker-scoped `auth` fixture, so a run logs in once and reuses the session. `ego-login.mjs` owns the credential paths, each verified by an authenticated root probe (HTTP 200; the login wall answers 401) and tried once in order: storageState reuse, launch-token exchange with `waitUntil: 'commit'`, cookie-jar injection, open target. Measured on the :3091 harness, the launch token survives the readiness probe and authenticates the browser, while cookie-jar injection does not authenticate IP-host navigation; the token path is the reliable one. Portal login reads the two-line `docs/.local` credentials file and never logs credentials. ego's privacy guard blocks CDP cookie reads, so storageState export is best-effort and session reuse rides the persistent ego browser profile. `ego-page.mjs` owns overlay acknowledgement, backdrop/inert cleanup, the background programmatic click fallback, and navigation retry capped at one. `flows.mjs` owns every repeated walk with parameterized carrier URLs and ports, including the batch-acceptance walks: clear-overlays, wait-app-ready, expand-sidebar-group, read-session-rows, run-schedule-now, read-skill-icon-state, open-skills-bundled, and set-theme-preference. `shot.mjs` captures desktop 1440×900, mobile 390×844, and full-page (viewport via CDP device metrics because ego exposes no `setViewportSize`), uploads through `dsh-upload-screenshot`, and reads back with sha256 comparison (HTTPS raw, git-object fallback). `boot-target.mjs` wraps `dsh-verify-3091` and inherits its teardown trap; `run-ego.mjs` orchestrates from WSL, and ego imports the kit directly through `file://wsl.localhost/...` UNC URLs (verified), so no Windows-side logic copy exists. `--prepare-only`/`--collect` support the approved cua `launch_app` transport when WSL interop is down; the browser carrier stays ego-browser.

The `verify-verify-kit-usage` gate reuses the baseline-inventory mechanism: it rejects new Playwright carrier imports, browser launches, password-literal fills, and `goto` token exchanges under `tests/` and `scripts/`, exempting the kit and the CI-only Playwright suites. The recorded baseline doubles as the retirement inventory ([MIGRATION.md](../../../../scripts/deploy/verify-kit/MIGRATION.md)); migrating a script removes its entries. `box-verify`, `box-retry`, `dev3000-verify`, and `dataops-preview/workbench-login` are migrated kit tasks. The remaining inventory is retired: 39 assertion-free probes and 8 batch-acceptance scripts are deleted with per-script reasons recorded in MIGRATION.md (owner-spec coverage, or dataops-owned acceptance bound to demo seed data), and `check-skill-center-panel` is a kit task behind `verify:skill-center-panel`. The baseline is empty and the plaintext portal credential is gone from HEAD. The ops home's `/root/.dsh/verify-lib/` holds one-line re-export shims that delegate to the kit (`DSH_VERIFY_KIT_DIR` overrides the resolution before the PR lands on master).

## Alternatives considered

**Place the kit in `packages/plus/`.** That group owns published runtime capability plugins composed into profiles; the kit is a deployment/acceptance procedure, and `scripts/deploy/` already holds the managed `dsh-verify-3091` and `dsh-upload-screenshot` it wraps. A workspace package would also pull a test tool into the publish machinery.

**Use Playwright's own `test.extend`.** The user retired Playwright for local browser work; ego-browser is the carrier. The fixture runner mimics the semantics (scopes, `use()` teardown, auto fixtures) without the dependency.

**Stage a Windows-side copy of the kit logic.** UNC imports from the repository are verified to work in ego's Node runtime; a staged copy would be a second logic source free to drift.

**Keep the logic in ops with a managed repo copy.** The single-source directive forbids two copies; the repo owns the logic and ops shims delegate, matching the gate's exemption boundary.

## Consequences

Acceptance under `tests/` and `scripts/` runs through `run-ego.mjs`/`boot-target`; new ad-hoc login/boot/screenshot code turns the gate red in the shared hygiene aggregate. The legacy inventory is fully retired: the baseline is empty, and any re-added finding is new code the gate rejects. Carrier URLs and ports are parameters everywhere. Viewport control goes through CDP, and cookie reads stay blocked by ego, so storageState files may carry `profilePersisted: true` instead of exported cookies. The ops shims fail loud with the `DSH_VERIFY_KIT_DIR` instruction until the kit lands on master.

## Rollback

Remove the gate registration and baseline, restore the migrated scripts from git history, delete `scripts/deploy/verify-kit/` and the ops shims, and drop the AGENTS.md rule. Acceptance returns to per-worker scripts, which is the criticized state; the carrier traps documented here would be rediscovered per task.
