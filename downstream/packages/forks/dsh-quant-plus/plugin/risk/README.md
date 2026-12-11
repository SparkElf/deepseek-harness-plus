# plugin/risk — risk plugins (slot: dsh-risk)

English | [中文](README.zh.md)

| Plugin | Type | One-liner | Integration |
|---|---|---|---|
| [pyfolio](https://github.com/quantopian/pyfolio) | Python library | Quantopian performance/risk analytics library (full tearsheet suite) | subprocess call; cross-validate with `quant_metrics`/`quant_risk` results |
| [empyrical](https://github.com/quantopian/empyrical) | Python library | return/risk metric library (same source as the dsh-quant risk gold standard) | same as above |
| [riskfolio-lib](https://github.com/dcajasn/Riskfolio-Lib) | Python library | portfolio optimization + risk metrics (full VaR/CVaR/drawdown spectrum) | subprocess call; supplements portfolio-level risk control |
| [zhang787jun/dsh-finance](https://github.com/zhang787jun/dsh-finance) | dsh plugin | financial research workflow + portfolio risk tools | mounted inside dsh; complements the research flow |

**Built-in counterparts**: `quant_risk` (VaR/CVaR/β/α/IR) + `quant_drawdown` (peak-trough recovery) + `quant_var_backtest` (Kupiec) + `quant_option`/`quant_bond` (pricing and greeks).

**Typical combination**: built-in tools for a quick red-line checkup; pyfolio/empyrical for institution-grade tearsheets; riskfolio-lib for portfolio optimization and stress tests — three layers of risk firepower.
