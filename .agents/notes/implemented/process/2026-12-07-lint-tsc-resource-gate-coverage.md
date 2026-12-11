# Agent Note: Lint and compiler resource-gate coverage

Status: implemented

English | [中文](2026-12-07-lint-tsc-resource-gate-coverage.zh.md)

Default CI execution of whole-repo type-aware lint is superseded by [Disable whole-repo type-aware lint in CI by default](2026-12-07-disable-ci-repo-type-aware-lint.md).

## Problem

On 2026-12-07 an oxlint run with the `tsrs-lint` type-aware backend (801% CPU) and an ungated `typescript6` aggregate typecheck (8 GiB V8 heap) ran beside other agent work outside [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh); load reached 217 and the WSL host froze for six hours. `LOCAL_TEST_PARALLELISM_CAP` bounds only Vitest forks: [run-oxlint.ts](../../../../scripts/run-oxlint.ts), `tsc-compat`, and the build/typecheck entries started their linter and compilers directly, and the `typescript6` command-line heap flag overrode the gate's `NODE_OPTIONS` cap, so even a wrapped compile ran at 8 GiB. The [multi-agent governance note](2026-12-07-multi-agent-build-test-governance.md) had versioned the gate and left explicit `typescript6` selection open; the incident showed the entries themselves must enforce the policy. The [host lint guards note](2026-12-07-vitest-oxlint-native-mirror-optimizations.md) then added a `DSH_ALLOW_LOCAL_LINT=1` escape; the user's full ban removes it.

## Decision

**Lint runs in CI only.** [run-oxlint.ts](../../../../scripts/run-oxlint.ts) prints the policy and exits 2 for every non-CI invocation, with no override; the lefthook staged-lint job is removed; [serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) refuses local lint commands, `tsrs-lint`, and an `OXLINT_TSGOLINT_PATH` switch to `tsrs-lint`. `DSH_OXLINT_THREADS` caps the Go backend (`GOMAXPROCS`) and the Rust backend (`RAYON_NUM_THREADS`, `TOKIO_WORKER_THREADS`) alike when set.

**Compiler selection is locked to `tsrs`.** [resolveCompilerSelection](../../../../scripts/typescript-compiler.ts) ignores `DSH_TYPESCRIPT_COMPILER` and the experimental switch; tsrs emits byte-identical output. Verification tools name their implementation instead of selecting it: `verify-compiler-parity`, the Wine gate, `verify-node-next-types` (the TypeScript 7 family needs 47–63 GB under `preserveSymlinks` where TypeScript 6 needs under 1 GB), and `build.ts --cross-check`, which names the `crossCheck` column explicitly. The host gate refuses local `typescript6`/`typescript7` fallbacks and `typecheck:cross-check` without `DSH_ALLOW_LOCAL_TS6=1`/`DSH_ALLOW_LOCAL_TS7=1`.

**Batch compiles start behind the resource gate.** [compilerInvocation](../../../../scripts/typescript-compiler.ts) wraps every batch compiler start (tsc-compat, build aggregates, face reference builds, focused pre-push, doc-typecheck, parity, node-next, SSH-helper closure) through [resource-gate.ts](../../../../scripts/resource-gate.ts): `DSH_SERIAL_HEAVY` names the gate, else the managed `scripts/deploy/serial-heavy.sh` copy serves on Linux outside CI; `DSH_DISABLE_RESOURCE_GATE=1` opts out for tests. [compilerGateTier](../../../../scripts/typescript-compiler.ts) tiers one project light, several medium, and root aggregate programs heavy; watch mode starts directly and holds no slot. An explicit `NODE_OPTIONS` heap cap replaces the implementation's own heap option, so a gated `typescript6` compile runs at the tier cap instead of 8 GiB. The managed gate gains `tsc`/`tsc-compat`/`tsrs` classification, CPU quotas, `RAYON_NUM_THREADS`/`TOKIO_WORKER_THREADS` defaults, and a source guard so [its spec](../../../../scripts/deploy/serial-heavy.spec.ts) exercises the classifier and guards directly.

## Alternatives considered

- **Keep a `DSH_ALLOW_LOCAL_LINT=1` escape for full local lint.** Rejected by the user: local lint is banned outright; CI owns the gate.
- **Switch `verify-node-next-types` and the Wine gate to tsrs.** Rejected without measurement: the node-next gate exists because the TypeScript 7 family exhausts memory under `preserveSymlinks`, and the Wine gate runs the Windows TypeScript 6 launcher by path; both are named verification tools, not fallback paths.
- **Gate every build child (Typert, tsdown, native) at the entry.** Out of scope: the operator wrapper and CI cover whole commands; the compiler seam covers the measured freeze vectors without holding slots for interactive watchers.

## Consequences

Local pushes typecheck only the changed projects under `tsrs` inside gate slots; full type-aware lint runs only in CI. No repository entry starts an 8 GiB `typescript6` heap under a gate any more, and the deployment record (`scripts/deploy/`) and the executing host copy stay synchronized through `install-deploy-tools.sh`. The explicit-selection clause of the multi-agent governance note is superseded by the lock recorded here.