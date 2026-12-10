# DSH Plus mobile P1 design (police-targeted + experience track) — for review

English | [中文](mobile-p1-police.zh.md)

- Date: 2026-12-10 (Asia/Shanghai)
- Task: tree=tree-0a27e34035874f95 / task=mobile-p1-mcp-design (design for review, **not implemented**, no runtime/box changes)
- Status: **review draft**. The wording authority is this file (/root/projects/reports/mobile-p1-police-design.md); the in-repository review copy is docs/design/mobile-p1-police.md (same text, submitted with the docs PR).
- Method: monorepo source reading (/root/projects/deepseek-harness-plus, master, including the landed P0 PRs) + the P0 design draft (/root/projects/reports/mobile-p0-design.md) + the research report (/root/projects/reports/dsh-desktop-mobile-research.md). Wherever an external platform API is not measured, it is marked "pending measurement" without assertion.
- Prior ruling (user-approved): the police certificate-login logic is not public; the private repository deepseek-harness-plus-police holds the implementation + overlay build-time file:// injection, **no private npm publication**; the public repository keeps only the cert port types + the externalAuth seam + the police edition projection; P1 scope = biometric lock/offline cache/HarmonyOS Push Kit/44px touch targets/adaptive heartbeat + the police cert implementation itself.

---

## 0. One-sentence conclusion

**P1 completes two tracks on the landed P0 skeleton**: the experience track = biometric lock on all three platforms + offline read-only cache + the full server-side push chain (FCM/APNs/HarmonyOS Push Kit, contract ready, implementation gaps located) + 44px touch hit areas + cellular adaptive heartbeat; the police track = a new private repository (native cert modules mTLS/KeyStore/HUKS/SecIdentity + the cert-login Host plugin + relay-cert-verifier + the overlay injection script) + the public-repository police edition projection + isolation-gate re-verification. Store compliance materials (Apple 4.2 native-capability support, the Play Data Safety form, WeChat qualification boundaries) are prepared with P1, **the listing action stays P2**. All design rests on the source-verified master state and does not redesign landed parts.

---

## 1. Current baseline: P0 landed vs gaps (all source-verified ✓)

### 1.1 Landed on master (P1's starting point, not redone)

| Landed item | PR | Evidence path |
|---|---|---|
| P0 design draft in-repository copy | #770 | docs/design/mobile-p0-webview.md |
| M1 bridge contract package (cert.*/biometric.* port **types** declared; PUSH_EVENT_KINDS; bridgeProtocolVersion) | #779 | mobile/bridge-contract/src/native-bridge.ts:16-20 (cert.available/signChallenge/login, biometric.status/unlock), :92-113 (response types + the "public builds register no cert port" comment) |
| M5 chrome60 fallback build + asset-root detection | #779 | mobile/bridge-contract/src/asset-root.ts; apps/web vite.config.legacy.ts |
| M6 push **contract side** (platform closed set/registration route constant/registration body validation/delivery request type) | #779 | mobile/bridge-contract/src/push-delivery.ts:11-60 (PUSH_PLATFORMS=['fcm','apns','push-kit'], PUSH_REGISTER_PATH='/bridge/api/push/register', parsePushRegistration closed-set validation, PushDeliveryRequest carries only platform/token/kind) |
| M2/M3/M4 three-platform thin-shell skeletons (same contract + emulator smoke green) | #778 | mobile/android/.../NativePorts.kt (PortRegistry: certPort/biometricPort/pushProvider nullable slots, null=unsupported, no empty implementation), mobile/ios/DshShell/NativePorts.swift, mobile/harmony/entry/src/main/ets/bridge/NativePorts.ets |
| B' disclosure + R1/R2 (the MCP separate draft depends on it; registered here only) | #738 | packages/core/tools/src/disclosure.ts |

### 1.2 Gaps (what P1 fills, each verified absent)

