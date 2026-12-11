# dsh-ml (PCPT mapping: portfolio and modeling domain)

English | [中文](README.zh.md)

Strategy backtesting, portfolio construction, the metrics library, and the ML framework (DL/RL is the knowledge layer; production strategies stay in the internal PCPT).

## Modules

- `backtest.ts` — 4 strategy engines (MA crossover + grid/Bollinger breakout/RSI reversal/multi-asset portfolio) + money management
- `metrics.ts` — backtest metrics library (9 equity metrics + trade-level + METRIC_CATALOG)
- `walkforward.ts` — walk-forward training/evaluation framework (rolling OLS/out-of-sample/OOS IC/RankIC)
- `linear.ts` — standalone linear models (OLS/Ridge fit/predict/evaluate), hand-computable

Principle: no look-ahead (bar i signal fills at bar i+1); hand-computed baseline unit tests.

## ML/DL architecture knowledge

The complete quant ML/DL architecture map: see [docs/ML_GUIDE.md](../../docs/ML_GUIDE.md): research pipeline architecture, the model ladder (linear → trees → DL → RL), out-of-sample validation gold standards (walk-forward / no random K-fold / Deflated Sharpe), the overfitting diagnostic checklist, and RL problem formalization.

Runnable demo: `npx tsx demos/ml-workflow.ts` (real data → features → neutralization → linear model → walk-forward → conclusions).

## Boundary

- Public: methods, frameworks, demos, knowledge (everything in this domain).
- Internal (PCPT): production strategies, feature library, model parameters, RL implementations.
