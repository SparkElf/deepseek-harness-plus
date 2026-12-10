# DSH Plus HarmonyOS thin shell (M4)

English | [中文](README.zh.md)

An in-house ArkTS thin shell + ArkWeb (the Web component = the system's built-in Chromium-family engine, maintained by the system, same reasoning as iOS WKWebView: one platform engine, no fragmentation; design doc [mobile-p0-webview.md](../../docs/design/mobile-p0-webview.md) ADR-6, no RNOH/Capacitor adaptation). The shell is a thin container: ArkWeb, native ports, camera permission, deep links; the UI has a single source in the host — the shell loads the relay /bridge/ phone page, and after pairing the SW fetches desktop apps/web assets through the E2EE tunnel; the shell bundles no UI assets. Push goes through the Push Kit native channel (M6 wiring).

## Build (requires DevEco / HarmonyOS SDK)

This machine (WSL Linux) has no DevEco Studio/hvigor/ohpm/HarmonyOS SDK and cannot compile locally — reporting the environment gap honestly. Build paths: DevEco Studio 5.0+ (Windows/macOS, open this project directory) or Huawei command-line tools (hvigorw + ohpm + SDK, API 12+):

```sh
ohpm install
hvigorw assembleHap --mode module -p product=default -p buildMode=debug
# 安装：hdc install entry/build/default/outputs/default/entry-default-signed.hap
```

Signing is configured in DevEco's signingConfigs (the public repository contains no certificates); compatibleSdkVersion 5.0.0(12) (javaScriptOnDocumentStart requires API 12+). The app_icon.png files in AppScope and entry are solid-color placeholders; replace them per BRAND_GUIDELINES before public distribution. ArkWeb's SW support is listed for P0 on-device acceptance per design §9 risk 6 (NEXT real device).

## Configuration slots

- Relay URL: ShellConfig.DEFAULT_RELAY_URL (default https://www.tokensfree.eu.cc/bridge/ , matching the mobile-bridge plugin default); runtime override via want.parameters.relayUrl (hdc aa start -U dshplus://pair or debug launch parameters).
- Direct URL: want.parameters.directUrl (dev/smoke loads DSH web directly).
- edition: the DefaultAppPort constructor parameter (public/police, the police overlay injection slot).

Degraded bundle asset-root selection is not in the shell: the sole owner of feature detection is the bridge phone page (M1 contract selectAssetRoot); the shell only loads /bridge/ and passes no extra parameters.

## Bridge

javaScriptProxy (native object name dshNativePort, method postMessage, JS→native JSON string) + runJavaScript (native→JS, dispatching back to window.__dshNativeDispatch). The page-world adapter entry/src/main/ets/bridge/bridgeJs.ets (injected at javaScriptOnDocumentStart) defines window.dshNative, with the same handshake as Android page.js / iOS bridge.js: app.getInfo(id=0) installs only after native origin validation + exact bridgeProtocolVersion equality. The native onLoadIntercept allows only configured origins, and postMessage re-checks the current URL.

Ports (contract single source mobile/bridge-contract, owned by M1):

- app.getInfo → {platform:"harmony", shellVersion, bridgeProtocolVersion:1, edition} (implemented).
- push.register → the PushProvider injection slot; the public skeleton has no provider and returns unsupported (Push Kit wiring comes with M6).
- cert.* → the police slot; the public build registers nothing and returns unsupported (see [police/README.md](police/README.md)).
- biometric.* → the P1 slot; the public build registers nothing and returns unsupported.

The wire error-code closed set: unsupported / invalid-params / denied / internal. The push.event payload closed set {kind}, kind ∈ approval-needed / turn-done / turn-failed; the dispatcher constructs only the single kind field.

## Pairing and permissions

- In-page scanning: the bridge phone page's existing QR logic; the camera goes through onPermissionRequest → abilityAccessCtrl.requestPermissionsFromUser (user_grant) → granting the Web resource (module.json5 declares ohos.permission.CAMERA + reason).
- Deep links: dshplus://pair?ticket=<desktop QR fragment payload> (module.json5 skills register ohos.want.action.viewData + scheme/host) → EntryAbility parses → loads <relay>/bridge/#<ticket> (reusing the mobile-bridge pairingUrl protocol, no new credential); full-URL-form tickets are allowed only for configured origins.

## Not included (later modules)

Push Kit provider (M6), police cert implementation (private repo P1), biometric lock (P1), AppGallery/enterprise distribution (design §7).
