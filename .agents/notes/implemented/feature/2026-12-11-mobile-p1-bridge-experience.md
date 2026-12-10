# Agent Note: Mobile P1 push chain, biometric lock, offline cache, adaptive heartbeat

Status: implemented

English | [中文](2026-12-11-mobile-p1-bridge-experience.zh.md)

## Problem

P0 landed the bridge contract and the three shell skeletons with empty push/biometric slots. The push contract side existed (closed platform set, registration route constant, registration validator, delivery interface) but nothing implemented it: the relay had no registration route, no token storage, no senders; the desktop subscribed to no events; the shells had no providers. The phone had no local access lock, no offline view, and a fixed heartbeat that fights cellular NAT timeouts.

## Decision

**Event sources.** The desktop plugin observes the `approval/request` waterfall with `{ prepend: true, global: true }` and calls `next()` unchanged. The SDK answerer claims the request (returns an outcome without `next()`), so a normally-registered observer placed after it is short-circuited and never fires; prepend+global guarantees the notification fires before the claim. The approval service decides `allow`/`never` policies before the waterfall dispatches, so auto-approved requests never produce a notification; only requests that actually reach the answerer chain notify. Turn ends map `completed → turn-done` and `error → turn-failed`; every other end reason stays silent. Sessions whose header origin is `subagent` never notify, so one user task does not fan out into delegation-turn spam.

**Notify frames.** One frame per paired device: outer `{id: deviceId:nN, push: {kind}, blob}` where the blob is the E2EE full event. The relay validates the closed hint, triggers the platform delivery, strips `push` with `omitPushHint`, and blind-forwards the rest. The phone SW treats any frame whose id has no pending entry as a notify candidate: it decrypts and posts payloads carrying a `notify` marker to window clients; stale responses without the marker drop as before. No new outer field beyond the contract's `push` is introduced.

**Delivery providers.** FCM HTTP v1 (service-account JWT → OAuth → messages:send), APNs p8 (ES256 provider JWT over one reused HTTP/2 session), Push Kit REST (AGC client_credentials → messages:send). Payloads carry kind-level copy plus a `kind` data field so a tap routes back into the shell; no session id, title, or content ever enters a gateway payload. `invalid-token` outcomes drop the stored token through `UserStore.clearPushToken`; device revocation deletes the record and the token with it — one owner, no second revocation path. Providers are enabled by deployment environment (the SMTP/WeChat pattern); an absent group stays disabled and is announced.

**Heartbeat.** The phone SW sends an application-level `{heartbeat: true}` frame on a tier schedule (Wi-Fi 30s, cellular 50s + jitter by default; values ride the pairing QR from the desktop Config). The relay acks without routing, and closes a socket idle past `idleTimeoutMs` (default 150s ≥ 2× the largest tier + margin) with 4002; protocol pings count as activity. Two missed acks mean silent cellular death: the SW closes and reconnects. `page-visible` from the guard triggers an eager reconnect without waiting for the tier. The desktop ping interval is Config (`heartbeatMs` + jitter), read live each tick.

**Offline cache.** A second per-pair CacheStorage bucket holds encrypted snapshots of `session/list`, `session/page`, and `session/events` responses, keyed by path + session id, the key HKDF-derived from the pairing material under a distinct label. Snapshots trim history to the configured message count and prune to the configured session count; TTL defaults to seven days. When the relay is unreachable, cached reads replay with the current request's `rpcId` rewritten (the RPC client validates correlation), every other API call answers 503 with a read-only error, and an application-WS connection failure also sets the offline state. Revocation (4003) deletes every `dshmb-*` bucket. The desktop Config `offlineCache` defaults on and rides the QR; the police profile sets it off so session text never rests on the phone. Pairing precaches the HTML shell and its declared assets; the asset plan also caches the `/plugins/` route cache-first (the modules bootstrap rides a `??` combo URL whose path does not end in `.js`, so the extension probe alone misses it), and the SW caches the relay-served static bridge scripts (guard/socket-client/pwa-install/client) per pair so an offline reload still boots the guard. The offline banner is best-effort: the app connection may run in a worker that bypasses the page SW, so the SW-side offline flag is not always set even though the cached shell boots.

