# benchmark/ — benchmarks

English | [中文](README.zh.md)

Benchmark sets for indicator numeric correctness (hand-computed baselines), backtest benchmark scenarios, and cross-exchange consistency benchmarks. PRs contributing new benchmark data and scenarios are welcome.

- Internal linkage: corresponds to the benchmark dimension of PAT (PENGYI AGENT TEAM, private).

## Skill mapping (2026-08-16 upgrade)

| Official skill | Purpose |
|---|---|
| dsh-code-review | benchmark test review: contract first |
| dsh-pre-push-checks | benchmarks run with the release verification set |

benchmark = 162 hand-computed unit tests + 4 Loader compositions + verify live integration.
