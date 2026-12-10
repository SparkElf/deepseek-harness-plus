# Agent Note: Mobile P1 push chain, biometric lock, offline cache, adaptive heartbeat

Status: implemented

English | [中文](2026-12-11-mobile-p1-bridge-experience.zh.md)

## Problem

P0 landed the bridge contract and the three shell skeletons with empty push/biometric slots. The push contract side existed (closed platform set, registration route constant, registration validator, delivery interface) but nothing implemented it: the relay had no registration route, no token storage, no senders; the desktop subscribed to no events; the shells had no providers. The phone had no local access lock, no offline view, and a fixed heartbeat that fights cellular NAT timeouts.

## Decision

**Event sources.** The desktop plugin observes the `approval/request` waterfall and calls `next()` unchanged. The approval service decides `allow`/`never` policies before the waterfall dispatches, so auto-approved requests never produce a notification; only requests that actually reach the answerer chain notify. Turn ends map `completed → turn-done` and `error → turn-failed`; every other end reason stays silent. Sessions whose header origin is `subagent` never notify, so one user task does not fan out into delegation-turn spam.

**Notify frames.** One frame per paired device: outer `{id: deviceId:nN, push: {kind}, blob}` where the blob is the E2EE full event. The relay validates the closed hint, triggers the platform delivery, strips `push` with `omitPushHint`, and blind-forwards the rest. The phone SW treats any frame whose id has no pending entry as a notify candidate: it decrypts and posts payloads carrying a `notify` marker to window clients; stale responses without the marker drop as before. No new outer field beyond the contract's `push` is introduced.

**Delivery providers.** FCM HTTP v1 (service-account JWT → OAuth → messages:send), APNs p8 (ES256 provider JWT over one reused HTTP/2 session), Push Kit REST (AGC client_credentials → messages:send). Payloads carry kind-level copy plus a `kind` data field so a tap routes back into the shell; no session id, title, or content ever enters a gateway payload. `invalid-token` outcomes drop the stored token through `UserStore.clearPushToken`; device revocation deletes the record and the token with it — one owner, no second revocation path. Providers are enabled by deployment environment (the SMTP/WeChat pattern); an absent group stays disabled and is announced.

**Heartbeat.** The phone SW sends an application-level `{heartbeat: true}` frame on a tier schedule (Wi-Fi 30s, cellular 50s + jitter by default; values ride the pairing QR from the desktop Config). The relay acks without routing, and closes a socket idle past `idleTimeoutMs` (default 150s ≥ 2× the largest tier + margin) with 4002; protocol pings count as activity. Two missed acks mean silent cellular death: the SW closes and reconnects. `page-visible` from the guard triggers an eager reconnect without waiting for the tier. The desktop ping interval is Config (`heartbeatMs` + jitter), read live each tick.

**Offline cache.** A second per-pair CacheStorage bucket holds encrypted snapshots of `session/list`, `session/page`, and `session/events` responses, keyed by path + session id, the key HKDF-derived from the pairing material under a distinct label. Snapshots trim history to the configured message count and prune to the configured session count; TTL defaults to seven days. When the relay is unreachable, cached reads replay with the current request's `rpcId` rewritten (the RPC client validates correlation), every other API call answers 503 with a read-only error, and the guard shows an offline banner. Revocation (4003) deletes every `dshmb-*` bucket. The desktop Config `offlineCache` defaults on and rides the QR; the police profile sets it off so session text never rests on the phone. Pairing also precaches the HTML shell and its declared assets through the existing relay path.

**Biometric lock.** The lock is page-side (a guard script the SW injects into every relayed page, also served on the landing page) driving the native `biometric.*` ports: Android BiometricPrompt BIOMETRIC_STRONG only, iOS LAContext biometrics-only, HarmonyOS userAuth ATL3. Cold start (sessionStorage-scoped) always locks when biometrics are available and enrolled; background return past `biometricIdleLockSeconds` (shell Config, exposed through `app.getInfo` extra fields) re-locks. Denial maps to the contract `denied` code with a retry affordance. The lock gates local access only — it never replaces or destroys the E2EE pairing. Devices without biometrics degrade to the current no-lock behavior.

**Contract addition.** `network.state {type}` is an additive version-1 event: shells without a detector never emit it and pages default to the Wi-Fi tier. Adapters buffer the latest payload and replay on subscribe; shells re-emit the current state after each `app.getInfo` handshake. The three wire mirrors and the consistency test carry the new closed vocabulary.

**Packaging.** The shell contract package stays private; the relay bundles it (`noExternal`) so the published entry is self-contained, and the relay bin moves from `src/index.ts` to the built `lib/index.js` (the repo's built-lib bin convention). Source-checkout deployments are unaffected.

## Verification

Relay wire specs (registration closed set + auth, hint delivery/strip/reject, invalid-token and revocation token clearing, heartbeat ack, idle 4002 + keepalive), SW vm specs (snapshot/replay/rpcId rewrite/write refusal/revocation clear/police off, notify consumption, tier heartbeat + offline pause), contract specs and the three-shell consistency test, and a real-composition desktop chain spec (cordis + real relay + paired phone). Platform biometric/push APIs and the Push Kit gateway remain 待实测 on real devices per the design's evidence limits.
