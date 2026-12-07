# dsh-execution (PET mapping: execution and delivery domain)

English | [中文](README.zh.md)

The delivery end of research and productization (no live trading).

- chart.ts: chart data plane (dsh-chart protocol: candles/series/annotations)
- fund.ts: fund simulation (100M start/NAV 1.00/management fee/high-water-mark performance fee) — the gamified predecessor
- report.ts: Markdown research report assembly

Boundary (honest statement): this domain is research delivery; it provides no live trading, order placement, or account interfaces; live execution belongs to the user's own infrastructure (complementary to, not overlapping with, the internal PET line).
