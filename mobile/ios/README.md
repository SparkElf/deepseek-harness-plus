# DSH Plus iOS thin shell (M3)

English | [中文](README.zh.md)

An in-house Swift thin shell + WKWebView (the system-mandated engine, design doc [mobile-p0-webview.md](../../docs/design/mobile-p0-webview.md) ADR-1). The shell is a thin container: WKWebView, native ports, camera system permission, deep links; the UI has a single source in the host — the shell loads the relay /bridge/ phone page, and after pairing the SW fetches desktop apps/web assets through the E2EE tunnel; the shell bundles no UI assets. WKWebView inside the shell has no Web Push (iOS 16.4+ Web Push is limited to home-screen PWAs), so push goes through the APNs native channel (M6 wiring) — the key argument for a native shell rather than a PWA.

## Build (requires macOS)

This machine (WSL Linux) has no Xcode and cannot compile locally — reporting the environment gap honestly. Build paths: macOS CI (GitHub Actions macos runner) or a real Mac:

```sh
xcodebuild -project DshShell.xcodeproj -scheme DshShell -configuration Debug \
  -destination 'generic/platform=iOS Simulator' build
# 冒烟（模拟器）：启动参数经 NSArgumentDomain 覆盖 URL 配置位
xcrun simctl launch booted com.deepseek.dshplus.shell -relayUrl http://127.0.0.1:8899/
```

The project is a hand-written minimal pbxproj (objectVersion 56, readable by Xcode 14+): a single app target, no third-party dependencies, deployment target iOS 15.0 (WKWebView getUserMedia requires 14.3+, design §3.1). The first CI build validates the project file's legality.

## Configuration slots

- Relay URL: Info.plist DSHRelayBaseURL (default https://www.tokensfree.eu.cc/bridge/ , matching the mobile-bridge plugin default); launch argument -relayUrl <url> overrides (UserDefaults NSArgumentDomain).
- Direct URL: Info.plist DSHDirectBaseURL; launch argument -directUrl <url>.
- edition: Info.plist DSHEdition (public/police, the police overlay injection slot).

Degraded bundle asset-root selection is not in the shell: the sole owner of feature detection is the bridge phone page (M1 contract selectAssetRoot); the shell only loads /bridge/ and passes no extra parameters.

## Bridge

WKScriptMessageHandler (channel name dshNative) + evaluateJavaScript dispatching back. The page-world adapter DshShell/bridge.js (WKUserScript, documentStart, mainFrameOnly) defines window.dshNative, with the same handshake as Android page.js: app.getInfo(id=0) installs only after native origin validation + exact bridgeProtocolVersion equality. The native side validates message.frameInfo.isMainFrame + configured origin; the navigation policy allows only configured origins.

Ports (contract single source mobile/bridge-contract, owned by M1):

- app.getInfo → {platform:"ios", shellVersion, bridgeProtocolVersion:1, edition} (implemented).
- push.register → the PushProvider injection slot; the public skeleton has no provider and returns unsupported (APNs wiring comes with M6).
- cert.* → the police slot; the public build registers nothing and returns unsupported (see [Police/README.md](Police/README.md)).
- biometric.* → the P1 slot; the public build registers nothing and returns unsupported.

The wire error-code closed set: unsupported / invalid-params / denied / internal. The push.event payload closed set {kind}, kind ∈ approval-needed / turn-done / turn-failed; the dispatcher constructs only the single kind field.

## Pairing and permissions

- In-page scanning: the bridge phone page's existing QR logic; the camera goes through the system permission dialog (Info.plist NSCameraUsageDescription); iOS 14.3+ WKWebView supports getUserMedia.
- Deep links: dshplus://pair?ticket=<desktop QR fragment payload> (CFBundleURLTypes registers the scheme) → loads <relay>/bridge/#<ticket> (reusing the mobile-bridge pairingUrl protocol, no new credential); full-URL-form tickets are allowed only for configured origins.

## Not included (later modules)

APNs provider (M6), police cert implementation (private repo P1), biometric lock (P1), TestFlight/enterprise distribution (design §7.1, P2 decision).