| Gap | Verification evidence |
|---|---|
| Relay server-side push: no push/register route, no DeviceRecord.pushToken, no FCM/APNs/Push Kit sending | mobile-bridge-server/src/server.ts full-text grep "push" hits only array push (:120); store.ts DeviceRecord has no pushToken field |
| Desktop event subscription: mobile-bridge has no approval/turn-end event subscription, no notify frame sending | mobile-bridge/src/index.ts grep "push/notify" hits only array push (:930, :1028) |
| Shell push provider: the PushProvider slots on all three platforms are empty (the comment states "FCM implementation comes with the M6 push server wiring") | NativePorts.kt PushProvider comment; the public skeleton push.register returns unsupported |
| police edition: dshPlus.editions holds only personal/team/intranet-team | packages/bundle/plus/package.json around :1348 (the dshPlus.editions key) |
| Private repository deepseek-harness-plus-police: does not exist | the /root/projects directory listing has no such repository |
| Biometric lock/offline cache/44px/adaptive heartbeat: not implemented | the P0 design draft §8.3 lists them as P1; the shell skeletons' biometric slots are empty |
| M8 self-hosted relay production deployment: not landed (deployment repository/operations surface, not in the monorepo) | P0 design draft §8.1 M8 |

---

## 2. ① Private repository deepseek-harness-plus-police structure (the police implementation itself)

```text
deepseek-harness-plus-police/
  native/
    android-cert/           # Kotlin：AndroidKeyStore 客户端证书 + mTLS（Gradle includeBuild 供 overlay）
    harmony-cert/           # ArkTS：HUKS（HarmonyOS Universal KeyStore）证书模块（DevEco 本地模块）
    ios-cert/               # Swift：SecIdentity + Keychain（本地 Swift Package）
  packages/
    cert-login/             # Host 插件：connection.authentication 注册证书 AuthenticationProvider
                            #   （先例=mobile-bridge relayAuthenticator，index.ts:169、注册面 :865-870）
    relay-cert-verifier/    # 中继侧验证器：注入 BridgeServerOptions.externalAuth['cert']
                            #   （现成 seam：server.ts:31 类型、:467-476 /bridge/api/login/external 路由）
  overlay/
    inject.mjs              # 构建注入：native 模块拷入公开仓 mobile/*/police/（gitignore 位），
                            #   Host/中继插件以 pnpm file:// 依赖写入警官 profile；不发私有 npm；
                            #   注入前 pin 公开仓 commit（防契约漂移，P0 风险 10 对策）
  edition/
    police-manifest.json    # police edition 投影源（bundles 含 cert-login file:// 行）
  ca/                       # 警官 CA 根证书与签发规程（仅构建机/警官中继持有，不进任何公开产物）
```

### 2.1 Certificate login dual-layer design (mTLS transport layer + application-layer identity)

**Transport-layer mTLS (who may connect)**: the police relay is a standalone deployment instance; the Node https service enables `requestCert:true + rejectUnauthorized:true + ca:[police CA]` — a TLS connection without a police client certificate fails the handshake outright, so public scans/unauthorized devices are rejected at the transport layer. The public relay does not enable requestCert; behavior unchanged. The three shells' TLS client-certificate responses:

| Platform | Platform API | Status |
|---|---|---|
| Android GeckoView | GeckoSession.PromptDelegate.onClientCertRequest (answer by selecting a KeyStore alias) | Official API exists, **pending on-device measurement** |
| iOS WKWebView | WKNavigationDelegate.didReceiveAuthenticationChallenge (NSURLAuthenticationMethodClientCertificate → SecIdentity credential) | **Pending on-device measurement** (WKWebView client certificates have historical version differences) |
| HarmonyOS ArkWeb | the Web component's onClientCertRequest callback | **Official documentation check + pending on-device measurement** |

**Fallback path (decision point A)**: if a platform's client-certificate API proves unavailable in measurement, that platform falls back to "application-layer certificate login + police intranet dedicated line/VPN network-layer isolation"; mTLS is enforced only on platforms where it works; the fallback does not change the application-layer identity protocol.

**Application-layer certificate login (who I am)**: reuses the existing external login route, no new login protocol:

