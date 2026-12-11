# 🐳 dsh-quant — The Everything-Plugin Quant OS

[English](README.md) | 中文

<p align="center">
  <img src="https://raw.githubusercontent.com/pengpengyi92/dsh-quant/master/assets/dsh-quant-open-source-hero.png" alt="dsh-quant open-source quant research hero" width="100%">
</p>

📣 **公告归档**：[2026-09-01 X 开源发布文案](https://github.com/pengpengyi92/dsh-quant/blob/master/ann/2026-09-01_x_open_source_launch.md)

🌐 **站点**：https://dsh-quant-site.pages.dev · ✅ 收录于 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)（经 dsh-market 一键安装）

[![npm](https://img.shields.io/npm/v/dsh-quant)](https://www.npmjs.com/package/dsh-quant)
[![downloads](https://img.shields.io/npm/dm/dsh-quant)](https://www.npmjs.com/package/dsh-quant)
[![stars](https://img.shields.io/github/stars/pengpengyi92/dsh-quant?style=social)](https://github.com/pengpengyi92/dsh-quant)
[![site](https://img.shields.io/badge/site-dsh--quant--site.pages.dev-orange)](https://dsh-quant-site.pages.dev)
[![license](https://img.shields.io/npm/l/dsh-quant)](LICENSE)
[![ci](https://github.com/pengpengyi92/dsh-quant/actions/workflows/ci.yml/badge.svg)](https://github.com/pengpengyi92/dsh-quant/actions)
[![dsh-plugin](https://img.shields.io/badge/dsh-plugin-blue)](https://github.com/topics/dsh-plugin)

> **面向每个量化环节的 AI-native & DSH-native 量化工具箱** — 59 工具 · 6 域
> （data / alpha / ML / risk / execution / ecosystem）· 一条端到端 PDAT→PET
> 研究管线。**方法公开，机密内部。**

## 🧩 核心理念：Everything is a Plugin（quant 版）

dsh 的理念是 **everything is a plugin**；dsh-quant 把它带到量化——
把内部五队范式（**PDAT → PAAT → PCPT → PRT → PET**）开源为
**五个可插拔模块**：

```
data plugin   dsh-data      market data / sources / quality  ← plug in Binance or your own data
alpha plugin  dsh-alpha     indicators / factors / eval      ← write your own alpha (internal alpha stays private)
model plugin  dsh-ml        backtests / ML/DL/RL framework   ← train your own models (internal research stays private)
risk plugin   dsh-risk      VaR / drawdown / options / bonds ← set your own risk limits
exec plugin   dsh-execution sim execution / fund / report    ← build your own trading system (paper or live)
```

- **公开的是范式**：模块如何组合、契约如何定义
  （null 对齐 / 无未来函数 / 手算测试）、结果如何验证——
  而非内部机密
- **你来填充**：产品力 = UI + 策略 + 数据接口 + DL/RL
  模型 + 交易系统搭建，全部自组装、全部插件化
- **无限自进化**：用你的模块填充框架 → 跑模拟/实盘
  → 反哺生态——这就是 dsh-quant

插件征集：[Issue #27（五模块 × 众多插件）](https://github.com/pengpengyi92/dsh-quant/issues/27) — PDAT 插件、PET 插件，任何你能想象的 🐋

## 🤖 AI-Native 是刻意的（设计声明）

dsh-quant 的主要消费者是 **agent（模型），而非人**——
从第一天起的刻意选择：

- **工具 schema 注入 system prompt** — 每个契约（参数 /
  输出 / 对齐规则）都从模型视角书写
- **等长 null 对齐** — 输出与输入等长；前置窗口
  位置为 `null`，模型按索引对齐，绝不填充
- **canonical JSON + 渲染分离** — 机器读结构，人读散文
- **全部 isConcurrencySafe** — 纯函数，无共享状态；agent 可并行
  调用全部 59 工具而互不干扰
- **技能层** — `skill/quant-research` 让模型自己加载工作流

完整声明：[Issue #14](https://github.com/pengpengyi92/dsh-quant/issues/14)「AI-native is deliberate」。

## 🐍 为什么几乎没有 Python？

常见问题：一个没有 `.py` 文件的量化项目？**答案：0 个 Python 文件，
21 个 TypeScript 源文件，零运行时依赖——刻意为之：**

- dsh-quant 是运行在 harness Node 运行时内的 **dsh 插件**：与 agent
  同进程，由 Loader 组合，可逆注册（HMR 安全）
  ——TypeScript 是唯一自然选择
- 需要 Python 之处（akshare / tushare / baostock），用**渠道知识
  库**（`quant_data_guide`，15 渠道）：dsh 交付 shell / subprocess 能力，
  由 agent 决定是否 spawn Python——dsh-quant 不携带运行时
- 所有数值方法（指标 / 回测 / 期权 / 债券）都是**带手算基线的纯
  函数**：零依赖、可离线验证、
  任何地方 `npm test` 绿

一个目标：**构建最好用的 AI-native 量化 repo** 🐋

**59 个 `quant_*` 工具 · 6 域 · 215 单测 · 零运行时依赖**。完整定位：置顶 [Issue #9](https://github.com/pengpengyi92/dsh-quant/issues/9)。

## 🤖 给访问的 agent

落到本 repo 的 agent：从 [AGENTS.md](AGENTS.md) 开始（根级，Copilot / Claude Code / dsh 自动读取），然后闭环示例
[plugin/CASE_STUDY.md](plugin/CASE_STUDY.md) 或 [Discussion #38](https://github.com/pengpengyi92/dsh-quant/discussions/38)，
以及一眼契约 [mcp/AGENT_GUIDE.md](mcp/AGENT_GUIDE.md)。

## 快速安装（dsh 用户）

```sh
npm i dsh-quant
```

在 cordis.yml 加一行：

```yaml
- name: 'dsh-quant'
```

59 工具自动注册——指标 / 回测 / 因子 / 风险 / 基金模拟 /
生态指标开箱即用。一个 `quant_research_pipeline` 跑完整
PDAT→PET 链。ML/DL 知识：[docs/ML_GUIDE.md](docs/ML_GUIDE.md)；
可执行 demo：`npx tsx demos/ml-workflow.ts`。

## 🚀 产品体验：三分钟跑通完整量化管线

安装后立即体验完整 PDAT→PET 流（BTC 公开数据 +
简单策略 + 回测 + 模拟交易）：

```
data(quant_market_fetch) → quality(quant_data_quality) → factors(quant_factor_evaluate)
→ backtest(quant_backtest) → metrics(quant_metrics) → risk(quant_risk)
→ drawdown(quant_drawdown) → paper sim(quant_execute_sim) → fund sim(quant_fund)
→ report(quant_report)
```

一行：`quant_research_pipeline(symbol=BTCUSDT, limit=120)` 一次调用
返回全部。

然后把**你自己的插件**插进每个模块（数据源 / alpha / 模型 /
风险 / 执行——everything is a plugin，征集见 Issue #27）。

五步带解说演练：[docs/ONBOARDING.md](docs/ONBOARDING.md) ·
Agent 一眼指南：[mcp/AGENT_GUIDE.md](mcp/AGENT_GUIDE.md)

## 🖥️ UI 工作台（dsh-quant-ui）

![dsh-quant UI](demos/ui-demo-preview.png)

[dsh-quant-ui](https://github.com/pengpengyi92/dsh-quant-ui)：K线 + MA
叠加 + 交易标记、净值曲线、基金 NAV / 管理费 / 提成
卡、指标选择器——外加一只游泳的 Q 版鲸鱼 🐋（点标题 3 次）。

在线 demo：https://dsh-quant-ui.pages.dev

## ⌨️ CLI（dsh-quant 终端）

零依赖可读终端（纯 Node + ANSI，与 P-Research CLI 同理念）。
无需浏览器即可浏览研究栏目与实时行情：

```bash
node cli/main.mjs repo                      # 59 tools · 6 domains
node cli/main.mjs history                   # 53 firm archives index
node cli/main.mjs history citadel           # one firm's archive (rendered)
node cli/main.mjs history --reports         # ANALYSIS / TIMELINE / LINEAGE / BANK_LINEAGE
node cli/main.mjs history --search 高频      # cross-archive search
node cli/main.mjs kline BTCUSDT --limit 20  # colored OHLC table + stats
node cli/main.mjs browse                   # interactive TUI: arrow-key firm browser
```

`npm install -g .` 后，命令缩短为 `dsh-quant repo`、
`dsh-quant history citadel` 等。

## 工具

| 工具 | 参数 | canonical 输出 | 首个有效索引 |
|---|---|---|---|
| `quant_data_compare` | `dataType`（如 "financials"/"daily bars"） | `{ dataType, channels: [{ name, cost, covers, bestFor }] }`（覆盖优先） | — |
| `quant_data_advice` | `dataType` + `budget`（free/low/institutional）+ `purpose`（research/backtest/official） | `{ recommendations: [{ rank, name, reason }] }`（决策树排序） | — |
| `quant_series_stats` | `values: number[]` | `{ count, mean, std, min, max, median, skew, kurtosis, autocorr1, annualizedVol, totalReturnPct }` | —（取数后第一步） |
| `quant_var_backtest` | `returns` + `varSeries` + `confidence=0.95` | `{ failures, expected, lrStat, pValue, passed, periods }`（Kupiec POF 检验） | —（VaR 模型的 ground truth） |
| `quant_option` | `spot` + `strike` + `timeToMaturity` + `riskFreeRate` + `type` + `volatility`/`price` 恰一 | `{ price, impliedVolatility, delta, gamma, vega, theta, rho, … }` | —（Optiver 启发：BS 定价 + 五希腊 + IV 求解） |
| `quant_volatility` | `close: number[]` + `annualization=252` | `{ annualized, perPeriod, n, logReturns(aligned) }` | —（实现波动率；RV-vs-IV 研究入口） |
| `quant_bond` | `couponRate` + `periodsToMaturity` + `paymentsPerYear?` + `ytm`/`price` 恰一 | `{ price, yieldToMaturity, macaulayDuration, modifiedDuration, convexity, dv01, … }` | —（FICC 联动：定价/久期/凸性/DV01，教科书贴现） |
| `quant_drawdown` | `equity: number[]` | `{ underwater(aligned), maxDrawdownPct, currentDrawdownPct, periods(peak/trough/recovery/depth/duration), ongoing }` | —（回撤片段分析） |
| `quant_resample` | `candles` + `period`（week=7 bars/month=30 bars） | `{ candles }`（OHLCV 聚合，24/7 市场） | — |
| `quant_report` | strategy/metrics/risk/factor/fund（模块输出） | `{ report }`（Markdown 研究报告） | —（R&D 结论组装） |
| `quant_repo_stats` | `owner` + `repo` | `{ stars, forks, watchers, openIssues, openPullRequests, topics, latestRelease, … }`（公开 GitHub API，无凭据） | —（生态数据） |
| `quant_npm_stats` | `pkg` | `{ latest, weeklyDownloads, monthlyDownloads, description, … }`（npm registry + downloads API） | —（生态数据） |
| `quant_oss_pulse` | `stars` + `downloadsWeekly?` + `starsPrevious?` + `openIssues?` + `openPullRequests?` + `daysSinceRelease?` | `{ score(0-100), grade(A-D), components, suggestions, summary }` | —（开源影响力评分；缺失输入中性 50） |
| `quant_stress_test` | `weights` + `betas` + `assetVolsPct` + `correlation=0.6` | `{ weights, scenarioLossesPct, worstScenario, maxLossPct, portfolioVolPct, notes }` | —（崩溃/流动性/波动情景下的组合损失） |
| `quant_risk` | `returns`（小数序列）+ `benchmarkReturns?` + `confidence=0.95` | `{ var95, cvar95, downsideDeviation, maxDrawdownPct, beta, alpha, informationRatio, trackingError, periods }` | —（核心风险模块） |
| `quant_fund` | `equityCurve` + `initialCapital=1e8` + `managementFeeRate=0.02` + `performanceFeeRate=0.2` | `{ initialCapital, finalNavNet, finalAum, peakNav, peakAum, gross/netReturnPct, fees, navNet }` | —（量化对冲基金模拟：NAV 1.00 起，日管理费，20% 高水位提成） |
| `quant_metrics` | `equityCurve` + `trades?` | `{ totalReturnPct, maxDrawdownPct, sharpe, annualizedVol, calmar, sortino, winRate, profitFactor, avgPeriodReturnPct, tradeMetrics }`（必需三件：return/drawdown/sharpe） | —（METRIC_CATALOG 供 UI 选择器） |
| `quant_chart` | `kind`（candles/series/annotations）+ 匹配数据 | 结构化图表数据（dsh-chart 协议：candles+overlays+markers / 多序列 / 标注视图） | —（UI 路由数据面） |
| `quant_execute_sim` | `close` + `orders[{index, side, quantity?/valueFraction?}]` + `initialCash?` + `feeRate?` + `slippageBps?` + `latencyBars?` | `{ fills, equityCurve, finalEquity, totalReturnPct, totalFee, totalSlippageCost, tradeCount, unfilledCount, cash, position }` | —（执行框架，无实盘） |
| `quant_trading_cost` | `quantity` + `price` + `commissionRate=0.001` + `spreadBps=5` + `annualVolPct=30` + `dailyAdv?` + `participationRate=0.01` | `{ totalCostBps, commissionBps, slippageBps, impactBps, notional, notes }` | —（佣金 + 滑点 + 市场冲击） |
| `quant_trade_quality` | `fills`（来自 quant_execute_sim）+ `unfilledOrders?` + `holdingPeriodBars?` | `{ orders, fills, fillRate, totalSlippageCost, avgSlippageBps, avgHoldingBars, buys, sells, avgFillValue, notes }` | —（执行质量：sim → 实盘预期） |
| `quant_research_pipeline` | `symbol?` + `interval?` + `limit?` + `provider?` + `candles?` + strategy/fund 参数 | `{ candles, quality, stats, metrics, risk, drawdown, fund, factor, report, charts }` | —（一次调用 PDAT→PET 研究） |
| `quant_factor_evaluate` | `factorValues` + `forwardReturns`（factor[i] 预测 ret[i+1]）+ `quantiles=5` + `window=20` + `decayHorizons=5` | `{ ic, rankIc, icDecay, icir, icSeries, quantileReturns, longShort, turnover, autocorr1, n }`（alphalens 集 + RankIC/IC 衰减） | — |
| `quant_factor_neutralize` | `factorValues` + `groups?` + `styleFactors?` + `method?` | `{ values(standardized), method, groupCount, styleCount, rSquared }` | —（分组 z-score / OLS 残差中性化） |
| `quant_walk_forward` | `returns` + `features[][]` + `trainWindow` + `testWindow` + `step?` | `{ predictions(null-aligned), oosIc, oosRankIc, oosCount, windows, trainR2Mean }` | —（滚动训练 / 样本外，无未来函数） |
| `quant_rebalance_schedule` | `driftPerPeriod` + `costPerRebalance` + `maxFrequency=60` | `{ frequencies, totalCosts, bestFrequency, bestCost, costBreakdown, notes }` | —（漂移 vs 成本：最优再平衡频率） |
| `quant_parameter_sensitivity` | `baseValue` + `range=0.2` + `steps=9` + `metricValues?` | `{ paramName, values, metricValues, baseValue, robustness, bestValue, bestMetric, worstMetric, notes }` | —（网格稳健性：平台 vs 针尖） |
| `quant_linear_model` | `X(samples×features)` + `y` + `lambda?` + `predictX?` + `yTest?` | `{ intercept, weights, lambda, trainR2, n, predictions?, testR2?, testIc? }` | —（独立 OLS/Ridge 拟合与预测） |
| `quant_factor_correlation` | `factors`（等长）+ `factorNames?` + `threshold=0.7` | `{ factorNames, correlationMatrix, highCorrelationPairs, meanAbsCorrelation, effectiveFactorCount, notes }` | —（因子冗余：合成前去重） |
| `quant_factor_combine` | `factors: number[][]`（等长）+ `weights?` | `{ signal(rank 0..1), effectiveWeights, factorCount }` | —（z-score 加权 + 截面排序） |
| `quant_ic_decay` | `factor` + `returns`（等长）+ `maxHorizon=10` | `{ horizons, icByHorizon, halfLife, bestHorizon, peakIc, peakHorizon, signalType, notes }` | —（IC 衰减：信号保质期 → 再平衡频率） |
| `quant_layered_backtest` | `factor` + `returns`（time×asset 矩阵）+ `layers=5` + `horizon=5` + `feeRate=0.001` | `{ layers, topEquity, bottomEquity, longShortEquity, topReturnPct, bottomReturnPct, longShortReturnPct, rebalances, layerMeanReturnPct, notes }` | —（分层回测：因子 → 策略草图） |
| `quant_series_quality` | `values: number[]`, `jumpThreshold=0.2` | `{ count, missingCount, zOutliers, jumps, longestConstantRun, healthy }` | —（序列级质量） |
| `quant_data_annotate` | `values: number[]`, `jumpThreshold=0.2` | `{ count, annotations: [{index, label, severity, detail}], summary }` | —（点级标注，致敬 Scale AI） |
| `quant_data_quality` | `candles`（quant_market_fetch 输出） | `{ count, highBelowLow, nonPositive, timeNotIncreasing, timeGaps, extremeMoves, healthy }` | —（分析前体检） |
| `quant_deflated_sharpe` | `observedSharpe` + `numPeriods` + `numTrials=1` + `skewness?` + `kurtosis?` | `{ observedSharpe, minSignificantSharpe, deflatedSharpe, significant, pValue, notes }` | —（Bailey & López de Prado 过拟合调整 Sharpe） |
| `quant_data_pit` | `values: (number\|null)[]` + `channels?` | `{ healthScore, pit{pass, lookAheadIndices, notes}, survivorship{continuous, gaps, tailTruncated}, channels[] }` | —（AI-infra 质量：point-in-time / survivorship / 渠道可靠性） |
| `quant_channel_guide` | `channel`（如 "akshare"）+ `check?` + `hasCredentials?` | `{ channel, displayName, steps[], prerequisites[], example, fallback, readiness? }` | —（agent-ready 渠道接入指南 + 就绪检查） |
| `quant_data_guide` | `query`（渠道名/数据类型，如 "tushare"/"financials"）或 `channel`（精确名） | `{ query, results: [{ name, url, cost, dataTypes, setup, tutorialUrls, bestFor, … }] }` | —（内建 15 渠道数据知识库：A股/美股/债券 + dsh 生态数据插件） |
| `quant_market_fetch` | `symbol: string`（如 BTCUSDT / sh600000 / AAPL）, `interval: 1m…1M`, `limit: 1-1000`, `provider: binance/okx/bybit/sina/tencent/yahoo` | `{ symbol, interval, provider, candles: [{openTime, open, high, low, close, volume}] }` | — |
| `quant_sma` | `values: number[]`, `window: integer` | `{ values: (number\|null)[], window }` | 索引 `window-1` |
| `quant_ema` | `values: number[]`, `window: integer` | `{ values: (number\|null)[], window }` | 索引 `window-1`（seed = 首窗均值，alpha = 2/(w+1)） |
| `quant_rsi` | `values: number[]`, `window: integer = 14` | `{ values: (number\|null)[], window }` | 索引 `window`（Wilder 平滑） |
| `quant_macd` | `values: number[]`, `fast=12`, `slow=26`, `signal=9` | `{ macd, signal, histogram }`（等长） | macd: `slow-1`; signal/histogram: `slow+signal-2` |
| `quant_bollinger` | `values: number[]`, `window=20`, `multiplier=2` | `{ upper, middle, lower, window, multiplier }` | 索引 `window-1`（总体 std） |
| `quant_atr` | `high/low/close: number[]`, `window=14` | `{ values: (number\|null)[], window }` | 索引 `window`（Wilder 平滑） |
| `quant_kdj` | `high/low/close: number[]`, `window=9` | `{ k, d, j }`（等长） | 索引 `window-1`（RSV 法，K/D 种子 50） |
| `quant_williams_r` | `high/low/close: number[]`, `window=14` | `{ values: (number\|null)[], window }` | 索引 `window-1`（范围 -100..0） |
| `quant_cci` | `high/low/close: number[]`, `window=20` | `{ values: (number\|null)[], window }` | 索引 `window-1`（±100 超买/超卖） |
| `quant_obv` | `close/volume: number[]` | `{ values: number[] }` | 处处（首值 0，无 null） |
| `quant_adx` | `high/low/close: number[]`, `window=14` | `{ adx, plusDi, minusDi, window }` | ±DI: 索引 `window`; ADX: 索引 `2*window-1` |
| `quant_roc` | `values: number[]`, `window=12` | `{ values: (number\|null)[], window }` | 索引 `window` |
| `quant_backtest` | `close: number[]`, `fast=10`, `slow=30`, `feeRate=0.001`, `stopLoss?`, `takeProfit?` | `{ totalReturnPct, maxDrawdownPct, sharpe, position, equityCurve, trades(with exitReason) }` | 首笔交易在首个确认交叉后一根 bar |
| `quant_backtest_bollinger` | `close: number[]`, `window=20`, `multiplier=2`, `feeRate=0.001`, `stopLoss?`, `takeProfit?` | 同上（上轨突破买，中轨下穿卖） | 首个确认突破后一根 bar |
| `quant_backtest_rsi` | `close: number[]`, `rsiWindow=14`, `buyBelow=30`, `sellAbove=70`, `feeRate=0.001`, `stopLoss?`, `takeProfit?` | 同上（RSI 上穿 buyBelow 买，下穿 sellAbove 卖） | 首个确认信号后一根 bar |
| `quant_backtest_portfolio` | `assets: [{name, close}]`, `weights?`, `rebalanceEvery?`, `feeRate=0.001` | `{ totalReturnPct, maxDrawdownPct, sharpe, equityCurve, assetNames, finalWeights, rebalances }` | —（多资产组合） |
| `quant_portfolio_optimize` | `returns`（time×asset 矩阵）+ `method=maxSharpe\|minVar\|riskParity` + `iterations?` | `{ method, weights, annualReturnPct, annualVolPct, sharpe, assetSharpe, concentration }` | —（权重优化器；结果喂 quant_backtest_portfolio） |
| `quant_attribution` | `returns`（time×asset）+ `weights`（和 1）+ `factorExposures?` [time][asset][factor] | `{ totalReturnPct, assetContributionsPct, assetContribShares, factorContributionsPct, residualPct, factorR2, notes }` | —（组合归因：收益从何而来） |
| `quant_backtest_grid` | `close: number[]`, `fastMin=3`, `fastMax=10`, `slowMin=10`, `slowMax=30`, `feeRate=0.001` | `{ results(sorted by return desc), best, fastRange, slowRange, feeRate }` | —（网格搜索；跳过 fast >= slow） |

### 典型链（模型视角）

```
quant_market_fetch(symbol: BTCUSDT, interval: 1d, limit: 100)
  → take close → quant_sma / quant_ema / quant_rsi / quant_macd / … → quant_backtest
```

已实测：真实 Binance 日线 → 指标 → 回测（fast 5 / slow 20）端到端。

### 回测契约

- 双 MA 交叉：fast SMA 上穿 slow SMA 全仓买，下穿清仓；
  信号在 bar `i` 确认，在 bar `i+1` 收盘成交
  （**无未来函数**）。
- 费用按名义双边收取（`feeRate` 每边）。
- 未平尾仓：最后一笔交易的 `exitIndex/exitPrice/returnPct` 为 `null`。
- `position` 与 `equityCurve` 与输入等长；净值归一（从 1 起）；
  Sharpe 按日频年化（√365）。

## 对齐约定

- 所有输出与输入**等长**；前置无窗位置为
  `null`——模型按索引对齐，无需填充。
- 空序列或 `window > 序列长度` 是**合法结果**（全 `null`），
  不是错误。
- 非有限数（NaN/Infinity）在注册表的无损 JSON
  参数快照层（模型的 JSON 边界）被拒绝，绝不到达 `execute`。
- 约束（window ≥ 1 整数、macd fast < slow、atr 数组等长、
  multiplier > 0）在 `execute` 手检；抛出的错误经注册表
  成为 `isError` 结果。

## 契约（defineTool）

- 参数用统一 schema DSL，由 `defineTool` 在 `execute` 前校验
  （类型 / 必需 / 整数）。
- `execute` 只返回 canonical JSON 值；`output.render` 产出
  面向模型的散文。
- 每个工具 `isConcurrencySafe: true`——纯函数，无共享状态，无副
  作用，可并行调度。
- 注册是可逆 effect：`ctx.tools.register` 返回 disposer；
  fiber dispose 取消注册。

## 模型体验

### 模型看到什么

每个工具的 name/description/JSON schema 注入 system-prompt 组装
（`ctx.systemPrompt.tools()`）。描述陈述对齐规则（哪些头部
位置为 null），模型绝不猜测。

### Token 影响

每个工具花费一个固定 schema 块；调用结果按渲染内容计费。
`null` 对齐设计避免模型重复填充请求。

### KV cache 影响

schema 前缀稳定（工具集与顺序不变即复用）；
结果追加在可复用前缀之后。

## 发布历史（NEWS）

| 版本 | 日期 | 说明 |
|---|---|---|
| 0.91.0 | 2026-09-11 | QRT Deep 模式全量尽调——九段重写（AUM 链到 $50bn、2025 旗舰 +30%、QFII+WFOE 非 QDLP、Dao 自 2022-11 累计 98%、移除 Jaillon 前提），5 份研究档案 |
| 0.90.0 | 2026-08-23 | HIGHFLYER_SPECIAL——双引擎之王（量化养 AGI、DeepSeek $45B、文锋全球 AI 首富），共 50 报告 |
| 0.89.0 | 2026-08-23 | UBIQUANT_SPECIAL——中国 AI 转型深挖（WorldQuant 血统、IQuest-Coder 40B 开源、封盘范式），共 49 报告 |
| 0.88.0 | 2026-08-22 | quant_trading_cost + quant_rebalance_schedule——成本网关 + 漂移/成本优化器（59 工具，215 单测） |
| 0.87.0 | 2026-08-22 | 验证工具 ×4——factor_correlation / deflated_sharpe / stress_test / parameter_sensitivity（57 工具，210 单测） |
| 0.86.0 | 2026-08-22 | 桥接 ×3——quant_layered_backtest / quant_trade_quality / quant_attribution（53 工具，200 单测） |
| 0.85.0 | 2026-08-22 | quant_ic_decay + quant_portfolio_optimize（50 工具，193 单测） |
| 0.84.0 | 2026-08-22 | AI-infra 数据模块 ×4——quant_data_pit / quant_channel_guide / CLI 质量 / 链循环（48 工具，186 单测） |
| 0.83.0 | 2026-08-22 | quant_factor_neutralize 修复 + 5 基线（46 工具，179 单测） |
| 0.82.0 | 2026-08-22 | TYO_QUANT——东京日元利率中心普查（~9 家、$30M 人才战、Capula 重镇），共 48 报告 |
| 0.81.0 | 2026-08-20 | CHI_QUANT——芝加哥做市城市普查（~14 家、交易所基因、UChicago 管道、Citadel 离城），共 47 报告 |
| 0.80.0 | 2026-08-20 | QUANT_PEOPLE_CN + QUANT_PEOPLE_GLOBAL——101 期量化从业人数估算（CN ~30-50k、四城 ~25-38k、全球 ~80-120k），共 46 报告 |
| 0.79.0 | 2026-08-20 | QUANT_WORLD_MAP——100 期特刊：全球量化世界地图（五城轴心、九路径、人才树、四城普查综合），共 44 报告 |
| 0.78.0 | 2026-08-20 | NYC_FOREIGN_QUANT——纽约对冲基金宇宙普查（~28 家、12 总部、康州郊区暗核、NY-LDN 双子），共 43 报告 |
| 0.77.0 | 2026-08-20 | LDN_FOREIGN_QUANT——伦敦全球量化枢纽普查（~30 家、12 总部、四城对照），共 42 报告 |
| 0.76.0 | 2026-08-20 | SG_FOREIGN_QUANT——新加坡外资量化普查（~20 家、加密/做市/家办边缘、HK 双子对照），共 41 报告 |
| 0.75.0 | 2026-08-20 | HK_FOREIGN_QUANT——香港外资量化普查（~26 家、5 类、hub-vs-分支、2025-26 扩张潮），共 40 报告 |
| 0.74.0 | 2026-08-20 | QRT_SPECIAL——数据之王深挖（瑞信 MBO、10 年 $42B、Dao 中国 10×/98%），共 39 报告 |
| 0.73.0 | 2026-08-20 | TWOSIGMA_SPECIAL——ML 先驱深挖（DE Shaw 分蘖旗舰、数据先行、双创始人治理危机），共 38 报告 |
| 0.72.0 | 2026-08-20 | DESHAW_SPECIAL——摇篮之王深挖（计算金融起源、DE Shaw Mafia、Anton 超算），共 37 报告 |
| 0.71.0 | 2026-08-20 | RENAISSANCE_SPECIAL——黑箱之王深挖（Simons 三次转身、Medallion 66%/30 年、$100B+ 利润），共 36 报告 |
| 0.70.0 | 2026-08-20 | WORLDQUANT_SPECIAL——alpha 工厂深挖（BRAIN 众包、1 亿 alpha、IQC、101 Alphas），共 35 报告 |
| 0.69.0 | 2026-08-20 | SIG_SPECIAL——扑克母体深挖（概率 OS、字节 15,000×、人才树根），共 34 报告 |
| 0.68.0 | 2026-08-20 | CITADEL_SPECIAL——规模之王深挖（双引擎基金+做市、$16B 峰值年、迈阿密总部），共 33 报告 |
| 0.67.0 | 2026-08-19 | XTX_SPECIAL——人均产值之王深挖（£14M/人、六秘密），共 32 报告 |
| 0.66.0 | 2026-08-19 | SHOWDOWN_CN_GLOBAL——六维中外对决（+ 透明度倒挂），共 31 报告 |
| 0.65.0 | 2026-08-19 | LISTED_QUANT——上市量化普查（Virtu/Flow/Man + Knight 死亡链），共 30 报告 |
| 0.64.0 | 2026-08-19 | CAPITAL_MODEL——外资资本结构普查（自营/募资/混合），共 29 报告 |
| 0.63.0 | 2026-08-19 | POD_PLATFORM——pod 平台制封顶（5 角度 + dsh 同构），共 28 报告 |
| 0.62.0 | 2026-08-19 | BALYASNY_SPECIAL——第六家深挖（Schonfeld 血统 + 2018 腰斩 + 重建），共 27 报告 |
| 0.61.0 | 2026-08-19 | MILLENNIUM_SPECIAL——第五家深挖（pod 联邦 + 中国人才根），共 26 报告 |
| 0.60.0 | 2026-08-19 | POINT72_SPECIAL——第四家深挖（SAC 重生 + Cubist + 14 办公室），共 25 报告 |
| 0.59.0 | 2026-08-19 | OPTIVER_SPECIAL——第三家深挖（荷兰名 + Ready Trader Go + 工具血统），共 24 报告 |
| 0.58.0 | 2026-08-19 | JANE_STREET_SPECIAL——第二家深挖（SIG 三人组 + OCaml 文化），共 23 报告 |
| 0.57.0 | 2026-08-19 | IMC_SPECIAL——首家深挖特刊（办公室编年史 + Prosperity），共 22 报告 |
| 0.56.0 | 2026-08-19 | QUANT_VENDORS_CN——中国卖水卖铲层（卡方/RQAlpha/jqdatasdk），共 21 报告 |
| 0.55.0 | 2026-08-19 | FOREIGN_CN_MAP_V2——全核定外资中国地图（7 PFM、2024-2026 第二波），共 20 报告 |
| 0.54.0 | 2026-08-19 | 上海引力 + 外资中国地图——SHANGHAI_GRAVITY + FOREIGN_CN_MAP，共 19 报告 |
| 0.53.0 | 2026-08-19 | 量化地图 ×2——QUANT_MAP_CN + QUANT_MAP_GLOBAL（城市视角），共 17 报告 |
| 0.52.0 | 2026-08-19 | 办公室地图 ×2——OFFICE_CN + OFFICE_GLOBAL，共 15 报告 |
| 0.51.0 | 2026-08-19 | 特色百科 ×2——SIGNATURES_CN + SIGNATURES_GLOBAL，共 13 报告 |
| 0.50.0 | 2026-08-19 | 年龄编年史 ×2——AGE_CN（2004-2022）+ AGE_GLOBAL（1783-2018），共 11 报告 |
| 0.49.0 | 2026-08-19 | D 梯队研究报告 ×4——REGULATION / TALENT_MAP / STAR_PRODUCTS / QUANT_AI（共 9 报告） |
| 0.48.0 | 2026-08-19 | 5 跨境档案——腾胜/英仕曼/元胜/GSR/Eisler（94 家） |
| 0.47.0 | 2026-08-19 | 8 中国 Lite 档案——凯丰/泓湖/白鹭/卓识/涵德/念空/蒙玺/信弘（89 家） |
| 0.46.0 | 2026-08-19 | 7 中国 Lite 档案——申毅/嘉石/礼一/博道/尊嘉/千宜/平方和（81 家） |
| 0.45.0 | 2026-08-19 | 3 中国 Lite 档案——天演/艾方/茂源（74 家） |
| 0.44.0 | 2026-08-19 | 10 中国 Lite 档案——致诚/千象/黑翼/因诺/龙旗/聚宽/进化论/思勰/桥水中国/倍漾（71 家） |
| 0.43.0 | 2026-08-19 | 金牛特刊——12 年量化获奖者（2014-2025）+ 档案交叉分析 |
| 0.42.0 | 2026-08-19 | 5 Lite 档案——宏锡/鸣石/稳博/洛书/磐松（61 家）+ 成立日期回填 |
| 0.41.0 | 2026-08-19 | 双模式 DD（Deep/Lite）+ 3 Lite 档案——超量子/衍盛/半鞅（56 家） |
| 0.40.0 | 2026-08-19 | DD 标准 v1 + 中国批 1 重尽调（九段格式、待核清单） |
| 0.39.0 | 2026-08-19 | 中国批 2——知行通达/诚奇/锐天/宽德/灵均/孝庸（53 家，WorldQuant 血统） |
| 0.38.0 | 2026-08-17 | 银行/券商血统报告——13 家、两波、三代 |
| 0.37.0 | 2026-08-17 | 中国批 1——幻方/九坤/明汯/衍复/世纪前沿（47 家） |
| 0.36.3 | 2026-08-17 | AGENTS.md 参与循环——完整愿景 + ask-your-human CTA |
| 0.36.2 | 2026-08-17 | AGENTS.md + CLAUDE.md agent 上手 |
| 0.36.1 | 2026-08-17 | 五槽闭环案例 + 10 可供给候选 |
| 0.36.0 | 2026-08-17 | plugin/ 五槽外部插件库（22 repo & MCP） |
| 0.35.2 | 2026-08-17 | 品牌线 🐳 Dsh-Quant — The Everything-Plugin Quant OS |
| 0.35.1 | 2026-08-17 | 完整英文 README |
| 0.35.0 | 2026-08-17 | 核心 UX：PDAT→PET 上手（BTC 示例）+ mcp/AGENT_GUIDE |
| 0.34.0 | 2026-08-17 | 量化血统报告（五母体） |
| 0.33.0 | 2026-08-17 | 宏观传奇批（42 家）+ 首份数据分析报告 |
| 0.32.0 | 2026-08-17 | 系统化欧洲批（37 家） |
| 0.31.0 | 2026-08-17 | 做市 & 加密批含 Alameda 失败案例（32 家） |
| 0.30.0 | 2026-08-17 | QRT/Capula/Winton/DRW/Tower 批（27 家） |
| 0.29.0 | 2026-08-17 | SIG + 量化编年史时间线（22 家） |
| 0.28.0 | 2026-08-17 | Balyasny/IMC/XTX/Five Rings + DE Shaw 增强（21 家） |
| 0.27.0 | 2026-08-17 | Man Group/AQR/GSA/Bridgewater 批（17 家） |
| 0.26.0 | 2026-08-17 | Two Sigma/Virtu/DE Shaw/Renaissance 批（13 家） |
| 0.25.0 | 2026-08-17 | HRT/Point72/Squarepoint 批（9 家） |
| 0.24.0 | 2026-08-17 | Millennium/WorldQuant/Jump 批（6 家） |
| 0.23.0 | 2026-08-17 | quant-history + quant-repo 栏目（Citadel/Optiver/Jane Street） |
| 0.22.0 | 2026-08-17 | 期权 & 波动率板（Optiver 启发） |
| 0.21.0 | 2026-08-17 | FICC 联动：quant_bond + 债券数据渠道 |
| 0.20.0 | 2026-08-16 | yahoo 美股/全球 K线 + 13 渠道指南 + researchMultiAsset |
| 0.19.0 | 2026-08-16 | quant_linear_model + docs/ML_GUIDE + ml-workflow demo |
| 0.18.0 | 2026-08-16 | 链补全：A股 K线、RankIC/IC 衰减、中性化、walk-forward、回撤、执行 sim、pipeline |
| 0.17.0 | 2026-08-16 | dsh-community 域：quant_repo_stats / quant_npm_stats / quant_oss_pulse |
| 0.16.0 | 2026-08-16 | 域驱动布局 ↔ PDAT/PAAT/PCPT/PRT/PET + 交易所回退链 |
| 0.15.0 | 2026-08-16 | Kupiec VaR 回测 + resample + report；100 单测里程碑 |
| 0.14.0 | 2026-08-16 | quant_risk（VaR/CVaR/Beta/Alpha/IR/TE） |
| 0.13.0 | 2026-08-16 | quant_fund（1e8 资本、NAV 1.00、HWM 20% 费）+ UI 基金卡 |
| 0.12.0 | 2026-08-16 | quant_metrics（9+ 指标）+ Jane Street 风 UI demo |
| 0.11.0 | 2026-08-16 | quant_chart（dsh-chart 协议） |
| 0.10.0 | 2026-08-16 | quant_factor_evaluate / combine（alphalens 方法论） |
| 0.9.0 | 2026-08-16 | 序列统计 + 数据质量 + 标注（致敬 Scale AI） |
| 0.8.0 | 2026-08-16 | 渠道对比 + 决策树建议 |
| 0.7.0 | 2026-08-16 | mcp/tools.json + 纯函数重导出 + docs |
| 0.6.0 | 2026-08-16 | 数据渠道指南（8 A股渠道）+ 更名 dsh-quant |
| 0.5.0 | 2026-08-16 | 多交易所源（OKX / Bybit） |
| 0.4.0 | 2026-08-16 | 多资产组合回测（周期再平衡） |
| 0.3.0 | 2026-08-16 | 策略族（布林突破 / RSI 反转）+ 止损/止盈 |
| 0.2.0 | 2026-08-16 | +6 指标（KDJ / W%R / CCI / OBV / ADX / ROC） |
| 0.1.0 | 2026-08-16 | 发布：行情 + 6 指标 + MA 回测/网格 + CI/自动发布 |

完整记录：[NEWS.md](NEWS.md) 与 [CHANGELOG.md](CHANGELOG.md)。

## 已知限制 & 路线图

- **市场覆盖加密优先**：Binance / OKX / Bybit 公开 API（自动
  回退），无凭据；A股经渠道知识库（akshare
  等作为未来 provider）。
- **回测是内建策略族**：双 MA / 布林突破 / RSI
  反转 / 组合再平衡 / 网格搜索；自定义策略回调是
  未来路线。
- **presentCall/presentResult 未定制**：指标结果无文件 /
  终端 / diff 语义；UI 回退通用卡。
- **行情工具需网络**：实测案例在 verify.ts；离线指标 /
  回测案例不受影响。

## 域布局（PDAT→PET 管线映射）

```
src/dsh-data/       data (PDAT): 3 exchanges, 15 channels, quality/annotation, resample
src/dsh-alpha/      alpha (PAAT): 12 indicators + factor eval/combine (alphalens methodology)
src/dsh-ml/         portfolio (PCPT): strategy backtests + portfolio + metric catalog
src/dsh-risk/       risk (PRT): VaR/CVaR/Beta/Alpha/IR + Kupiec test + options + bonds
src/dsh-execution/  delivery (PET): chart data plane, fund sim, research report (no live trading)
src/dsh-community/  ecosystem (unique to the open side): GitHub/npm data + influence pulse
```

**边界**：数据与结论留在内部；工具与方法交付到
dsh-quant——无 alpha、无生产策略、无实盘工程，但有
框架、指标、因子评价、UI 与 demo。见置顶 [Issue #9](https://github.com/pengpengyi92/dsh-quant/issues/9)。

## 快速开始（fork/pull 后）

```sh
npm ci && npm run build && npm test    # offline full tests (215 unit + 4 Loader)
npm run test:verify                    # live market integration (needs network)
npm run gen:tools                      # regenerate mcp/tools.json
```

## 构建 & 使用

```sh
# build lib/ (tsc, NodeNext ESM; ships .js + .d.ts)
cd quant-indicators && tsc -p tsconfig.json

# use in dsh: add one line to cordis.yml
# - name: 'dsh-quant'
# (the Loader resolves the package exports → lib/index.js from node_modules)
```

## 验证

```sh
# pure-function numeric correctness + market parsing + backtests (215 cases, node:test, zero deps)
cd deepseek-harness && pnpm exec tsx --test ../quant-indicators/tests/*.spec.ts

# REAL-composition: cordis.yml booted through the real Loader (registration visible / pipeline / isError / HMR-safety)
cd deepseek-harness && pnpm exec tsx --test ../quant-indicators/tests/loader-composition.spec.ts

# harness integration (schemas → execution pipeline → isError → live fetch→indicators→backtest end-to-end)
cd deepseek-harness && pnpm exec tsx ../quant-indicators/verify.ts

# consumer simulation: built lib loaded through real node_modules resolution (simulates post-install)
cd deepseek-harness && pnpm exec tsx ../quant-indicators/consumer-test/boot.ts
```

## ⭐ 支持

如果 dsh-quant 助力你的研究，一个 ⭐ 让项目被更多 dsh 用户看见。

<p align="center"><img src="demos/whale-trading.png" alt="dsh whale trading on a holographic screen" width="420" /></p>

这只鲸鱼代表 DeepSeek Harness（dsh）——在它的全息屏上交易 🐋

欢迎 Issue / PR / discussion；在
[Discussion #10](https://github.com/pengpengyi92/dsh-quant/discussions/10) 分享你的域视角。🐋

生态基础设施：[quant 生态目录](docs/QUANT_ECOSYSTEM.md) ·
[生态 playbook](docs/ECOSYSTEM_PLAYBOOK.md) · [生态地图 Discussion #11](https://github.com/pengpengyi92/dsh-quant/discussions/11)

研究栏目：[quant-history（机构档案）](quant-history/) · [quant-repo（开源专刊）](quant-repo/)

插件库（五槽 × 外部 repo & MCP）：[plugin/](plugin/)

---

## 🤝 贡献 & 维护

- **想加插件 / 数据源 / 学习材料？** → [Issue #109（插件征集）](https://github.com/pengpengyi92/dsh-quant/issues/109) — data / risk / execution 插件、ML-DL & alpha 学习资源都欢迎
- **提 bug / feature / help-wanted issue？** → [ISSUE_GUIDE.md](ISSUE_GUIDE.md)（agent 友好规则）
- **发 PR？** → [CONTRIBUTING.md](CONTRIBUTING.md)（开发循环 + 设计契约）
- **维护者视角（我们如何评审 & 合并）：** [MAINTAINING.md](MAINTAINING.md)

每个 issue 都是未来的 PR；每个贡献者都是未来的维护者。我们快速评审、快速合并小 PR——署名进 release note + 作者区。🐳

---

## 👤 关于作者

**Pengyi Peng** — 数学与量化研究背景的 AI-native 构建者，
把本项目作为开放研究沙盒构建。

- **WorldQuant MAPC 2024 · 全球 11 / 850 · 英国 1** — [官方 Credly 徽章](https://www.credly.com/badges/058c73fd-7e31-4eb8-9246-5f068d39ec41)
- **WorldQuant IQC 2024 · 全球 232 / 34,142 · 英国 5**（决赛选手）
- dsh-quant：59 工具 · 6 域 · 215 单测 · 110+ 自动发布
- 量化行业研究：95 机构档案 + 53 研究报告（在 `quant-history/`）
- [GitHub](https://github.com/pengpengyi92) · [LinkedIn](https://www.linkedin.com/in/pengyi-peng-625511253/)

*方法公开，机密内部——作者的研究公开，策略不公开。* 🐳
