# DSH Plus Android thin shell (M2)

English | [中文](README.zh.md)

An in-house Kotlin thin shell + the official GeckoView AAR (design doc [mobile-p0-webview.md](../../docs/design/mobile-p0-webview.md) ADR-1/ADR-2; no Capacitor runtime). The shell is a thin container: engine, native ports, camera permission, deep links; the UI has a single source in the host — the shell loads the relay /bridge/ phone page, and after pairing the SW fetches desktop apps/web assets through the E2EE tunnel; the shell bundles no UI assets.

## Build

Toolchain (versions verified on this machine): JDK 17, Gradle 9.6.0 (wrapper), AGP 9.5.3 (built-in Kotlin; KGP pinned to 2.4.21 — GeckoView 162 carries kotlin-stdlib 2.4.21, and AGP's default KGP 2.2.10 cannot read its 2.4.0 metadata, aligned through AGP's official buildscript classpath mechanism), SDK platform android-37.2 + build-tools 37.0.0 (GeckoView 162 aar-metadata requires minCompileSdk=37 / minCompileMinorSdk=2).

```sh
# local.properties 写 sdk.dir（gitignore），或导出 ANDROID_HOME
./gradlew :app:assembleDebug                      # 默认 arm64-v8a 单 ABI
./gradlew :app:assembleDebug -Pdsh.abi=x86_64     # 模拟器冒烟
./gradlew :app:assembleDebug -Pdsh.legacyPackaging=false # AGP 默认未压缩 mmap 打包（体积对照；默认已 JNI 压缩）
```

The GeckoView dependency pins org.mozilla.geckoview:geckoview-omni-<abi>:162.0.20261204170453 (maven.mozilla.org; upgrades go through PRs). Dependency sources explicitly use https://dl.google.com/dl/android/maven2 (the google() entity) and mavenCentral. minSdk=26 (Android 8.0): the measured threshold of the GeckoView 162 AAR manifest merger (the P0 measured answer to design risk 7); older devices below the threshold do not install the shell and take the degraded bundle browser path (design §3.3).

## APK size gate (decision B, approved 2026-12-10)

The gate = arm64 single-ABI compressed-packaging APK ≤110MiB; the single source of the gate value is `gradle.properties` `dsh.apkSizeGateMiB=110`. After each variant's `assembleDebug`/`assembleRelease` completes, the `check<Variant>ApkSizeGate` task runs automatically, calling the zero-dependency gate script `apk-size-gate.mjs` to assert the artifact size; an over-limit build fails immediately and prints the measured value/gate value/decision basis. The `-Pdsh.apkSizeGateMiB=<n>` override is for experiments/negative cases only; raising the gate value requires user approval and a PR.

Decision basis: the design's original ~30MB caliber was overturned by P0 measurements — the arm64-v8a GeckoView AAR measures 94MB, libxul.so unpacks to 156MB and ~71MB inside the compressed APK, plus omni.ja; the engine dominates the size. User approval (2026-12-10): default JNI compressed packaging (`useLegacyPackaging=true`), arm64 debug measures 101.4MiB; compressed packaging trades install-time unpacking for download size, install unpacking ~190MB, and distribution notes must honestly disclose the install footprint. `-Pdsh.legacyPackaging=false` returns to AGP's default uncompressed mmap packaging (the control position).

Focused test: `node --test mobile/android/apk-size-gate.test.mjs` (gate value/boundary/CLI behavior/build wiring/this disclosure).

## Configuration slots

- Relay URL: priority is runtime intent extra relayUrl > the address saved by the in-app “Bridge service settings” > build-time -Pdsh.relayUrl=<url> (default https://www.tokensfree.eu.cc/bridge/ , matching the mobile-bridge plugin default). The translucent gear button at the app's top-right opens the settings dialog even when the page fails to load: it accepts only http(s) addresses (HTTPS recommended) with an empty path or /bridge, normalizes to `<scheme>://<host>[:<port>]/bridge/` on save, persists in SharedPreferences `dsh_shell` / `relay_base_url`, and rebuilds the GeckoSession to load the new address; “Restore default” clears that key and loads the build-time default.
- Direct URL: build-time -Pdsh.directUrl=<url> (dev/smoke loads DSH web directly); runtime intent extra directUrl.
- edition: -Pdsh.edition=public or police (the police overlay injection slot).
- ABI: -Pdsh.abi=arm64-v8a (default) or x86_64 (emulator), etc.

Degraded bundle asset-root selection is not in the shell: the sole owner of feature detection is the bridge phone page (M1 contract selectAssetRoot); the shell only loads /bridge/ and passes no extra parameters.

## Bridge

GeckoView's official WebExtension mode: the built-in extension in assets/bridge-ext/, joined by setMessageDelegate(delegate, "dsh_native") and browser.runtime.connectNative("dsh_native") (the native application name must match ^\w+(\.\w+)*$; hyphens are illegal — corrected by the first smoke round). The adapter is a three-stage chain: background.js (the extension background page, holding the connectNative port — Gecko measurements show nativeMessaging is allowed only in privileged extension contexts; a content script connecting directly reports Native messaging not allowed) ↔ content.js (isolated world, relaying runtime.sendMessage/tabs.sendMessage) ↔ page.js (world:"MAIN", defining window.dshNative, relaying window.postMessage; isolated-world window properties are invisible to the page). Pre-install handshake app.getInfo(id=0): the native side validates top-level + configured origin, the page validates bridgeProtocolVersion===1, and a mismatch installs nothing.

Ports (contract single source mobile/bridge-contract, owned by M1):

- app.getInfo → {platform:"android", shellVersion, bridgeProtocolVersion:1, edition} (implemented).
- push.register → the PushProvider injection slot; the public skeleton has no provider and returns unsupported (FCM wiring comes with M6).
- cert.* → the police slot; the public build registers nothing and returns unsupported (see [police/README.md](police/README.md)).
- biometric.* → the P1 slot; the public build registers nothing and returns unsupported.

The wire error-code closed set: unsupported / invalid-params / denied / internal. The push.event payload closed set {kind}, kind ∈ approval-needed / turn-done / turn-failed; the dispatcher constructs only the single kind field.

## Pairing and permissions

- In-page scanning: the bridge phone page's existing QR logic (GeckoView has no BarcodeDetector → ZXing-C++ WASM fallback); the shell grants the CAMERA runtime permission + rear-camera video source through PermissionDelegate.
- Deep links: dshplus://pair?ticket=<desktop QR fragment payload> → loads <relay>/bridge/#<ticket> (reusing the mobile-bridge pairingUrl protocol, no new credential); full-URL-form tickets are allowed only for configured origins.
- File selection: PromptDelegate.onFilePrompt → the system ACTION_OPEN_DOCUMENT (single/multi/directory).

## Smoke

smoke/ is the local smoke fixture (not in the APK): node smoke/serve.mjs starts the test page + result collection; after installing the debug APK on the emulator, point the relayUrl extra at http://10.0.2.2:8899/ , and the page round-trips every port through window.dshNative and POSTs results back to the server for assertions. Run records live in the PR description.

## Not included (later modules)

Updater/self-hosted feed (design §7.1, after M2), FCM provider (M6), police cert implementation (private repo P1), biometric lock (P1).
