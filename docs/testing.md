# Testing policy

English | [中文](testing.zh.md)

How this repo tests, tier by tier, and the rules keeping a green suite meaningful. Commands live in root [AGENTS.md](../AGENTS.md); [test-governance](../.agents/skills/test-governance/SKILL.md) owns UI journey workflow.

## Tiers

- **Unit** (`pnpm run test`): Vitest over package/example specs under `tests/**` and script specs under `scripts/**/*.spec.ts`, colocated with owning code. Every registry needs an HMR-safety test (dispose the contributing fiber, assert cleanup). Prefer edge cases, error paths, event ordering, concurrency races, and permanent contract regressions (`packages/core/agent-loop/tests/contract-regressions.spec.ts`).
- **Coverage gate** (`pnpm run test:coverage`): gating run requiring 100% per-file coverage on `packages/*/*/src`. Uncovered lines usually signal dead code to delete, not missing tests; line coverage is necessary, never sufficient. `packages/shell/pwsh-local/src` needs real `pwsh`: without it executor suites self-skip and `vitest.config.ts` exempts the file locally while CI enforces full coverage.
- **Real-API e2e** (`pnpm run test:e2e`): keyed tests against live provider APIs (`DEEPSEEK_API_KEY`, `EXA_API_KEY`, `PERPLEXITY_API_KEY`, …); suites self-skip without their key ([archived note](../.agents/notes/archived/testing/2026-06-19-real-api-e2e-ci.md)).
- **Owner-local expected output** (`pnpm run test:expected`): keyless CLI/process expectations without recorded-session round trips (`*.expected.e2e.ts` beside `tests/expected/`); CI runs built exports. Package/script expectations use `test`; browser expectations use `test:web`.
- **Performance benchmarks** (`pnpm run test:bench`; Linux PR gate `node 24 / benchmarks`): `benchmarks/` builds libraries/workers and runs timed code under plain Node (never TSX) to enforce latency, heap, and scaling budgets; package-local `.perf.ts` stays diagnostic ([rules](../.agents/notes/implemented/testing/2026-09-04-session-open-performance-gate.md)).
- **Snapshot** (`pnpm run test:snapshot`): each scenario's highest recorded parent generation supplies user input, model replay, and expected persisted state. Parent files are `session[.vN].jsonl` and children `session.<ordinal>[.vN].jsonl` (v0 omits `.v0`, positive versions use lowercase `.vN`, matching headers). Process scenarios launch via `dsh` (`headless`, `sdk`, `acp`, `web`). `snapshot.yml` sets profile, header class, replay policy, and workspace facts; typed tokens preserve parent/child identity, and header pins own sidecars. Mutating scenarios independently compare `workspace.expected/`, which record/refresh never rewrite. Run `test:snapshot:record` on transcript changes and `test:snapshot:refresh` when replay stays valid; review all diffs.
- **Web browser snapshot & replay** (`pnpm run test:web`, `apps/web/tests/*.e2e.ts`): grandfathered read-only CI baseline comparing session-driven (`snapshots/web/`) and UI-only (`apps/web/tests/expected/`) output under `DSH_SNAPSHOT=replay`, building first for plugin CSS; `apps/web/tests/*.e2e.ts` runs keyless `dsh-llm-replay` snapshots (`replay` tier) via `apps/web/tests/scaffold.ts` ([lane note](../.agents/notes/implemented/testing/2026-07-24-web-gui-browser-e2e-lane.md), [archived CI note](../.agents/notes/archived/testing/2026-07-30-web-browser-snapshot-ci-gate.md)).
- **Closed-loop UI journeys & affected routing** (`pnpm run test:affected [--plan]`): routes `tests/impact-domains.yaml` changes across `unit`, `replay` (`apps/web/tests/*.e2e.ts` keyless `dsh-llm-replay` snapshots only), and `journeys` (`defineJourney()` closed loops: `setup` -> `act(ui)` -> `assertLive` -> `persistenceCheck` -> `negativeOrRecovery` + `cleanup`; lane tiers `ci-ego`/`real-carrier`/`both`; pass `--skip-carrier` only to skip carrier execution). Sink reusable interactions into `tests/flows/*.flow.ts` with `data-testid` anchors (`pnpm run test:gen-catalog` updates `tests/FLOWS-CATALOG.md`), scaffold journeys via `pnpm run test:new-journey -- --domain <d> --id <name>`, and validate rules with `pnpm run test:lint` and `pnpm run verify-verify-kit-usage`. Playwright and standard Chrome are disabled/retired: all UI/E2E and closed-loop tests enforce `ego-lite` (`ego-browser` via `tests/adapters/dsh.adapter.ts`, [verify-kit](../scripts/deploy/verify-kit/README.md), `tools/agent-test-kit`, and [serial-heavy.sh](../scripts/deploy/serial-heavy.sh)), archiving evidence under `/root/.dsh/evidence/` (`/root/.dsh/evidence/journeys/`). ego lite v2.2.1 has no headless mode and no Linux build: the CI ego lane needs a Windows self-hosted ego runner; until one is registered, closed loops run in the local gate lane and ubuntu CI runs `unit`/`replay` plus `--plan`. Only pre-existing remote CI legacy gates (`tests/plus-web/`, `tests/bot-scope-web/`, `tests/bot-self-profile-web/`, `test:web`) are grandfathered read-only CI baselines; `verify-verify-kit-usage` and `test:lint` reject any Playwright import or `headless` tier across all new or migrated UI tests.

