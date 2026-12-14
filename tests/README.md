# Governed test layout

English | [中文](README.zh.md)

This directory holds the repository's governed acceptance tests: the closed-loop UI journeys, their reusable semantic flows, the DSH carrier adapter, and the single-source impact routing that selects which tests a change must run. The testing policy lives in [docs/testing.md](../docs/testing.md); the workflow authority is [test-governance](../.agents/skills/test-governance/SKILL.md); the framework design is [RFC v3.1](../docs/design/dsh-unified-test-framework-rfc.md).

## Layout

- `test-kit.config.ts` — the DSH project adapter configuration: carrier URLs and ports are parameters (`DSH_PORT`/`VERIFY_PORT`, `DSH_BASE_URL`/`VERIFY_URL`), evidence archives under `/root/.dsh/evidence/journeys/`, and the `unit` / `replay` / `journeys` tier runners delegate to `serial-heavy.sh`.
- `adapters/dsh.adapter.ts` — the only place DSH-specific carrier plumbing lives: launch-token authentication, read-only backend probes (Typert Gateway RPC with JSONL/runtime disk fallback), and restart. Journeys and flows never import DSH client or Cordis types.
- `flows/*.flow.ts` — reusable semantic interactions keyed by `data-testid`; `gen-catalog` projects them into `FLOWS-CATALOG.md`. Read the catalog before writing a journey; sink missing interactions here first.
- `journeys/*.journey.ts` — `defineJourney()` five-step closed loops (`setup` → `act(ui)` → `assertLive` → `persistenceCheck` → `negativeOrRecovery` + `cleanup`). Scaffold with `pnpm run test:new-journey`; never hand-write boilerplate.
- `impact-domains.yaml` — the single source of truth mapping source paths to domains, tiers, replay specs, and journeys, with `escalation`, `staticLeafPatterns`, and subtags. `pnpm run test:affected --plan` prints the selection; `test:lint` fails on unmapped modules or journeys.
- `fixtures/`, `dataops-preview/` — existing acceptance fixtures and preview helpers.

## Root-script policy

`verify-verify-kit-usage` rejects new throwaway root scripts (`tests/run-*.mjs`, `tests/*-3091-verify.mjs`, `tests/*-3080-verify.mjs`, `tests/*.sh`), hardcoded `/root/projects/` paths, and hardcoded carrier ports in governed files, at pre-commit and in PR CI. New acceptance code goes through `tools/agent-test-kit` and `scripts/deploy/verify-kit`, never a bare root script.

Five living legacy root scripts remain governed inventory, referenced by verify-kit documentation and Agent Notes: `box-retry.mjs`, `box-verify.mjs`, `dev3000-verify.mjs`, `env-ssh-acceptance-run.mjs`, `env-ssh-acceptance.mjs`. They pass the syntax-aware gate (their ports are numeric constants, not string literals) and are migration debt toward verify-kit, not expired dead scripts.

## CI-only exemptions

`plus-web/`, `bot-scope-web/`, and `bot-self-profile-web/` are frozen remote CI Playwright baselines, read-only and forbidden to run locally. They are the only Playwright exemption; all new or migrated UI/E2E and closed-loop tests enforce ego-lite.

## Commands

```sh
pnpm run test:affected --plan        # print the impacted selection
pnpm run test:affected               # run the impacted tiers
pnpm run test:lint                   # AST, catalog freshness, and impact-domain drift gates
pnpm run test:gen-catalog            # regenerate FLOWS-CATALOG.md
pnpm run test:new-journey -- --domain <d> --id <name>
```