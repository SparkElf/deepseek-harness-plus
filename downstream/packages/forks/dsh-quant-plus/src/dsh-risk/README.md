# dsh-risk (PRT mapping: risk domain)

English | [中文](README.zh.md)

Risk measurement and model validation.

- risk.ts: VaR/CVaR (historical), downside deviation, max drawdown, Beta, Jensen Alpha, information ratio, tracking error + Kupiec POF test (VaR backtest)
- drawdown.ts: drawdown analysis (underwater/peak-trough recovery/duration)
- bond.ts: bond analytics (price↔yield solving, Macaulay/modified duration, convexity, DV01) — the FICC linkage module

## FICC linkage (PFIC)

bond.ts is the public-side fixed-income methodology, speaking the same language as the internal PFIC (Pengyi FICC): **public methods (pricing/duration/convexity); position/strategy/execution support stays internal**. Data-side linkage: see quant_data_guide for the chinabond valuation and CFETS channels. Boundary: continuous compounding, day-count, and curve-building conventions are out of this module's scope and stay internal.

Principle: gold standard aligns with empyrical; validation is tooling (whether a model is right has a standard answer).
