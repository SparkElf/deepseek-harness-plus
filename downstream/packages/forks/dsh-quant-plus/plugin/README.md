# plugin/ — the five-slot external plugin library (the Everything-Plugin ammo rack)

English | [中文](README.zh.md)

Each of dsh-quant's five slots (data / alpha / risk / execution / combo) can reference **external repos and MCPs** as plugins. This directory organizes ready-to-integrate ammo:

```
plugin/
  data/        数据插件（MCP server + 数据库）
  alpha/       因子插件（因子库 + 评价工具）
  risk/        风控插件（风险/绩效库）
  execution/   执行插件（做市 SDK + 撮合/回测引擎）
  combo/       组合插件（完整量化栈，一键引用）
```

## Referencing (two ways)

1. **MCP kind** (dsh-native): mount directly with `dsh plugin add` or MCP configuration; callable inside the agent session (capital-generation / data-mcp etc.)
2. **Python library kind**: the agent calls them through dsh's official shell / subprocess capabilities (qlib / riskfolio-lib / backtrader etc.); dsh-quant's pure functions own data alignment and result validation

## Relationship to the built-in tools

- Built-in tools (quant_*) = out-of-the-box **paradigm demonstrations** (BTC examples + hand-computed baselines)
- External plugins = on-demand **firepower extensions** (deeper factor libraries/broader risk control/more realistic matching)
- The principle stays: **everything is a plugin** — built-in and external cooperate under the same contracts

## Cases and candidates

- Complete closed-loop case (five-slot combination, from data to execution): [CASE_STUDY.md](CASE_STUDY.md)
- Plugin candidates we can supply ourselves: [ROADMAP.md](ROADMAP.md)

## Inclusion rules (PRs welcome)

- Per repo: one-liner + type (MCP/library/framework) + integration with the slot
- Only publicly verifiable projects; note the star tier and language
- Submission entry: Issue #27; the full ecosystem catalog: see docs/QUANT_ECOSYSTEM.md
