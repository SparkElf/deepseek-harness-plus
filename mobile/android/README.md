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

- Relay URL: priority is runtime intent extra relayUrl > the address saved by the in-app “Bridge service settings” > build-time -Pdsh.relayUrl=<url> (default https://www.tokensfree.eu.cc/bridge/ , matching the mobile-bridge plugin default). The translucent gear button at the app's top-right opens the settings dialog even when the page fails to load: it accepts http(s) addresses with an empty path, /bridge, or a safe path prefix (such as http://20.x.x.x/YJZS_TEST/bridge/; a missing /bridge/ suffix is appended), normalizes to `<scheme>://<host>[:<port>][/<prefix>]/bridge/` on save, persists in SharedPreferences `dsh_shell` / `relay_base_url`, and rebuilds the GeckoSession to load the new address; “Restore default” clears that key and loads the build-time default. For a plain-HTTP relay (for example an intranet deployment at http://20.x.x.x/<prefix>), the shell writes the Gecko preferences `dom.securecontext.allowlist` (the current relay host is treated as a secure context so crypto.subtle, Service Worker, and CacheStorage are available) and `dom.serviceWorkers.testing.enabled=true` as a fallback.
- Direct URL: build-time -Pdsh.directUrl=<url> (dev/smoke loads DSH web directly); runtime intent extra directUrl.
- edition: -Pdsh.edition=public or police (the police overlay injection slot).
- ABI: -Pdsh.abi=arm64-v8a (default) or x86_64 (emulator), etc.

Degraded bundle asset-root selection is not in the shell: the sole owner of feature detection is the bridge phone page (M1 contract selectAssetRoot); the shell only loads /bridge/ and passes no extra parameters.

## Auto-update

The shell checks for updates natively (no in-page JS): the version source is always the current effective relay's base (including any path prefix), `<base>/bridge/app/latest.json`, with each APK under `<base>/bridge/app/<file>.apk`. The relay serves only static files from its update directory (`MOBILE_BRIDGE_APP_DIR`, default `./app` next to the bundled bridge-server.mjs): `latest.json` is `application/json` with `Cache-Control: no-store`, APKs are `application/vnd.android.package-archive`; a missing directory or file returns a JSON 404, only GET/HEAD are accepted, and traversal attempts or names other than `latest.json` / `*.apk` are rejected.

`latest.json` fields: `versionCode` (integer), `versionName`, `apk` (relative file name under `/bridge/app/` or an absolute http(s) URL), `size` (bytes), `sha256` (64 hex characters), optional `minVersionCode`, `notes`, `publishedAt`.

Flow:

- On cold start, about 2 s after launch, the shell performs at most one automatic check per 24 hours (SharedPreferences timestamp; network or parse failures are silent). The gear settings dialog also contains a 「检查更新」 button for an on-demand check with explicit feedback.
- When `versionCode` is greater than `BuildConfig.VERSION_CODE`, a dialog shows the version name, size in MB and `notes`, with 「立即更新」 / 「稍后」 buttons. Choosing 「稍后」 remembers that version for 24 hours so the automatic check does not prompt for it again. If the installed `versionCode` is below the manifest's `minVersionCode`, the update is forced: only 「立即更新」 is offered and back / outside touch cannot dismiss the dialog.
- 「立即更新」 downloads to `filesDir/update/<versionCode>.apk` behind a progress dialog, then verifies the byte size and SHA-256; a mismatch deletes the file and shows an error dialog with retry.
- Installation goes through `FileProvider` (`com.deepseek.dshplus.shell.fileprovider`, exposing only `filesDir/update/`) and `ACTION_VIEW` with `application/vnd.android.package-archive`. If `canRequestPackageInstalls()` is false, the shell opens `Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES` for its package and continues after return (`onResume` + ActivityResult). On vivo devices the system additionally shows its 「超级守护」 authorization screen; the user taps 「继续安装 / 授权」 — that is an OS flow, not part of the shell.

## Publishing an APK feed

Each relay hosts its own app directory (the intranet relay and the external relay are independent; the app always queries its configured relay's origin, so each relay's `app/` directory is uploaded separately).

1. Bump `versionCode` / `versionName` in `mobile/android/app/build.gradle.kts` and build the signed APK: `./gradlew :app:assembleDebug` (arm64-v8a; when the fixed signing keystore `/root/.dsh/keys/dshplus-release.jks` or `DSHPLUS_KEYSTORE` exists it is used automatically, otherwise the default Android debug key is used; keystore passwords can be passed through `DSHPLUS_KEYSTORE_PASSWORD` / `DSHPLUS_KEY_PASSWORD`, defaulting to the Android debug key password).
2. Verify the signature with `apksigner verify --print-certs` (the certificate SHA-256 must stay `3681dd38…f1dc48` so installed versions upgrade in place).
3. Run `node scripts/release/mobile-apk-manifest.mjs --apk <apk> --out <app-dir> --apk-name <file.apk> --version-code <n> --version-name <x.y.z> [--min-version-code <n>] [--notes <text>] [--published-at <iso>]`: it copies the APK, computes size and SHA-256, and writes `latest.json`.
4. Upload the directory contents to the relay: for a relay deployed at `/opt/dsh-mobile-bridge/`, run `scp <app-dir>/* tokensfree:/opt/dsh-mobile-bridge/app/` (the default app directory sits next to `bridge-server.mjs`), then check `curl https://<relay>/bridge/app/latest.json`.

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

FCM provider (M6), police cert implementation (private repo P1), biometric lock (P1).
