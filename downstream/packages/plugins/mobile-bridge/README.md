# @sparkelf/dsh-mobile-bridge

English | [中文](README.zh.md)

An independent DeepSeek Harness mobile-connectivity plugin. It defaults to `https://www.tokensfree.eu.cc` and keeps the URL editable in Settings. The desktop dials the public relay and sends a WebSocket heartbeat at a configurable interval (`heartbeatMs`, default 30 seconds, plus random jitter) to keep long browsing sessions connected; when no protocol pong arrives within twice the largest interval (`heartbeatMs` + `heartbeatJitterMs`), the desktop terminates the half-open tunnel and the reconnect policy rebuilds it, while a phone reaches the local Harness through a one-time pairing QR. HTTP and Harness application WebSocket traffic are end-to-end encrypted; the relay reads only the outer device-routing id and forwards ciphertext. The borderless phone login uses the official DeepSeek brand, supports Chinese/English, light/dark themes, a visible dark-theme grid, and in-page camera scanning. The scanner requests a high-resolution rear-camera stream and, when supported, lowers exposure, scores each available focus distance once, and locks the sharpest setting. Decoder selection follows browser capabilities: `qr-scanner` integrates native `BarcodeDetector`, while other browsers lazy-load ZXing-C++ WASM only after the user opens the camera. Both paths outline the detected QR, and the initial page downloads no decoder JavaScript or WASM. The phone confirms Service Worker control before consuming a one-time ticket. The desktop controls how many days a phone remains signed in after closing the browser; the default is seven days.

The package owns both halves of the capability: the Host provides the outbound tunnel and status route; the Client registers Mobile Bridge through the Harness `settings.section` Slot. The settings section edits the server URL, local port, optional passphrase, owner email, scan-time email second factor, and independent startup/reconnect policies, provides explicit connect/disconnect actions, and continuously displays the pairing QR with its six-character code. The passphrase is write-only: the page shows whether one is configured, an empty save preserves it, and entering a new value replaces it. Text and number fields save when editing finishes, while toggles save immediately after each change. Editing and toggle changes remain available during a save; connect, disconnect, and refresh wait for the latest draft to persist and do not run after a save failure. Persistence completes independently of the live connection status stream. The ticket refreshes before expiry or immediately after a successful pairing while a visible progress state replaces the stale QR; when the relay answers a refresh with `401 bridge is offline`, its authoritative statement that the registry holds no live tunnel, the desktop re-registers immediately instead of retrying until the ticket expires. The paired-device list shows live state, IP address, first pairing, and last connection time, and the desktop can take one device offline without affecting the others or the next ticket; the revoked phone suspends all Harness tunnel requests and opens an offline notice with a scan-again action over the current Harness page; when no page is open, the next visit still shows the rescan page. No standalone HTML configuration panel is shipped. When another Harness instance takes over the same persisted desktop identity, the relay closes the old connection with `4001 desktop reconnected`; the old instance remains disconnected instead of competing for ownership, while phone requests and event streams continue through the new instance.

The plugin is also an official connector: the Host registers a Mobile Bridge account with the official `connectorAccounts` registry, the Connectors tab on the Plugins page lists a Mobile Bridge row pinned to the plugin's own release cycle, and the row opens a detail page with Install, the enable switch, and the configuration-and-account entry. The account section shows the tunnel state, relay address, and paired-device count; its connect/disconnect actions reuse the settings section's relay actions and add no transport. The personal edition pre-mounts the bundle; the team and intranet-team editions keep it unmounted, and the row reads as installable there.

Remote DOM diagnostics are disabled by default and changing the setting does not rebuild the mobile tunnel. After enabling it, reopening an already paired phone page starts capture without another scan. Only a phone reaching Harness through an end-to-end encrypted tunnel emits a bounded geometry snapshot after page load and layout-affecting user events. A snapshot includes the viewport plus role, aria label, class names, data-attribute names, rectangles, and computed layout for visible interactive elements and a few ancestors; it excludes conversation text, input values, and URL queries. The Host keeps only the latest in-memory snapshot per device, projects its viewport, element count, and time in the paired-device row, and exposes the full data to local AI at `GET /mobile/bridge/diagnostics`. Disabling the setting stops capture and clears every snapshot immediately.

### Install

```sh
dsh plugin --profile web add @sparkelf/dsh-mobile-bridge@0.2.11
```

The package's `dsh.bundle` mounts the Host plugin and `dsh.client` loads the browser settings section. The phone injects only the application WebSocket facade; each Harness surface retains ownership of its responsive styles. Disabling or removing the bundle removes the routes, connection, and settings navigation entry together.

`0.2.10` registers and observes its namespace directly through the public Settings service and uses DSH alpha.2's slash Remote routes with the `payload.args` wire format; it has no runtime dependency on the Settings helper exports removed in alpha.2.

### Configuration

| Field | Meaning |
|---|---|
| `serverUrl` | HTTPS URL of the public mobile bridge server |
| `localPort` | Local Harness Web port |
| `userKey` | Optional passphrase; when set, the phone must enter it after scanning |
| `ownerEmail` | Inbox for scan-time email verification |
| `emailTwoFactor` | Require an email code after scanning |
| `sessionDays` | Days a phone remains signed in after closing the browser; defaults to 7, range 1-365 |
| `autoConnect` | Connect on startup |
| `autoReconnect` | Reconnect after disconnection |
| `domDiagnostics` | Allow bounded DOM geometry reports from paired phones; disabled by default |
| `heartbeatMs` | Desktop→relay ping interval in ms; defaults to 30000, applies live without rebuilding the tunnel |
| `heartbeatJitterMs` | Random extra delay ceiling per desktop ping in ms; defaults to 5000 |
| `offlineCache` | Phone offline read-only encrypted cache; defaults on, the police profile turns it off |
| `offlineCacheSessions` | Sessions kept in the offline cache; defaults to 5 |
| `offlineCacheMessages` | Messages kept per cached session; defaults to 50 |
| `offlineCacheTtlDays` | Offline cache lifetime in days; defaults to 7 |
| `phoneHeartbeatWifiMs` | Phone SW Wi-Fi heartbeat tier in ms; defaults to 30000, shipped in the pairing QR |
| `phoneHeartbeatCellularMs` | Phone SW cellular heartbeat tier in ms; defaults to 50000, shipped in the pairing QR |
| `phoneHeartbeatJitterMs` | Phone heartbeat random jitter ceiling in ms; defaults to 10000 |

The desktop observes approval requests (an `approval/request` waterfall observer) and turn ends (`completed`/`error`) and sends one kind-level notify frame per paired device: the outer closed `{kind}` hint triggers the relay's native push (FCM/APNs/Push Kit), while the E2EE blob carries the full event for the foreground in-app banner; subagent sessions and auto-approvals never notify. The phone-side biometric lock, offline read-only cache, and tiered heartbeat are documented in the bridge-contract README (`mobile/bridge-contract/README.md`) and the mobile P1 design.
