# verify-kit — shared UI acceptance harness

English | [中文](README.zh.md)

`@sparkelf/dsh-verify-kit` is the single logic source for UI acceptance: Playwright-style fixtures over
ego-browser, one login per run, one boot wrapper, one screenshot/upload path, one assertion library, and
one home for every repeated UI flow. It is a repo-level tool package (`private: true`, outside the pnpm
workspace): not published, not a runtime capability. The ops home holds thin re-export shims at
`/root/.dsh/verify-lib/` that delegate here; never fork the logic into a second copy.

## Worker reuse directive

Acceptance scripts MUST use this kit. Hand-written login, launch-token exchange, browser boot, or
screenshot upload under `tests/` and `scripts/` is rejected by the `verify-verify-kit-usage` gate
(baseline: `scripts/verify-kit-usage.baseline.json`, inventory: [MIGRATION.md](MIGRATION.md)).
Carrier URLs and ports are parameters, never literals.
Captured evidence archives locally by default; GitHub upload is opt-in (`--public-ok`) and private-repository only.

## Modules

| Module | Runtime | Responsibility |
|---|---|---|
| `fixtures.mjs` | ego | `test.extend` runner: worker/test scopes, auto `auth` (login once + storageState reuse), serial execution, reverse teardown |
| `ego-space.mjs` | ego | task-space resolution: reuse an existing space by name (ownership-aware resume/claim/takeOver), create otherwise, bounded retry over ego's transient registry failures |
| `ego-login.mjs` | ego | DSH login (storageState → cookie-jar injection → one-time launch-token `commit` goto → open) and portal credentials-file login; credentials never logged |
| `ego-page.mjs` | ego | stable goto (commit/domcontentloaded, retry ≤ 1), onboarding/preview acknowledgement, backdrop/inert cleanup, background programmatic click fallback |
| `flows.mjs` | ego | every repeated walk: open-dsh, open-ai-workspace, nav-knowledge/skills/plugins/agents, open-super-assistant, open-share-panel, open-cockpit-share, read-model-selector, open-memory-settings (account menu → Settings → General, the proactive switch's home), read-schedule-row (scoped to the task-list `ul`, never sidebar session titles), dismiss-toast, clear-overlays, wait-app-ready, open-session-chat, reveal-session-chrome, open-right-sidebar, reset-carrier-storage, expand-sidebar-group, read-session-rows, run-schedule-now, read-skill-icon-state, open-skills-bundled, set-theme-preference |
| `shot.mjs` | ego + WSL | desktop 1440×900 + mobile 390×844 + full-page capture; WSL absolute dirs map to UNC on the Windows runtime so captures land WSL-visible; local-first archive to `/root/.dsh/evidence/`; opt-in (`--public-ok`, private-repo only) asset-branch upload via `dsh-upload-screenshot`; sha256 readback (HTTPS raw, git-object fallback) |
| `assert.mjs` | ego + WSL | selector uniqueness, list loaded, no red banner, text present; runtime.log ready/clean, zero-skip, HTTP 200 |
| `boot-target.mjs` | WSL | `dsh-verify-3091` wrapper (repo/profile/overlay/mock-port/keep-home), VERIFY_* export, harness-owned teardown trap |
| `run-ego.mjs` | WSL | orchestrator: target.json + generated ego entry, PowerShell transport, `--prepare-only`/`--wait-external`/`--collect` for the approved cua `launch_app` fallback (generated `run-ego.cmd` keeps the quoting intact), `--upload --public-ok` |
| `install-ops-lib.mjs` | WSL | installs the ops `/root/.dsh/verify-lib/` re-export shims from this kit (backs up before overwrite); the repo owns the shim source too |
| `paths.mjs` | both | WSL ↔ Windows ↔ UNC conversion; ego nodejs imports kit modules directly via `file://wsl.localhost/...` (verified) |

## Quick start

Isolated :3091 target (boot + login + task + teardown in one command):

```js
import { runEgoTask } from './scripts/deploy/verify-kit/boot-target.mjs'
const { code } = await runEgoTask({
  repo: '/root/projects/<worktree-with-built-artifacts>',
  profile: 'web',            // or 'plus' with a preset isolated home
  mockPort: 3999,            // keyless LLM mock endpoint
  task: 'tests/<task>.mjs',
  extra: ['--upload', '--public-ok', '--shot-branch', '<feature>-assets'],
})
```

Already-running carrier (3080 direct, portal 3000/8080/19999):

```bash
node scripts/deploy/verify-kit/run-ego.mjs --task tests/dev3000-verify.mjs \
  --portal-url http://127.0.0.1:3000 --upload --public-ok --shot-branch dev3000-verify-assets
```

Task files use the kit globals injected by the generated entry:

```js
const { test } = globalThis.__VERIFY_KIT__
test('home renders', async ({ page, flows, shot, assert }) => {
  await flows.navKnowledge(page)
  await assert.assertNoRedBanner(page)
  await shot.set({ name: 'home' })
})
```

WSL interop down (`UtilAcceptVsock` errors): `--prepare-only` prints the exact cua `launch_app`
arguments; launch ego-browser on the Windows side, then `--collect --run-dir <dir> [--upload --public-ok]`.
The browser carrier stays ego-browser; cua only starts the process.

## Login semantics

Measured on the :3091 harness: the launch token survives the readiness probe and authenticates the
browser (`launch-token` mode, `waitUntil: 'commit'`); cookie-jar injection is kept as a fallback but
does not authenticate IP-host navigation. Every mode is verified by an authenticated root probe
(HTTP 200); the login wall answers 401. Strategies run once each in order: storageState reuse →
launch-token → cookie-jar → open. Direct 3080 access uses an unconsumed token with the same commit
strategy. Portal login reads the two-line credentials file (`docs/.local`), fills through the page,
and never prints credentials. `storageState` is saved per run dir; ego's privacy guard blocks CDP
cookie reads, so session reuse rides the persistent browser profile (`profilePersisted: true`).

## Carrier stability

The `page` fixture resolves its ego task space through `ego-space.mjs`: an existing space with the run's name is reused by numeric id following its ownership, a missing one is created, and each of three bounded attempts re-lists the spaces so a create racing another process converges to reuse; a persistent failure still throws. A fresh blank session hides its header chrome: `flows.openSessionChat` waits for the session row and either right-column state (the collapsed expand button or the already-open panel, which persists in the browser profile across runs), `flows.openRightSidebar` opens a collapsed column and waits for the open panel, and `flows.revealSessionChrome` sends one composer message only when the panel toggle is absent, then waits for the toggle. `shotSet` accepts a WSL absolute evidence dir: on the Windows ego runtime it maps to UNC so the bytes land on the WSL filesystem at the original path, and the receipt keeps the caller's dir form. The ego browser profile persists DSH layout and preference keys across runs, so `flows.resetCarrierStorage` clears the carrier origin's localStorage through CDP once per run (an in-app removeItem is defeated by the store's pagehide flush); acceptance walks then start from factory defaults.

## Self-test

```bash
node scripts/deploy/verify-kit/self-test.mjs   # boot :3091 + login + flows + shot local archive + opt-in upload readback
```
