# dsh-community domain (open-source ecosystem domain)

English | [中文](README.zh.md)

dsh-quant's unique "self-sustaining" domain: the open-source side measures its own ecosystem influence with its own tools. The internal five teams (PDAT/PAAT/PCPT/PRT/PET) have no counterpart — this is the open-source side's unique asset relative to the internal side.

## Modules

- `github.ts` — GitHub repository ecosystem data (stars/forks/issues/PRs/latest release), public API, no credentials
- `npm.ts` — npm package ecosystem data (latest version/weekly downloads/monthly downloads), public API
- `pulse.ts` — influence score `ossPulse` (0-100 + A/B/C/D grade + action advice), a hand-computable pure function

## pulse formula (explainable, hand-computable)

| Component | Weight | Input | Neutral value |
|---|---|---|---|
| stars base | 20% | stars tier | — (required) |
| downloads npm weekly | 15% | downloadsWeekly tier | 50 |
| momentum star growth | 25% | (stars - starsPrevious)/max(1, starsPrevious) | 50 |
| health community health | 20% | (openIssues+openPRs)/max(1, stars) tier | 50 |
| freshness release freshness | 20% | daysSinceRelease tier | 50 |

Grades: >=80 A · >=60 B · >=40 C · otherwise D. Advice gives concrete actions for the weakest component.

## Usage (model perspective)

```
quant_repo_stats(owner, repo) + quant_npm_stats(pkg)
  → quant_oss_pulse(stars, downloadsWeekly, starsPrevious, openIssues, openPullRequests, daysSinceRelease)
  → 每天一条生态健康播报 + 行动建议
```

An ecosystem tool that does not eat its own dog food is not a good tool — this domain's first formal user is dsh-quant itself.
