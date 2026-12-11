# plugin/execution — execution plugins (slot: dsh-execution, no live-trading boundary)

English | [中文](README.zh.md)

| Plugin | Type | One-liner | Integration |
|---|---|---|---|
| [Optiver ReadyTraderGo](https://github.com/optiver/ReadyTraderGo) | SDK | market-making algorithm competition SDK (Autotrader minimal API design) | study/port its market-making abstractions into `quant_execute_sim` scenarios |
| [IMC Prosperity](https://github.com/topics/imc-prosperity) | SDK | new-generation market-making competition (simulated exchange + starter kit) | matching/order semantics reference for competition SDKs |
| [optibook](https://github.com/optiver/optibook) | framework | Optiver simulated exchange (public matching-engine implementation) | direct reference for matching/partial-fill models |
| [backtrader](https://github.com/mementum/backtrader) | Python library | event-driven backtesting (broker/commission/slippage three-layer abstraction) | subprocess call; cost-model benchmark for `quant_execute_sim` |
| [vectorbt](https://github.com/polakowo/vectorbt) | Python library | vectorized backtesting/order modeling (fast) | batch strategy validation; cross-validate results with the built-in backtests |
| [Hummingbot](https://github.com/hummingbot/hummingbot) | framework | open-source market-making bot (**live — study only, not integrated**) | methodology reference for executor/order lifecycle |

**Built-in counterparts**: `quant_execute_sim` (slippage/latency/two-sided fees/long-only semantics) + `quant_backtest_*` (strategy family) + `quant_fund` (simulated private fund).

**Boundary**: this slot only does **simulation and framework reference** — live systems do not enter dsh-quant (Hummingbot/freqtrade are methodology study only, no live integration).
