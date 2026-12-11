# DSH Plus mobile

English | [中文](README.zh.md)

The mobile program keeps one UI source: `apps/web` reaches the phone through the `mobile-bridge` end-to-end encrypted tunnel, and the native shells are thin containers around it (kernel, native ports, permission grants, deep links, updates). The three shells, the bridge phone page, and the relay push extension share one JSON bridge contract, [bridge-contract](bridge-contract/README.md). The design authority is [docs/design/mobile-p0-webview.md](../docs/design/mobile-p0-webview.md).

## Layout

- [bridge-contract](bridge-contract/README.md) — the shared contract package: `window.dshNative` messages, outer push metadata, push registration and delivery interface, legacy asset-root selection.
- The Android, iOS, and HarmonyOS shell projects live beside this directory and consume the contract; they never fork the web UI or the relay protocol.

## Capability reuse

Session list, conversation resume, realtime turn state, and approvals are the desktop web UI itself, relayed through the existing tunnel; no shell reimplements them natively. Pairing, device revocation, and the E2EE trust boundary stay owned by `@sparkelf/dsh-mobile-bridge` and `@sparkelf/dsh-mobile-bridge-server` unchanged. The native ports are push (FCM/APNs/Push Kit, P1), the police certificate slot (private overlay), and the biometric lock (P1). The P1 experience line — biometric lock, offline read-only encrypted cache, tiered heartbeat, and the push chain — is recorded in the [mobile P1 bridge-experience Agent Note](../.agents/notes/implemented/feature/2026-12-11-mobile-p1-bridge-experience.md).

## Privacy disclosure (push metadata)

The push three events (`approval-needed`, `turn-done`, `turn-failed`) are announced through the native push channels so they reach a locked or killed shell. The metadata boundary is exact:

- The relay and the push channels (Google FCM, Apple APNs, Huawei Push Kit) see only the device routing id, the event kind, and the device push token.
- They never see session ids, titles, message content, or tool output: the E2EE blob stays opaque to the relay, and the outer push hint is a closed `{kind}` object — the contract validators reject any extra field, so no session content can ride the push channel.
- Event details are fetched only after the tap, through the E2EE tunnel.
- Device revocation invalidates the stored push token through the existing revocation owner; there is no second revocation path.

Distribution must disclose this truthfully: the privacy policy and the Google Play Data Safety form state the collection of the device push token and the event-kind metadata, and state that conversation content stays end-to-end encrypted between the desktop and the phone.

## Legacy fallback feature matrix

Old devices that cannot run a shell use the system browser against the same relay; the desktop serves the chrome60 fallback bundle (`apps/web` `dist-legacy`, same source, second build target). The phone page's feature probe is the single owner of the choice; there is no UA sniffing and no second UI.

| Capability | Modern browser / native shell | chrome60 legacy browser |
|---|---|---|
| Session list / resume / realtime state / approvals (web UI single source) | ✓ | ✓ via `dist-legacy` (SystemJS + polyfills) |
| Pairing / revocation / E2EE tunnel | ✓ | ✓ same protocol |
| Service-worker asset cache | ✓ (GeckoView shares the Firefox engine; WKWebView lifecycle follows the app) | ✓ (chrome40+) |
| Camera scan | ✓ (native permission grant; ZXing WASM fallback) | ✓ (getUserMedia; ZXing WASM fallback) |
| Push three events | shell: native channel (FCM / APNs / Push Kit); Web Push is not used | none in background; the page receives events online through the tunnel socket |
| Preview worker surface (top-level await) | ✓ | excluded from `dist-legacy` |

The polyfill list converges through real-device acceptance; the build-time chrome60 target and the [legacy artifact gate](../apps/web/scripts/verify-legacy-bundle.ts) reject syntax drift.

## Asset-root selection

The contract owns the probe and the selection rule ([asset-root exports](bridge-contract/README.md)): both the ES2022 syntax probe and the dynamic-import probe must pass for the modern bundle, otherwise the legacy root `/mobile/legacy/` serves the device. The consuming phone page caches the verdict beside the pairing state and re-probes after a kernel upgrade.
