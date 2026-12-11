# eval/ — evaluation

English | [中文](README.zh.md)

Evaluation sets for agents completing tasks with dsh-quant: task descriptions, expected toolchains, and scoring criteria. PRs contributing eval cases are welcome.

- Internal linkage: corresponds to the evaluation dimension of PAT (PENGYI AGENT TEAM, private).

## Skill mapping (2026-08-16 upgrade)

| Official skill | Purpose |
|---|---|
| dsh-prose-standard | wording standard for evaluation conclusions |
| dsh-trim-cot-leakage | strip reasoning residue from evaluation docs |

Research evaluation = factorEvaluate (IC/RankIC/IC decay) + walkForward (OOS IC) + Kupiec test + drawdown analysis. Gold standard: see docs/ML_GUIDE.md §3.
