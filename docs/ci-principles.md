# CI principles

English | [中文](ci-principles.zh.md)

CI does not run on pull requests. The author (in this repository, the coding agent) runs the relevant checks locally — `pnpm run test:affected`, `typecheck-changed`, `test:lint`, governance scripts — and that local verification is the gate.

- **PR CI is off**: `.github/workflows/ci.yml` was removed; nothing runs automatically on a push or pull request. Run `pnpm run` checks locally instead.
- **Local owns verification**: affected unit tests, typecheck, lint, docs checks, build, replay, snapshots, coverage, benchmarks all run locally or by explicit request.
- **No duplicate gates**: do not re-run a passing check that the author already ran; repeat only on request, for a diagnosis, or after the code changed.
- **Manual workflow when needed**: a workflow_dispatch job may be added when a specific clean-environment check is genuinely needed; it is not a merge requirement.