```text
壳 cert.available → true（overlay 注入后注册）
壳 cert.signChallenge(challenge)：
  challenge = 中继下发随机 nonce + 时间戳 + purpose（防重放）
  KeyStore/HUKS/SecIdentity 私钥签名（私钥永不出安全硬件）
  → {signature: base64, certChain: PEM[]}
bridge 页 → POST /bridge/api/login/external {provider:'cert', payload}
  → relay-cert-verifier：验证书链（警官 CA）+ 验签（nonce 未过期未用）
  → externalId = 证书主体标识（警号/_CN）映射
  → store.loginExternal('cert', externalId)（server.ts:473 现成调用）→ 登录态
```

- **Biometric-lock coordination**: Android KeyStore `setUserAuthenticationRequired(true)` / HUKS user-authentication binding / iOS Keychain `kSecAttrAccessibleWhenUnlockedThisDeviceOnly` + LAContext — police-edition private-key use itself requires biometrics, so certificate login naturally carries a biometric factor (§5.1).
- **cert-login Host plugin responsibility**: the certificate AuthenticationProvider for police desktop Host Web admission (registered via `ctx.inject(['connection','connection.authentication'])`, precedent relayAuthenticator index.ts:865-870); the police desktop browser uses a system certificate store/USB Key TLS client certificate or the same challenge protocol. Desktop cert login is an optional police-edition surface (decision point C); P1 first verifies the mobile chain.
- **relay-cert-verifier injection**: the police relay startup configuration `externalAuth:{cert: verifier}` (the server.ts:31 type exists); the public relay configuration contains no cert provider, rejected with `unknown provider` (the existing fail-closed at server.ts:471).

### 2.2 Build injection and isolation (following P0 ADR-7, refined acceptance)

1. The police build machine clones the public repository (pinned commit) + the private repository; `overlay/inject.mjs` copies the native modules into `mobile/*/police/` (public-repository gitignore slots, README only); Gradle includeBuild / Xcode local Package / DevEco local module references.
2. cert-login / relay-cert-verifier enter the police profile as **pnpm file:// dependencies** (precedent: build-personal-release.sh DIST_SOURCE local swap, lines 189-199 source-verified ✓); **no private npm package is published**.
3. Isolation gate (§7 acceptance 6): public-repository git grep finds zero police implementation strings; public-artifact string scanning; the personal/team/intranet-team edition projection builds all exclude cert-login; the police projection resolves only on the police build machine.

---

## 3. ② Public-repository existing-seam verification table (P1 consumes only, builds nothing new)

| Seam | Source-reading evidence | P1 consumption |
|---|---|---|
| cert port types (available/signChallenge/login) + the "public builds register nothing" semantics | mobile/bridge-contract/src/native-bridge.ts:16-18, :92-102 | private native modules implement per the types; the public skeleton PortRegistry certPort=null → unsupported ✓ landed |
| biometric port types (status/unlock, denied error semantics) | native-bridge.ts:19-20, :107-113 | §5.1 three-platform implementation lands per the types |
| relay externalAuth provider→verifier seam | server.ts:31 (type), :284 (default empty), :467-476 (route + unknown provider rejection) | relay-cert-verifier injection, zero route changes |
| Host AuthenticationProvider registration surface | mobile-bridge/src/index.ts:14 (type import), :169-180 (relayAuthenticator precedent), :865-870 (connection.authentication registration) | cert-login registers the same way |
| push contract (platform closed set/registration route/registration body validation/delivery request) | push-delivery.ts:11-60 | §5.3 server and shell providers implement per the contract, **the contract does not change** |
| DeviceRecord (to extend pushToken/platform) | store.ts:26-33 | add fields, the revocation owner unchanged |
| edition projection mechanism | build-personal-release.sh:189-232 (dsh manifest --edition + DIST_SOURCE swap); dshPlus.editions (bundle/plus/package.json) | §4 police projection |
| edition gate | verify-plus-governance.ts around :265 assertEditionBundlesResolve | §4 gate policy |
| device revocation single owner | index.ts:1071 (DELETE devices) → server.ts:518; phone.ts:298-302 (revoked persistence + tunnel suspension) | pushToken invalidation and offline-cache cleanup hang on the same owner, no second revocation path added |

---

## 4. ③ police edition projection (the public repository's only police-visible surface)

