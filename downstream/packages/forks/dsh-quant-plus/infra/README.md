# dsh-quant-infra — quant infrastructure development kit

English | [中文](README.zh.md)

> The **infrastructure skeleton** derived from dsh-quant (Everything-Plugin Quant OS) — data + trading dual modules + OMS order lifecycle.
> Design: `PRDT/knowledge/ai/dsh-quant-infra-design-2026-09.md`

## One-liner

**The "operating system" of a quant system**: how data enters (data), how orders flow (OMS/lifecycle), how trading runs (trading) — upper-layer strategies only own signals, not infrastructure.

## Structure

```
infra/
├── oms/           # ⭐ OMS 订单生命周期（核心新能力）
│   ├── lifecycle.ts  # 订单状态机 + 审计事件（NEW→VALIDATED→PENDING→FILLED...）
│   ├── broker.ts     # Broker 抽象（SimBroker 模拟，实盘 adapter 由外部实现）
│   └── lifecycle.test.ts  # 16 测试全过（合法/非法流转/部分成交/撤单竞态/撤单路由/审计）
├── data/          # 数据模块
│   └── market.ts     # 行情/历史接口 + 归一化（秒→毫秒）+ 质量检查 + 重采样
├── trading/       # 交易模块（策略信号 → 风控门 → OMS）
│   ├── strategy.ts   # 策略接口（onBar/onTick → Signal）+ 信号→订单草稿
│   ├── risk.ts       # 风控门（maxNotional/maxExposure/VaR 约束 → VALIDATED/REJECTED）
│   └── trading.test.ts  # 18 测试全过（信号草稿/风控/全链路/复用 dsh-risk 数学）
└── index.ts        # 统一入口（barrel）
```

**Signal flow (closed loop)**: `onBar/onTick → Signal → signalToOrder() → Order(NEW) → risk gate (VALIDATED/REJECTED) → broker.submit (PENDING→FILLED)`

## OMS order lifecycle (core)

```
NEW → VALIDATED → PENDING → PARTIALLY_FILLED → FILLED
      ↓            ↓            ↓
   REJECTED    PENDING_CANCEL  PENDING_CANCEL → CANCELLED
```

- **Irreversible state machine**: illegal transitions throw (error prevention)
- **Audit events**: every step {ts, from, to, reason} — the whole lifecycle is replayable (sincerity)
- **Cancel race**: PENDING_CANCEL → FILLED is allowed (it may already have filled)

## Design principles

1. Pure-function core (zero-dependency testable)
2. Irreversible state machine (error prevention)
3. Pluggable Broker (sim → paper → live only swaps the adapter — the POKX boundary philosophy)
4. Audit trail (a lifecycle event per step)
5. Upper-layer strategy agnostic

## Running tests

```bash
node --experimental-strip-types infra/oms/lifecycle.test.ts      # 16 通过 / 0 失败
node --experimental-strip-types infra/trading/trading.test.ts    # 18 通过 / 0 失败
# 合计 34 测试全绿（node >= 22.6 原生 TS 类型剥离，零依赖）
```

## Risk gate (trading/risk)

- Pre-order gate: all rules pass → `VALIDATED`; any rejection → `REJECTED` (audit trail `risk:<rule>:<reason>`)
- Built-in rules: `sanityRule` / `maxNotionalRule` / `maxExposureRule` / `varNotionalRule`
- **Reuses dsh-quant dsh-risk**: the VaR constraint's `var95` is computed by `riskMetrics(returns).var95` and fed in — verified math reuse on the caller side; infra stays zero-dependency

## Relations
- Parent project: dsh-quant (alpha/combo on the upper layer)
- Consumers: PMMT/PTFT (PMMT's paper_trader can attach to the OMS)
- Philosophy: the P-Research Eval main line (audit = eval trail) · the POKX boundary (no live trading)