**Biometric lock.** The lock is page-side (a guard script the SW injects into every relayed page, also served on the landing page) driving the native `biometric.*` ports: Android BiometricPrompt BIOMETRIC_STRONG only, iOS LAContext biometrics-only, HarmonyOS userAuth ATL3. Cold start (sessionStorage-scoped) always locks when biometrics are available and enrolled; background return past `biometricIdleLockSeconds` (shell Config, exposed through `app.getInfo` extra fields) re-locks. Denial maps to the contract `denied` code with a retry affordance. The lock gates local access only — it never replaces or destroys the E2EE pairing. Devices without biometrics degrade to the current no-lock behavior.

**Contract addition.** `network.state {type}` is an additive version-1 event: shells without a detector never emit it and pages default to the Wi-Fi tier. Adapters buffer the latest payload and replay on subscribe; shells re-emit the current state after each `app.getInfo` handshake. The three wire mirrors and the consistency test carry the new closed vocabulary.

**Packaging.** The shell contract package stays private; the relay bundles it (`noExternal`) so the published entry is self-contained, and the relay bin moves from `src/index.ts` to the built `lib/index.js` (the repo's built-lib bin convention). Source-checkout deployments are unaffected.

## Alternatives considered

**Normally registered approval observer.** An observer registered after the SDK answerer in the `approval/request` waterfall is short-circuited when the answerer claims the request without calling `next()`, so `approval-needed` never fires; only `{ prepend: true, global: true }` fires the notification before the claim.

**Web Push as the delivery channel.** GeckoView and in-shell WKWebView do not support Web Push (recorded in the P0 design's risk table), so the three events ride the native FCM/APNs/Push Kit channels; the legacy feature matrix states Web Push is not used.

**Session content in the gateway push payload.** Titles or message text sent through FCM/APNs/Push Kit would be visible to the relay and the platform gateways. The closed `{kind}` hint plus the E2EE blob keeps content out; the contract validators reject any extra outer field, so no session content can ride the push channel.

**WebAuthn platform authenticator for the local lock.** The platform authenticator is unavailable inside the shells (recorded in the P0 design's risk table), so the lock drives the native `biometric.*` ports instead.

**A fixed heartbeat interval.** One interval for all networks fights cellular NAT timeouts; the tiered Wi-Fi/cellular schedule with jitter and the two-missed-ack reconnect handle silent cellular death instead.

**Writes accepted while offline.** The approved design decision point is read-only offline: cached reads replay with the current `rpcId`, and every other API call answers 503 with a read-only error.

## Consequences

Push reaches a locked or killed shell through the native channels, and the gateway payload carries only the platform, the device token, and the event kind. Offline cold start boots the app from the encrypted cache (the combined acceptance records `offlineBooted: true`), and revocation deletes every per-pair bucket. Approval notifications fire before the SDK answerer claims the request.

The platform biometric and push APIs and the Push Kit gateway remain pending real-device verification; the acceptance evidence covers the relay/SW/desktop chain with a mocked biometric latch. The offline banner is best-effort because the app connection may run in a worker that bypasses the page SW. Offline access is read-only, the police profile keeps the cache off so session text never rests on the phone, and devices without biometrics degrade to no lock. Delivery providers require deployment environment groups; an absent group stays disabled and is announced.

## Verification

Relay wire specs (registration closed set + auth, hint delivery/strip/reject, invalid-token and revocation token clearing, heartbeat ack, idle 4002 + keepalive), SW vm specs (snapshot/replay/rpcId rewrite/write refusal/revocation clear/police off, notify consumption, tier heartbeat + offline pause), contract specs and the three-shell consistency test, and a real-composition desktop chain spec (cordis + real relay + paired phone). Platform biometric/push APIs and the Push Kit gateway remain 待实测 on real devices per the design's evidence limits.