- **Placement**: packages/bundle/plus/package.json `dshPlus.editions` adds a `police` key: label "警官版", profile reuses plus, bundles = the personal-edition baseline trimmed (removing public-distribution-specific rows, set per police needs) + `cert-login` (file:// source specifier) + `relay-cert-verifier` with the relay deployment configuration (not in Host bundles).
- **Projection command**: `dsh manifest --distribution @sparkelf/dsh-plus --edition police` (the existing build-personal-release.sh chain; the --edition parameter already supports any edition id).
- **Gate policy (the key design)**: assertEditionBundlesResolve requires "each edition's bundle rows resolve within its projected dependencies" — the police rows are file:// sources, **resolvable only on the police build machine**. Therefore: public CI asserts the personal/team/intranet-team projections **exclude** the cert-login row (the resolvability gate applies as usual); the police projection's resolvability verification runs only on the police build machine (distinguished by an environment marker), and public CI verifies only "present and a file:// specifier" for police rows, not resolution. This keeps the gate semantics intact (each edition resolves within **its build environment**).
- **Zero implementation in the public repository**: the police edition projection is only a "mount declaration"; the cert-login package itself, the native modules, and the CA all live in the private repository. The public-repository visible surface = the edition key + the cert port types + the injection-slot READMEs (no additions to the landed P0 parts).

---

## 5. ④ Experience-track phased design

### 5.1 Biometric lock (biometric port implementation on three platforms)

- **Platform implementations**: Android BiometricPrompt (BIOMETRIC_STRONG, Class 3); iOS LocalAuthentication (LAContext, deviceOwnerAuthenticationWithBiometrics); HarmonyOS userAuth (FACE/FINGERPRINT, per device capability).
- **Lock timing**: shell cold start + return from background beyond a threshold (Config field `biometricIdleLockSeconds`, default 300; not hardcoded, repository rule). What locks is **shell local access**, not a replacement for E2EE pairing — pairing credentials stay in the SW/pairing system, and a biometric-lock failure does not destroy pairing.
- **Failure recovery**: biometric failure/cancel → the `denied` error (existing contract semantics) → the shell shows retry; a device without biometric capability/enrollment → status() reports unavailable → the public edition degrades to "no local lock" (today's state), the police edition degrades to the device passcode (KeyStore/HUKS authentication binding follows the device credential).
- **Police strong binding**: police-edition private keys setUserAuthenticationRequired → cert.signChallenge itself triggers biometrics (§2.1); the biometric lock and certificate login share one authentication window (within the platform-allowed time window).
- **Push unaffected by the lock**: notification content is kind-level by design (P0 ADR-4), lock-screen notifications display as usual; tapping enters the shell, unlocks first, then fetches details.

### 5.2 Offline cache (read-only, decision point B)

- **Static assets**: the SW precache's existing per-pair asset bucket (phone.ts:161-302) extends to "prefetch the core asset manifest after successful pairing", instant open on cold start/weak network; the asset bucket is already isolated per pairing, cleared on revocation (the existing owner).
- **Session read-only cache**: a new encrypted CacheStorage bucket — snapshots of the latest M messages of the latest N sessions (N/M are Config, default 5/50), the key HKDF-derived from the pairing key (the same key system as the tunnel, no new credential); offline pages render a read-only view + an explicit "offline" marker.
- **No offline writes**: write operations offline are explicitly rejected with a prompt (no queuing, no optimistic writes — avoiding offline conflict-merge complexity, re-evaluated at P2).
- **Cleanup policy**: device revocation (revoked persistence exists) → clear all cache buckets; logout/pairing expiry → same cleanup; cache TTL Config (default 7 days, aligned with sessionDays). Sensitive-data boundary: the cache stores only session text snapshots, no credentials/key material; the police edition's offline cache is off by default (Config, police data does not land in phone cache, decision point C).

### 5.3 Full push chain completion (including HarmonyOS Push Kit; contract ready, only implementation filled)

The data flow follows P0 §4.3 (minimal outer metadata + native channels); P1 fills four implementation segments:

1. **Desktop event source** (mobile-bridge/src/index.ts): subscribe to interaction approval requests + session turn end success/failure (existing Host services, capability seam wiring, no agent-loop change) → send notify frames: outer `{id, push:{kind}}` + the E2EE blob (the full event). The kind closed set = PUSH_EVENT_KINDS (existing contract).
2. **Relay registration and storage** (mobile-bridge-server): `POST /bridge/api/push/register` (the PUSH_REGISTER_PATH contract constant), parsePushRegistration closed-set validation (use the existing function directly); DeviceRecord adds pushToken/platform (store.ts:26-33); **revoking a device synchronously invalidates pushToken** (hanging on the existing revocation owner).
3. **Relay delivery** (new module push.ts): per PushDeliveryRequest (the existing contract type) call the platform providers — FCM HTTP v1 (service account JSON) / APNs p8 (ES256 JWT) / **Push Kit REST** (Huawei AGC: agconnect-services.json configuration + OAuth client_credentials token + push-api.cloud.huawei.com messages:send). The delivery payload carries only kind-level wording, **no session ID/title/content** (pinned by the contract comment, packet-capture acceptance). The outer push field is stripped before forwarding (the P0 protocol).
4. **Shell PushProvider on three platforms** (the NativePorts slots exist): Android firebase-messaging getToken (**domestic devices without GMS use Push Kit/vendor channels, see decision point D**); iOS UIKit registerForRemoteNotifications + APNs token; HarmonyOS pushService.getToken (AGC configuration). The token goes to the bridge page calling push/register; onEvent receives taps → opens the shell → fetches details through the tunnel.

- **Domestic reachability (the primary police scenario)**: police devices are predominantly Huawei/Honor → **Push Kit first**; FCM serves overseas/GMS-bearing devices; no third-party vendor-channel aggregation SDK is introduced (privacy surface and police review cost). Devices without a push channel degrade to real-time WS notifications while the shell is foreground (today's capability), marked honestly.
- **No Web Push inside the iOS shell** (P0 verified) → APNs is the only reliable path; this design does not depend on engine Web Push.

### 5.4 44px touch hit areas

- **Standard**: research #11627 draft + the dsh-ui-lab true-ratio measurement method (the 335-touch-target minimum-44px measured precedent).
- **Placement**: apps/web mobile-viewport interactive-target audit (approval-card buttons/session list items/input area/settings items first); size corrections at the ui-theme token layer + component level, no scattered magic numbers; coordinated with the P0 fallback bundle's CSS fallback layer (postcss-preset-env already in the fallback chain).
- **Acceptance**: a verify-kit measurement script (enumerate interactive elements' bounding boxes ≥44px) + the full on-device approval-card operation path (repository rule: UI acceptance uses on-device screenshots).

### 5.5 Cellular adaptive heartbeat

- **Today**: desktop→relay fixed 30s heartbeat (server.ts:624-672); the phone SW↔relay /ws/client independent WS. Research #10402: the 2s-heartbeat~12s-disconnect conflict with cellular is one of the community's five big blockers.
- **Design**:
  - Phone side: shell native network detection (Android ConnectivityManager / iOS NWPathMonitor / HarmonyOS connection API) → a **new bridge-contract event** `network.state {type:'wifi'|'cellular'|'offline'}` (additive extension, the bridgeProtocolVersion handshake validation exists) → the SW adjusts the WS heartbeat by state: Wi-Fi 30s / cellular 45-60s+jitter / offline paused; `visibilitychange` returning to foreground reconnects eagerly (not waiting for the heartbeat cycle).
  - Desktop side: the heartbeat interval parameterized via Config (heartbeatMs+jitter, today's 30s as default), not hardcoded (repository rule).
  - Relay side: idle timeout ≥ 2×the maximum heartbeat+margin (coordination verification listed in acceptance); background/lock-screen does not rely on WS keepalive — reachability relies on native push (the P0 ADR-4 division unchanged).
- **Not done**: UA sniffing, a second protocol; navigator.connection is a Chromium-only API unavailable in GeckoView, so network state takes shell native detection as its sole owner.

---

## 6. ⑤ Store compliance (materials prepared with P1, listing action P2)

| Item | Requirement | P1 output |
|---|---|---|
| Apple 4.2 minimum functionality | pure shell wrapping a website is rejected; substantive native capability required | native push (APNs) + biometric lock + police certificate login = the three-item substantive native capability list and demo materials; the "remotely control the agent on your own computer" form has Claude/ChatGPT/Cursor remote-IDE listing precedents (research §3/§6); TestFlight verification first |
| Play Data Safety | honestly disclose data types/encryption/deletion | form draft: collection = device routing ID + event kind metadata + push token; E2EE content never leaves the tunnel (blind-forwarding design, server.ts header note); transport encryption (TLS+E2EE dual layer); deletion request = device revocation (the existing owner, cache/pushToken cleared synchronously); privacy policy text (the mobile/README.md privacy disclosure section, pinned by P0 ADR-4) |
| WeChat qualification | Open Platform APP_ID/SECRET + URL Scheme | before qualification, only email-code login is enabled (the server.ts wechat seam exists but configuration is off); the qualification application is listed as a police/public distribution prerequisite, not blocking P1's technical surface |
| Brand | the bridge phone page currently uses the official DeepSeek brand (stated in the README) | parameterized replacement per BRAND_GUIDELINES.md (P0 already listed it as a public-distribution prerequisite; P1 completes assets and parameterization) |
| HarmonyOS | AppGallery public / Huawei enterprise certificate internal | police-targeted uses enterprise internal distribution; public-edition AppGallery materials come with P2 |
| Self-purchased certificates | Android upload key (self-managed) / Apple Developer $99/year / HarmonyOS enterprise certificate | procurement list and custody procedure (keystore offline custody, following P0 §7.1) |

---

## 7. ⑥ Phased task list + parallelism graph + acceptance criteria

### 7.1 Task list

| Module | Goal | File scope | Prerequisite |
|---|---|---|---|
| P1-A1 biometric lock | three-platform biometric port implementation + lock timing/recovery | biometric modules inside the mobile/{android,ios,harmony} shells + shell Config | P0 contract ✓ |
| P1-A2 offline cache | SW precache + encrypted read-only session cache + cleanup | mobile-bridge-server/src/phone.ts, the bridge page offline view | P0 asset bucket ✓ |
| P1-A3 44px touch | mobile-viewport hit-area audit + correction + measurement script | apps/web (token layer + components), the verify-kit measurement script | none |
| P1-A4 adaptive heartbeat | network.state contract event + SW tiered heartbeat + eager reconnect + Config parameterization | bridge-contract (additive), phone.ts, mobile-bridge Config, server.ts timeout coordination | contract version handshake ✓ |
| P1-B1 push desktop side | approval/turn event subscription + notify frames | mobile-bridge/src/index.ts | P0 protocol ✓ |
| P1-B2 push server side | push/register route + DeviceRecord extension + FCM/APNs/Push Kit delivery | mobile-bridge-server/src/{server,store,push}.ts | contract ✓; same PR as B1 or an adjacent PR (protocol both ends synchronized, repository rule) |
| P1-B3 shell push provider | three-platform PushProvider implementation + AGC/FCM/APNs configuration | mobile/{android,ios,harmony} | B2 route |
| P1-C1 private repository | native cert three modules + cert-login + relay-cert-verifier + inject.mjs | private repository (new) | public-repository seams ✓ (§3) |
| P1-C2 police projection | dshPlus.editions.police + gate policy + isolation scanning | packages/bundle/plus/package.json, verify-plus-governance.ts | C1 package name finalized |
| P1-C3 police relay deployment | mTLS relay instance + dedicated line/VPN + CA issuance procedure | deployment repository/operations (not in monorepo runtime) | C1, M8 self-hosted relay |
| P1-D compliance materials | Data Safety draft + 4.2 capability list + privacy policy + brand parameterization | mobile/README.md, brand assets, docs | A1/B3 capabilities finalized |

Parallelism graph: A1/A2/A3/A4 in parallel (file scopes disjoint; the segments where A2 and B2 both touch mobile-bridge-server are merged by lead integration in PR order) → the B1→B2→B3 serial chain (protocol both ends synchronized in the same PR) → the C1→C2→C3 serial chain (private repository independent, fully parallel with A/B) → D summary → **centralized acceptance**.

### 7.2 Acceptance criteria (centralized acceptance, full on-device UI paths; smoke serves only as environment readiness, not evidence)

1. **Biometric lock**: on-device cold start/background-return beyond threshold on all three platforms → biometric unlock succeeds; failure/cancel → the denied recovery path; the degradation path on devices without biometric capability; police-edition cert.signChallenge triggering biometric authentication evidenced.
2. **Offline cache**: open the shell in airplane mode → cached sessions viewable read-only + the offline marker; write operations explicitly rejected; desktop revocation → all cache cleared (on-device verified); the police-edition default-off takes effect.
3. **Push three events**: on-device lock-screen/killed-process states on all three platforms receive approval-needed/done/failed notifications, tap → tunnel details; **the full HarmonyOS NEXT on-device Push Kit path**; packet capture evidences no session content in either the push payload or the relay outer layer; pushToken invalid after revocation (no more pushes received).
4. **44px**: the measurement script finds all interactive targets ≥44px (approval cards/session list/input area first) + on-device approval-operation screenshots.
5. **Heartbeat**: on-device cellular foreground/background switching for 30 minutes without a disconnect storm; foreground-return reconnect <3s; relay idle timeout coordinated with the maximum heartbeat verified.
6. **Police certificate login + isolation re-verification**: police build-machine injection → mTLS handshake succeeds (packet capture of CertificateRequest/CertificateVerify, or the fallback path's network-layer isolation evidenced) → the full certificate-login path → desktop revocation → re-login; public-repository git grep finds zero police implementation strings; public-artifact string scanning; personal/team/intranet-team projection builds exclude cert-login; the police projection's police build-machine gate PASSes.
7. **Compliance materials**: the Data Safety form draft + the 4.2 native capability list + the privacy policy text pass review (the listing action is P2, not in this acceptance).

---

## 8. ⑦ Risk list

| # | Risk | Fact/evidence | Countermeasure |
|---|---|---|---|
| 1 | Platform TLS client-certificate API differences | GeckoView onClientCertRequest officially exists; WKWebView client certificates have historical version differences; ArkWeb pending check | three-platform on-device testing listed in acceptance 6; unavailable platforms fall back to application layer + dedicated line (decision point A), not betting on a single platform's API |
| 2 | HUKS/KeyStore certificate import formats | police CA issuance PKCS12/DER compatibility with platform keystore import not measured | an import spike in P1-C1's first week; format constraints written into the CA issuance procedure |
| 3 | Domestic push reachability | FCM depends on GMS, generally absent on police domestic devices | Push Kit first (Huawei/Honor); channel-less devices degrade to foreground WS notifications, marked honestly; no aggregation SDK introduced |
| 4 | Offline-cache sensitive data | session text lands in phone cache | encrypted bucket (pairing-key derived) + cleared on revocation + TTL + police edition default off |
| 5 | Police injection drift | file:// overlay mismatched with the public-repository contract version | inject.mjs pins the public-repository commit + bridgeProtocolVersion handshake + edition gate + isolation scanning (following P0 risk 10) |
| 6 | Heartbeat vs relay timeout mismatch | after lengthening the cellular heartbeat the relay idle timeout may disconnect first | timeout ≥2×the maximum heartbeat+margin, coordination verification listed in acceptance 5; all parameters Config |
| 7 | Biometric strength | Class 2 weak biometrics can be spoofed | Android BIOMETRIC_STRONG only; iOS/HarmonyOS platform biometric APIs are themselves strong authentication; police private-key authentication binds platform strong authentication |
| 8 | Push metadata privacy | the relay/push channel sees event kinds + routing IDs | the P0 ADR-4 closed-set validation exists (parsePushRegistration/PushDeliveryRequest); packet-capture acceptance + honest Data Safety disclosure |
| 9 | 44px corrections regressing desktop | token-layer changes affect the desktop viewport | effective within mobile breakpoints + desktop screenshot comparison (verify-kit) |

---

## 9. ADR summary + review decision points

- **ADR-P1-1 Certificate login = dual layer (mTLS transport admission + externalAuth application identity)**, reusing existing seams with zero new protocol; platforms with unavailable APIs fall back to application layer + network-layer isolation.
- **ADR-P1-2 Offline = read-only cache**, no offline write queue; encrypted bucket + cleared on revocation + police default off.
- **ADR-P1-3 Push = contract ready, only implementation filled**; domestic Push Kit first, no vendor aggregation SDK introduced; payload carries zero session content (pinned by contract + packet-capture acceptance).
- **ADR-P1-4 Biometric lock = shell local lock**, not a replacement for E2EE pairing; the police edition shares the authentication window with private-key authentication binding.
- **ADR-P1-5 Heartbeat = shell native network detection as sole owner + tiered parameters Config**; no UA sniffing; background reachability relies on native push, not WS.
- **ADR-P1-6 police edition = projection declaration in the public repository, implementation entirely in the private repository**; the gate distinguishes resolvability verification by build environment, public CI verifies "public editions contain no police rows".

**Review decision points** (need lead/user ruling):
- **A. mTLS dual layer vs application layer only**: recommended dual layer (police intranet zero trust: transport layer rejects unauthorized devices + application layer fixes identity); if any platform's API proves unavailable in three-platform measurement, that platform falls back to application layer + dedicated line, not blocking the whole.
- **B. Offline read-only vs offline write queue**: recommended read-only (conflict-merge complexity reserved for P2); the alternative write queue needs a new conflict protocol, doubling the workload.
- **C. Police-edition policy**: biometric lock mandatory (recommended) + offline cache default off (recommended) + whether desktop cert login enters P1 (recommended P1 verifies the mobile chain only, desktop cert login P2).
- **D. Domestic push channels**: recommended Push Kit first + FCM overseas, no aggregation SDK; if police devices include Xiaomi/OV, vendor channels need evaluation (each one's qualification and review cost); this draft does not include them by default.
- **E. police edition profile naming and bundles trim list**: recommended profile reuses plus, bundles trimmed from the personal-edition baseline; the concrete list goes to review with the C1 package name finalization.

---

## 10. Evidence and source-reading paths

In-repository source reading (/root/projects/deepseek-harness-plus, master, 2026-12-10):
- mobile/bridge-contract/src/native-bridge.ts:16-20, :31-32, :92-113 (cert/biometric port types and unsupported/denied semantics); push-delivery.ts:11-60 (PUSH_PLATFORMS/PUSH_REGISTER_PATH/parsePushRegistration/PushDeliveryRequest); asset-root.ts.
- mobile/android/.../NativePorts.kt (PortRegistry nullable slots, PushProvider injection comment, DefaultAppPort edition field); mobile/ios/DshShell/NativePorts.swift, mobile/harmony/.../NativePorts.ets (isomorphic slots).
- mobile-bridge-server/src/server.ts:31/284/467-476 (externalAuth seam + unknown provider rejection), :444-465 (email login precedent), :624-672 (30s heartbeat/4001); store.ts:26-33 (DeviceRecord); phone.ts:161-302 (per-pair asset bucket/revocation persistence).
- mobile-bridge/src/index.ts:14/169-180/865-870 (AuthenticationProvider type/relayAuthenticator/connection.authentication registration), :1071 (revocation owner).
- packages/bundle/plus/package.json dshPlus.editions (personal/team/intranet-team, around :1348); scripts/deploy/build-personal-release.sh:189-232 (DIST_SOURCE swap + edition projection); scripts/verify-plus-governance.ts around :265 (assertEditionBundlesResolve).
- git log: #770 (P0 design draft), #779 (M1/M5/M6 contract side), #778 (M2/M3/M4 skeletons), #738 (B' disclosure).
- P0 design draft /root/projects/reports/mobile-p0-design.md (ADR-1..7, push protocol, police boundary); research report /root/projects/reports/dsh-desktop-mobile-research.md (#10402 heartbeat/44px/#11627, 4.2/Data Safety/WeChat qualification, self-hosted relay).

Evidence limits: GeckoView/WKWebView/ArkWeb client-certificate API on-device behavior, HUKS/KeyStore certificate import formats, Push Kit real-device reachability, and the 44px measurement baseline are all marked for P1 measurement; this draft makes no assertion. "Police devices are predominantly Huawei/Honor" is a scenario assumption; the actual device list is finalized with police requirements.

(Time disclosure: the task's 10min cap was exceeded by verification + drafting, already disclosed to the lead in the milestone message.)