Session fixtures keep headers and payloads, omitting sequence/time envelopes synthesized during replay. Current fixtures use the [writer format](session-format-status.md); historical fixtures preserve migration coverage via explicit `sessionFormat` ([adding successors](cookbook/adding-a-session-format-version.md#snapshot-successors)).

## How specs execute

Forked workers run specs concurrently, coverage splits into [concurrent partitions](../scripts/coverage-partitions.ts), and self-hosted runners share one host/volume; cap local concurrency at `LOCAL_TEST_PARALLELISM_CAP=8` and serialize heavy carriers through [serial-heavy.sh](../scripts/deploy/serial-heavy.sh). Only processes are isolated—own every port, path, namespace, and child process through teardown; alone-only passes are defects. [dsh-ci-test-reliability](../.agents/skills/dsh-ci-test-reliability/SKILL.md) owns resource, restoration, synchronization, [run-date](../.agents/skills/dsh-ci-test-reliability/SKILL.md#keep-expectations-independent-of-the-run-date), timeout, platform, and teardown rules ([flake diagnosis](../.agents/skills/dsh-ci-test-reliability/references/ci-flake-diagnosis.md)); [unexpected fork exits](../scripts/coverage-fork-diagnostics.ts) report PID, file, code, and signal.

## The with-key policy: inference is cheap here

We are DeepSeek — do not ration real-API tests. No-key runs prove plumbing; only with-key runs prove the agent works against real models (file writes, multi-turn, tool use, mid-stream cancellation). Highest-value are **smoke tests** booting shipped `dsh` profiles and checking external state ([postmortem 0001](postmortem/0001-acp-default-export-drops-inject.md)). Self-skip unblocks keyless CI; profile tests live under `apps/cli/tests/profiles/`, package compositions under package `tests/`.

## Prefer the real implementation over a mock

Mock only expensive or non-deterministic boundaries (LLM adapter, network, clock); keep downstream registries, agent loop, session store, and JSONL persistence real (e.g., `makeBridgeHarness()` with `MockAdapter` in `packages/acp/acp/tests/harness.ts`).

Recovery tests separate pre/post-chunk failures by step and prove failed chunks emit no message or tool side effect, covering exhaustion, cancellation, policy composition, persistence, status, wire counts, idle timeouts, and Loader composition.

## Verify the world, not the self-report

Assertions re-run commands or re-read external state (never trusting agent self-report) and verify untouched files stay byte-identical. Tests own resource creation and `afterEach` disposal (even on failure/timeout); shared fixtures stay in `tests/harness.ts`, never `*.e2e.ts` (importing a spec duplicates `describe` and real API calls).

## Test the real entry path

- Product-visible plugins require non-unit real-composition tests booting test `cordis.yml` through Loader/process, mocking only external services, and asserting model-visible state or user output.
- Guards must fail on regression: for non-`inject` plugins, assert `expect('default' in mod).toBe(false)` plus `unwrapExports` round-trip, and prove failure before reverting.
- Package `bin` and non-index runtime entries (`lib/bin.js`, `lib/worker.cjs`, cross-bundle singletons like `packages/sdk/server/tests/built-scope-carrier.e2e.ts`) must run under plain `node` (`packages/examples/*/tests/built-bin.e2e.ts`, `packages/code-runtime/code-runtime-worker-thread/tests/built-lib.e2e.ts`) and exit non-zero on missing config.

## Test resolution: source plane only

- Vitest configs enable `resolve.tsconfigPaths: true` using `tsconfig.base.json`, resolving workspace imports to `src` ([layout](development.md#typescript-project-layout)) rather than built `lib/` to prevent duplicate singletons.

## Test subprocess launch modes

- CI and build lanes launch profile/Cordis subprocesses from built `lib/` via the shared dual-mode launcher, never hand-written `--import tsx`.
- Non-Cordis protocol/OS fixtures run erasable `.ts` directly under Node unless importing workspace packages (`daemonLaunchArgv`).
- Only tests verifying source-path resolution select `src`, stating that contract.

## When a snapshot test is required

Every non-trivial model-, protocol-, or human-visible change adds or updates a keyless recorded-session scenario in the same PR; unit, e2e, mock, or prose evidence never replaces the assembled transcript. Recordings live under `snapshots/session/`, `snapshots/sdk/`, `snapshots/acp/`, and `snapshots/web/`; non-session expected output stays under owner-local `tests/expected/` without `*.snapshot.ts`. [`dsh-session-snapshot`](../packages/test-support/session-snapshot/README.md) owns storage rules and adapters. Agent-loop, session-lifecycle, and `SessionEventMap` changes update both SDK projections: `snapshots/sdk/` (TypeScript) and `scripts/snapshots/python-sdk-single-exe/` ([Python wheel validation](../.agents/notes/implemented/testing/2026-08-23-installed-python-wheel-black-box-ci.md)). New seams and transcript variants name required tiers at plan time.
