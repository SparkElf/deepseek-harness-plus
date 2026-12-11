# Agent Note: 移动桥隧道存活：pong 期限与权威离线宣告立即重注册

Status: implemented

[English](2026-12-11-mobile-bridge-tunnel-liveness.md) | 中文

## Problem

2026-12-11 巡检窗口内，宿主机出口/DNS 瞬断把桌面→中继的 WebSocket 置于半开状态。中继的 150s 空闲期限摘除了该桥并发出 close(4002)，但 close 帧始终没有到达桌面，桌面 socket 仍读作 OPEN。桌面心跳只发协议 ping、不校验 pong，因此没有任何机制发现这条死隧道。出口恢复后，配对换新收到中继的 401 `{"error":"bridge is offline"}`——票据校验通过，但注册表已无活 socket——却把它当普通失败处理：每 5s 重试直到票据过期（≤5min）才强制重连。约 150s 的中继侧摘除被放大成数分钟的功能离线（推送与手机访问不可用）。[移动 P1](../feature/2026-12-11-mobile-p1-bridge-experience.zh.md) 交付的可配置桌面心跳拥有 ping 节奏；这两条存活规则当时都不存在。

## Decision

两条存活规则都在 `@sparkelf/dsh-mobile-bridge` 插件内；中继协议、中继配置与宿主代理设置均未改动。

- 心跳记录最近一次协议 pong（`lastPongAt`），每个 ping tick 检查：超过 `2 × (heartbeatMs + heartbeatJitterMs)`（默认 30s+5s 即 70s）仍无 pong 即 terminate。下一跳的延迟被封顶到期限余量，因此静默隧道恰在期限时刻被判定；健康隧道的 pong 在一个间隔内即回，封顶从不生效，ping 节奏不变。`terminate()` 走既有 close 处理器，`autoReconnect` 在其 5s 延迟后重新注册。
- `rotatePairing` 只把中继的 401 `bridge is offline` 正文识别为隧道已不存在的权威宣告：置 `reconnectImmediately` 并关闭 socket，立即重新注册。其余一切换新失败——网络错误、其他 401 正文如 `invalid pairing refresh token`——保持 5s 重试节奏与票据过期兜底。

## Alternatives considered

**只依赖票据过期兜底。** 否决：兜底作为最后手段是正确的，但它把一个权威且可立即行动的信号变成 ≤5min 的可避免离线。

**每次 ping 重置的布尔 isAlive 标志（ws 库示例模式）。** 否决：标志形态把检测绑在 ping 节奏上，无法陈述一个独立于抖动取值的期限；pong 时间戳显式陈述 `2 × (heartbeatMs + heartbeatJitterMs)` 期限，并每个 tick 现读 Config。

**对任何 rotate 401 都重连。** 否决：401 还携带 `invalid pairing refresh token`，那是票据问题而非隧道问题；在那里重连会丢弃活隧道并让注册来回抖动。只有精确的 `bridge is offline` 正文才是中继的注册表宣告。

**缩短中继空闲超时或增加中继侧探测。** 否决：中继的 150s 期限与 close(4002) 是正确的协议行为；缺口在桌面无法观测死隧道，修复留在插件内。

## Consequences

半开检测从分钟级（TCP 重传超时或票据过期）收缩到默认 70s 期限，权威离线宣告立即重新注册。健康隧道保持原有 ping 节奏。包版本为 0.2.24；部署到达走正规发布批（mirror 构建、pin 守卫、switch、单次重启）。

## Testing

`tests/reconnect.spec.ts` 在 cordis Context 中对真实中继启动插件，并在真实边界注入两个信号：一次性 fetch 拦截以精确的 401 offline 正文应答 rotate，同时手机配对触发换新；静默中继完成 WebSocket 握手后不再应答任何帧。套件断言立即重新注册（在低于 5s 重试节奏的窗口内出现新配对码、rotate 恰好一次）、在 pong 期限时刻或之后无 close 帧的 terminate、以及经 5s autoReconnect 延迟的重新注册。两条用例对修复前源码均失败（负对照）。
