# quant-upstream — quant industry chain · upstream column

English | [中文](README.zh.md)

> Data service vendors = the quant industry's upstream. Terminals are the carrier, data is the raw material, and we are "the people who use the raw material".

## Industry-chain position (three-layer framework)

```
上游（本栏目）          中游（未来栏目）        下游（未来栏目）
数据/终端/基础设施    →  因子/数据中台/研究    →  执行/经纪/自营交易
Bloomberg · Wind        quant-midstream         quant-downstream
Refinitiv · iFinD      （PDAT/PET 自己就是）    Jane Street 等（quant-history 已收）
Choice · TradingView
```

- **Upstream**: data service suppliers — quotes, fundamentals, alternative data, terminal products. The quant world's "arms dealers".
- **Midstream**: the research stage that uses data — our PDAT→PET pipeline is essentially a self-built midstream.
- **Downstream**: trading execution and proprietary trading — many of the 53 institution profiles in quant-history are downstream players.

**One-liner**: quant-history records "who makes money", quant-repo records "who open-sourced what", quant-upstream records "**when everyone fights, who sells the water and shovels**".

## Inclusion criteria (aligned with quant-history's DD_STANDARD)

1. One profile file per vendor (`<name>.md`), uniform structure: origin/positioning/data coverage/terminal experience/ecosystem/meaning for us
2. **Prices and data terms always marked "subject to official quotes" + to be verified** — industry quotes are not public; better missing than fabricated
3. Comparison conclusions go into the `COMPARISON.md` master table; numbers traceable to each profile
4. Linkage with fun-facts: "humanities facts" like terminal history and the TUI tradition settle into fun facts first

## Profile list

| File | Vendor | Status |
|------|--------|------|
| [COMPARISON.md](./COMPARISON.md) | comparison master table + industry-chain analysis | ✅ |
| [BLOOMBERG.md](./BLOOMBERG.md) | Bloomberg Terminal | ✅ |
| [WIND.md](./WIND.md) | Wind | ✅ |
| [REFINITIV.md](./REFINITIV.md) | LSEG Refinitiv (Eikon → Workspace) | ✅ |
| [IFIND.md](./IFIND.md) | Tonghuashun iFinD | ✅ |
| [CHOICE.md](./CHOICE.md) | East Money Choice | ✅ |
| [TRADINGVIEW.md](./TRADINGVIEW.md) | TradingView | ✅ |
| [JOINQUANT.md](./JOINQUANT.md) | JoinQuant | ✅ |
| [RICEQUANT.md](./RICEQUANT.md) | RiceQuant | ✅ |
| [GO-GOAL.md](./GO-GOAL.md) | Go-Goal | ✅ |
| [REUTERS-DATA.md](./REUTERS-DATA.md) | Reuters data (news-data lineage, started with carrier pigeons in 1851) | ✅ |
| [ALT-DATA-CN.md](./ALT-DATA-CN.md) | domestic alternative-data vendors (category-map collection) | ✅ |
| (queue) | Datayes · SinoData · Sixiang Aishu · Hengsheng Juyuan | 📋 |

## Column philosophy

> Quant people spend enormous time choosing data sources — that activity itself deserves research.
> Upstream vendors' product logic determines what research the whole industry can do.

## Product-philosophy spectrum of the upstream seven

| Philosophy | Representative | One-liner |
|------|------|--------|
| keyboard TUI aristocrats | Bloomberg / Wind | efficiency is pricing power |
| graphical incumbents | Refinitiv | the mouse-vs-keyboard route dispute |
| natural-language first | Tonghuashun iFinD (Wencai) | the AI-native preview |
| traffic-school price war | East Money Choice | internet thinking enters finance |
| charts as the product | TradingView | give a DSL, users grow the ecosystem |
| platform-school double expansion | JoinQuant | started midstream, eats upstream and downstream |

## Reflux closed loop (2026-08-22 addition · P-Research philosophy)

The research world's industry chain is not one-way:

```text
上游（数据/论文）→ 中游（我们：quant-history 研究报告）
  → 下游（报告/论文产出）→ 回流：发表即入上游，成为别人的原料
```

dsh-quant's position is **midstream and closed-loop**:
- Upstream → we consume (the channel knowledge base = the upstream map)
- Us → downstream output (94 profiles / 48 research reports = midstream products)
- Reflux → the reports themselves become "upstream corpus" for industry research (others cite our research)

**One-liner**: we are both consumers and producers of data — the research world's PDAT→PET, and closed-loop.
