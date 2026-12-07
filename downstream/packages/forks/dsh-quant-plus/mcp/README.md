# dsh-quant interaction with other agents / dsh (MCP & Integration)

English | [中文](README.zh.md)

> 📖 Agent first-glance manual: [AGENT_GUIDE.md](AGENT_GUIDE.md) (one-liner/six domains/contracts/how to start/how to extend) · five-step onboarding: [../docs/ONBOARDING.md](../docs/ONBOARDING.md)

> This plugin centers on the dsh tool contracts; other agents, MCP clients, and dsh instances can all interact directly as below.

## 1. Three interaction ways

### Way A: inside dsh (native, recommended)

```sh
dsh plugin add dsh-quant          # 或 cordis.yml:
- name: 'dsh-quant'
```

The dsh agent's model directly sees the 46 `quant_*` tools (schemas assembled and injected by system-prompt); calls go through dsh's complete execution pipeline (pre-execute → guards → execute → post-execute → result). This is "zero-glue" interaction: install and use.

### Way B: other agents / MCP clients (via tools.json)

`mcp/tools.json` is the **model-visible JSON Schema list** of the 46 tools (extracted at runtime from `ctx.tools.schemas()`, always consistent with the code). Any function-calling agent framework (Claude tool use, OpenAI functions, MCP servers) can plug it in directly as a tool list:

- Execution side: import this package directly (npm i dsh-quant) → `ctx.tools.execute()`; or without dsh, call the **pure functions** of `src/indicators.ts` / `src/backtest.ts` / `src/market.ts` directly (zero harness dependency, usable in any Node project)
- Pure-function entry example:

```ts
import { sma, rsi, backtestMaCross } from 'dsh-quant'
// 无需 cordis 环境即可计算
sma([1, 2, 3, 4, 5], 3)          // → [null, null, 2, 3, 4]
backtestMaCross(closes, 5, 20, 0.001)
```

### Way C: dsh as MCP host (ACP / MCP client ecosystem)

dsh itself is an MCP-capable harness (`dsh-mcp-client`). Expose this plugin's sessions through dsh in other MCP hosts, and tool calls enter dsh's agent pipeline.

## 2. Dependencies and configuration

- Full environment/dependency list: see [`../docs/ENVIRONMENT.md`](../docs/ENVIRONMENT.md)
- Published package contents: lib/ (build artifacts) + cordis.patch.yml (bundle entry) + README + LICENSE
- No API key needed (quotes use exchange public interfaces; the data guide is a pure knowledge base)

## 3. Updating tools.json

```sh
npx tsx scripts/gen-tools-json.ts   # 每次增删工具后重新生成
```

`tools.json` ships with the package (files whitelist) for static consumption by external agents.
