# Agent Note: Mobile shell bridge contract — one JSON message source, kind-only push metadata, chrome60 fallback

Status: implemented

English | [中文](2026-12-10-mobile-shell-bridge-contract.zh.md)

## Problem

The mobile program adds three native shells (Android GeckoView, iOS WKWebView, HarmonyOS ArkWeb), a legacy-device browser fallback, and native push around the existing E2EE bridge. Without one owned wire contract, each shell would invent its own message names, error codes, and push metadata, and the relay would have no safe way to trigger a push while staying a blind forwarder. Old devices additionally need the same web UI without a second codebase, and the apps/web preview entry holds its page at top-level await, which no polyfill can lower.

## Decision

`mobile/bridge-contract` (`@sparkelf/dsh-mobile-shell-contract`, private, never published) is the single source of the JSON bridge contract: the `window.dshNative` request/response/event messages with closed method, error-code, and event sets; the outer push hint; push registration and the relay delivery interface; the protocol version; and the legacy asset-root probe and selection. The three shells, the bridge phone page, and the relay push extension consume it; a JSON Schema 2020-12 copy (`schema/bridge-contract.schema.json`) serves the Kotlin/Swift/ArkTS sides. The existing relay frames (`RelayRequest`/`RelayFrame`), `relayAuthenticator`, and device revocation stay owned by the mobile-bridge plugins and are not redefined here.

Push metadata is a closed `{kind}` object with `kind` in `approval-needed | turn-done | turn-failed`. The relay reads the hint, strips it before forwarding (`omitPushHint` preserves every other field byte-identical), and hands `{platform, token, kind}` to a `PushDeliveryProvider` implemented by the FCM HTTP v1 / APNs p8 / Push Kit REST senders in the bridge server. Registration is `POST /bridge/api/push/register` with a closed `{platform, token}` body; device revocation invalidates the token through the existing revocation owner. The privacy disclosure lives in `mobile/README.md`.

Field tolerance is asymmetric: port results tolerate extra fields so police overlays can extend them, while the push hint, the push tap payload, and the registration body are closed objects whose validators reject any extra field. `bridgeProtocolVersion` is `1` and the handshake compares it for exact equality; a mismatch is a shell-local verdict, never a wire error code.

The legacy fallback is a second build target of the same apps/web source (`vite.config.legacy.ts`): esbuild target `chrome60`, `@vitejs/plugin-legacy` for core-js polyfills and SystemJS wrappers, the top-level-await preview/bootstrap entry excluded, and a ResizeObserver ponyfill (`@juggle/resize-observer`) for the DOM gap core-js does not cover. `apps/web/scripts/verify-legacy-bundle.ts` gates the artifacts: every script survives an esbuild chrome60 pass, every legacy chunk is SystemJS-wrapped and free of post-chrome60 syntax, the preview surface is absent, and the polyfill chunk carries the initial API list. The phone page's feature probe (`probeModernFeatures` + `selectAssetRoot`) is the single owner of the modern/legacy choice; no UA sniffing exists.

## Alternatives considered

**Capacitor runtime.** Rejected by the design's ADR-1: the Android engine replacement exists only as a 0-star community fork of Firefox (~120MB, Gradle 9), HarmonyOS has no official support, and the three native ports are all custom. The thin shells share this contract instead.

**Zero-metadata push.** A relay that sees nothing cannot blind-trigger a push; a phone-resident WebSocket cannot reach a locked or killed shell (iOS background limits). Accepting the kind-only exposure with truthful disclosure buys the community's first request.

**UA sniffing for the fallback.** UA strings lie and fragment per vendor; a second detector beside the probe would split ownership. The syntax probes measure the actual engine.

**Redefining the relay frames inside the contract.** Two owners for `RelayRequest`/`RelayFrame` would drift; the contract owns only the additive outer metadata and the native messages.

**Implementing the relay delivery and desktop event subscription in this change.** The assignment defers server-side delivery to the relay/native-plugin work; shipping the contract first unblocks the three shell tasks without touching the running bridge protocol.

## Consequences

The shells align on one set of strings (the finalized push kinds supersede the design draft's `approval-required | completed | failed`; the design document carries the finalized names). The wiring obligations land with their owners: the phone page caches the probe verdict beside the pairing state and serves the legacy asset root, the desktop plugin serves `dist-legacy` and subscribes the three event sources, and the relay strips the hint, stores the token, and calls the delivery providers. The contract package adds a workspace tier (`mobile/bridge-contract`) outside `packages/`; its specs run through the root vitest include `mobile/*/tests/**/*.spec.ts`.

## Testing

The contract specs pin the closed vocabularies, reject every extra push-hint field (including session ids, titles, and nested data), assert `omitPushHint` keeps the blob byte-identical, and check the JSON Schema and TypeScript validators accept and reject the same fixtures. The probe's happy path runs in a plain Node subprocess because the module-runner context has no dynamic-import callback for `new Function`. The legacy artifact gate runs after `build:legacy`; the existing mobile-bridge and bridge-server suites guard the untouched relay protocol.
