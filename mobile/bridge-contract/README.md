# @sparkelf/dsh-mobile-shell-contract

English | [中文](README.zh.md)

The single source of the JSON bridge contract for the DSH Plus mobile program. The three native shell projects, the bridge phone page, and the relay push extension consume this one package; the mobile program overview and the push privacy disclosure live in the [mobile README](../README.md). The existing relay request/response frames (`RelayRequest`/`RelayFrame`), `relayAuthenticator`, and device revocation stay owned by `@sparkelf/dsh-mobile-bridge` and `@sparkelf/dsh-mobile-bridge-server`; this package does not redefine them.

## Exports

- `src/index.ts` (built to `lib/`): TypeScript types and JSON validators. The validators are the executable authority at every wire boundary; same-process typed callers do not re-validate.
- `schema/bridge-contract.schema.json` (exported as `./schema.json`): JSON Schema 2020-12 for the Kotlin/Swift/ArkTS shell sides. `PushHint` and `PushRegistration` are closed objects; request, response, event, and `AppInfo` tolerate extra fields.
- The package is `private: true` and never published to npm; shells read the source and schema from the repository, plugins consume the workspace build.

## window.dshNative messages

Each platform adapter (GeckoView WebExtension port, WKScriptMessageHandler, ArkWeb javaScriptProxy) transports these JSON messages unchanged and installs the page-side surface as `window.dshNative` (`DshNativeBridge`): `request(method, params?)` resolves with the method's result fields and rejects with a plain `{code, message}` object; `on(event, listener)` returns an unsubscribe function; `protocolVersion` carries the implemented version.

- Request: `{id, method, params?}` — page→native.
- Response: `{id, result}` or `{id, error: {code, message}}` — native→page, exactly one answer field.
- Event: `{event: 'push.event', payload: {kind}}` — native→page push tap.
- Event: `{event: 'network.state', payload: {type}}` — native→page reachability change (`wifi | cellular | offline`).

| Method | Params | Result fields | Availability |
|---|---|---|---|
| `app.getInfo` | — | `{platform, shellVersion, bridgeProtocolVersion, edition}` | P0 |
| `push.register` | — | `{platform, token}` | P0 |
| `cert.available` | — | `{available}` | police slot; public builds answer `unsupported` |
| `cert.signChallenge` | `{challenge}` | `{signature}` (base64) | police slot |
| `cert.login` | — | `{payload}` for the relay `cert` external login verifier | police slot |
| `biometric.status` | — | `{available, enrolled}` | P1 |
| `biometric.unlock` | `{reason}` | `{unlocked}` | P1 |

Error codes are closed: `unsupported` (optional port not registered), `invalid-params`, `denied` (user refused a biometric or certificate prompt), `internal`. A version mismatch is a shell-local verdict, never a wire error code.

Field tolerance is asymmetric by design: port results may carry extra fields (police overlays) and consumers must not reject them; the push hint and the push tap payload are closed `{kind}` objects and any extra field is rejected, because they cross into the push channel.

## Handshake

`bridgeProtocolVersion` is `1`. The shell compares it for exact equality against `app.getInfo().bridgeProtocolVersion`; `readNativeBridge` returns the typed bridge only at the exact version. A mismatch means the shell or the desktop plugin must be upgraded before pairing.

## Network state

`network.state` is an additive version-1 event: shells without a native detector never emit it, and pages treat its absence as the Wi-Fi tier. The payload is the closed `{type}` object over `wifi | cellular | offline`; the shell's native detector (ConnectivityManager / NWPathMonitor / connection API) is the sole owner of the classification — no UA sniffing, no Chromium-only `navigator.connection`. Each adapter buffers the latest payload and replays it on subscribe, and the shell re-emits the current state after every `app.getInfo` handshake, so a page that subscribes late still sees the current tier. The phone SW maps the tiers to its heartbeat interval; the desktop Config owns the tier values and ships them in the pairing QR payload.

## Outer push metadata

The desktop→relay outer frame gains two optional fields beside the opaque E2EE blob: `v` (envelope version) and `push: {kind}` with `kind` in `approval-needed | turn-done | turn-failed`. The relay reads the hint to trigger a native push, then forwards the frame without the `push` field (`omitPushHint` preserves every other field byte-identical). Session ids, titles, and content never enter the hint; details are fetched through the E2EE tunnel after the tap. The privacy disclosure obligations live in the [mobile README](../README.md).

- Registration: the bridge page posts `{platform: 'fcm' | 'apns' | 'push-kit', token}` to `PUSH_REGISTER_PATH` (`/bridge/api/push/register`), authenticated by the device session. Device revocation invalidates the stored token through the existing revocation owner. Implemented in the bridge server (P1).
- Delivery: `PushDeliveryProvider.deliver({platform, token, kind})` is the relay-side seam implemented by the FCM HTTP v1, APNs p8, and Push Kit REST senders in the bridge server (P1). Outcomes are `accepted | invalid-token | failed`; `invalid-token` tells the relay to drop the stored token.

## Legacy asset-root selection

The bridge phone page is the single owner of the modern/legacy choice: `probeModernFeatures()` measures an ES2022 class-static-block syntax probe and a dynamic-import probe (both built through `new Function` so old engines fail at construction, not at module parse), and `selectAssetRoot` returns `modern` only when both pass, otherwise `legacy` (`LEGACY_ASSET_ROOT = '/mobile/legacy/'`). No UA sniffing and no second detector exist. The consuming phone page caches the verdict beside the pairing state and re-probes after a kernel upgrade. The chrome60 build itself is owned by `apps/web` (`vite.config.legacy.ts`).

## Build and test

```sh
pnpm --filter @sparkelf/dsh-mobile-shell-contract run build   # tsc declarations + tsdown ESM
pnpm --filter @sparkelf/dsh-mobile-shell-contract run test    # contract specs
```

The root `vitest` picks the specs up through `mobile/*/tests/**/*.spec.ts`; the schema spec asserts the JSON Schema and the TypeScript validators accept and reject the same fixtures.
