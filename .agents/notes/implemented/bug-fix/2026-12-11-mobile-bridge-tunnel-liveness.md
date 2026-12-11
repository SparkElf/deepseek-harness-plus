# Agent Note: Mobile bridge tunnel liveness: pong deadline and authoritative offline re-registration

Status: implemented

English | [中文](2026-12-11-mobile-bridge-tunnel-liveness.zh.md)

## Problem

A transient host egress/DNS outage left the desktop→relay WebSocket half-open during the 2026-12-11 patrol window. The relay's 150s idle deadline removed the bridge and sent close(4002), but the close frame never reached the desktop, whose socket still read OPEN. The desktop heartbeat sent protocol pings without checking pongs, so nothing detected the dead tunnel. After egress recovered, pairing rotation received the relay's 401 `{"error":"bridge is offline"}` — the ticket verified, but the registry held no live socket — and treated it as an ordinary failure: 5s retries until the ticket expired (≤5min), then a forced reconnect. The ~150s relay-side removal became minutes of functional offline (push and phone access unavailable). The configurable desktop heartbeat shipped with [mobile P1](../feature/2026-12-11-mobile-p1-bridge-experience.md) owns the ping cadence; neither liveness rule existed.

## Decision

Two liveness rules live inside `@sparkelf/dsh-mobile-bridge`; the relay protocol, its configuration, and host proxy settings are untouched.

- The heartbeat records the last protocol pong (`lastPongAt`) and, at each ping tick, terminates the socket when no pong has arrived for more than `2 × (heartbeatMs + heartbeatJitterMs)` — 70s at the 30s+5s defaults. The next tick is capped at the remaining deadline, so a silent tunnel is judged at the deadline itself; a healthy tunnel's pong arrives within one interval, the cap never binds, and the ping cadence is unchanged. `terminate()` flows through the existing close handler, and `autoReconnect` re-registers after its 5s delay.
- `rotatePairing` recognizes exactly the relay's 401 `bridge is offline` body as the authoritative statement that the tunnel is gone: it sets `reconnectImmediately` and closes the socket, re-registering at once. Every other rotation failure — network errors, other 401 bodies such as `invalid pairing refresh token` — keeps the 5s retry schedule and the ticket-expiry fallback.

## Alternatives considered

**Rely on the ticket-expiry fallback alone.** Rejected: the fallback is correct as a last resort, but it turns an authoritative, immediately actionable signal into ≤5min of avoidable offline.

**A boolean isAlive flag reset on each ping (the ws library's example pattern).** Rejected: the flag form ties detection to the ping cadence and cannot state a deadline independent of the jitter draw; the pong timestamp states the `2 × (heartbeatMs + heartbeatJitterMs)` deadline explicitly and reads Config live each tick.

**Reconnect on any rotate 401.** Rejected: 401 also carries `invalid pairing refresh token`, a ticket problem rather than a tunnel problem; reconnecting there would discard a live tunnel and churn registrations. Only the exact `bridge is offline` body is the relay's registry statement.

**Shorten the relay idle timeout or add relay-side probes.** Rejected: the relay's 150s deadline and close(4002) are correct protocol behavior; the gap was the desktop's inability to observe a dead tunnel, and the fix stays inside the plugin.

## Consequences

Half-open detection shrinks from minutes (TCP retransmission timeout or ticket expiry) to the 70s default deadline, and an authoritative offline declaration re-registers immediately. Healthy tunnels keep their exact ping cadence. The package version is 0.2.24; deployment arrival follows the regular release batch (mirror build, pin guard, switch, single restart).

## Testing

`tests/reconnect.spec.ts` boots the plugin in a cordis Context against a real relay and injects the two signals at their real boundaries: a one-shot fetch interception answers rotate with the exact 401 offline body while a phone pairing triggers rotation, and a silent relay completes the WebSocket handshake then answers nothing. The suite asserts immediate re-registration (a fresh pairing code inside a window below the 5s retry cadence, exactly one rotate call), termination without a close frame at or after the pong deadline, and re-registration through the 5s autoReconnect delay. Both cases fail against the pre-fix source (negative control).
