# plugin/alpha — factor plugins (slot: dsh-alpha)

English | [中文](README.zh.md)

| Plugin | Type | One-liner | Integration |
|---|---|---|---|
| [101 Formulaic Alphas](https://github.com/topics/101-formulaic-alphas) | paper/library | WorldQuant's 101 price-volume alpha formulas (many Python implementations on GitHub) | after implementing, feed `quant_factor_evaluate` (IC/RankIC/layering) for replication validation |
| [alphalens](https://github.com/quantopian/alphalens) | Python library | Quantopian factor evaluation library (same methodological source as dsh-quant factor evaluation) | agent calls via subprocess; cross-validate results with `quant_factor_evaluate` |
| [Microsoft qlib Alpha158/Alpha360](https://github.com/microsoft/qlib) | Python library | the 158/360 factor libraries of Microsoft's AI quant platform | export factor data → the dsh-alpha slot for neutralization/walk-forward |
| [linxichen/dsh-rigorquant](https://github.com/linxichen/dsh-rigorquant) | dsh plugin | RigorQuant multi-agent research preset+skill | mounted inside dsh; unattended factor research |
| WorldQuant BRAIN / WebSim | platform | free web alpha simulation (write expression → backtest → store) | platform-produced factors → replicate locally with dsh-alpha tools |

**Built-in counterparts**: `quant_factor_evaluate` (IC/RankIC/IC decay/layering/long-short) + `quant_factor_neutralize` (group/OLS) + `quant_factor_combine`.

**Typical combination**: pick factors from 101 Alphas → validate ideas on the BRAIN platform → batch computation with qlib → out-of-sample evaluation with dsh-alpha tools — a complete closed-loop factor pipeline.
