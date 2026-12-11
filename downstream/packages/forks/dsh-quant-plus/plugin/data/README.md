# plugin/data — data plugins (slot: dsh-data)

English | [中文](README.zh.md)

| Plugin | Type | One-liner | Integration |
|---|---|---|---|
| [v587d/capital-generation](https://github.com/v587d/capital-generation) | MCP | A-share financial data MCP (11 `fin_data__*` tools) | mounted inside dsh; replaces/supplements quant_market_fetch for deep A-share data |
| [helibeiqi/dsh-quant-data-mcp](https://github.com/helibeiqi/dsh-quant-data-mcp) | MCP | zero-dependency A-share data MCP (no key, NDJSON protocol) | same as above; the lightest A-share data entry |
| [LLMQuant/data-mcp](https://github.com/LLMQuant/data-mcp) | MCP | agent-native financial data (methodology pioneer) | MCP mount; complements quant_data_guide channel knowledge |
| [Realyujie/dsh-us-stocks](https://github.com/Realyujie/dsh-us-stocks) | MCP | US-stock quotes/financials/analyst consensus | mounted inside dsh; deep US-stock data (dsh-quant's built-in free yahoo quotes as the base) |

**Built-in counterparts**: `quant_market_fetch` (free quotes for the three crypto exchanges/A-shares/US stocks) + `quant_data_guide` (15-channel knowledge base) + `quant_data_quality` (checkup).

**Typical combination**: BTC experiments use the built-in free quotes; deep A-share data mounts capital-generation; US-stock financials mount dsh-us-stocks — three slots, each with its own job.
