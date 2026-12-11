# @sparkelf/dsh-dolphinscheduler

English | [中文](README.zh.md)

DolphinScheduler operations skill pack (a DeepSeek Harness bundle). Once mounted, the skill center shows `dolphinscheduler-ops`: version detection first, REST API curl templates routed by version (3.3 main path `workflow-*`, 2.x/3.2 fallback `process-*`), covering projects, workflow definitions, online/offline, cron scheduling, manual runs, instance queries, task logs, backfill, rerun, stop, and delete cleanup.

## Form

- **Zero new tool surface**: the package registers only one bundled skill; every API call is a curl template in references, executed by the Agent's existing shell tool, never through an API connector.
- **Thin main file**: `skills/dolphinscheduler-ops/SKILL.md` ≤150 lines, holding only trigger words, safety iron rules, version detection, and the routing table; the 7 references load on demand.
- **Safety iron rules**: production start/stop/rerun/delete/backfill require per-action user approval; the token credential lives only in a gitignored file, never printed or screenshotted.

## Verification

- `tests/api-contract.test.ts`: a stateful mock DS 3.3 server executes the references' bash templates verbatim, asserting the full login→project→definition→schedule→run→backfill→log→instance-operation→cleanup chain, the token header, 201 creation, the pagination envelope, and the three version-routing branches (v33/v2/unknown).
- `tests/skill.test.ts`: registration metadata, main-file line count/on-demand gate, refs link integrity, credential discipline, and the published file set.
- Real machine: apache/dolphinscheduler-standalone-server **3.3.1** (the official 3.3.0 final image is unpublished; the API is consistent within 3.3.x, and every endpoint was checked against the 3.3.1 official source) — full-chain Docker operation plus DS UI screenshot comparison.

## Install

Mount as a profile bundle (`dsh.bundle.patch` → cordis insert), or `pnpm add @sparkelf/dsh-dolphinscheduler` then enable through the DSH plugin loading flow.

## License

Apache-2.0. The referenced DolphinScheduler official source is Apache-2.0 (Apache Software Foundation).
