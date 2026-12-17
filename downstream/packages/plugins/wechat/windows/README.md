# Windows bridge service runbook

English | [中文](README.zh.md)

This directory ships the Windows-side components of the WeChat connector: a Windows machine keeps a dedicated sacrificial real-name WeChat account logged in, and WeChatFerry (DLL-injection hook) exposes group messages as an HTTP service that the DSH plugin in WSL dials. The DSH process itself loads no DLL.

> Risk disclosure: automation violates WeChat terms and can restrict or ban the account. Use a dedicated sacrificial account only. Upstream WeChatFerry is archived and no longer maintained; the pinned pair below is the only verified combination.

## 1. Version pins (the verified pair; never upgrade one side alone)

| Component | Pin | Source |
|---|---|---|
| WeChat PC client | **3.9.12.51** | WCF v39.5.2 release notes name it; the installer ships in the release assets |
| WeChatFerry SDK | **v39.5.2** (sdk.dll + spy.dll) | GitHub release assets; sha256 values in install.ps1 |
| Python client | **wcferry==39.5.2.0** | PyPI (MIT) |
| Python | 3.10 recommended (wcferry requires >=3.8) | python.org |

- The upstream repository lich0821/WeChatFerry is archived (read-only); v39.5.2 is its final release, and no later fixes exist.
- PyPI also carries 39.6.0.0 (the last upload before archiving); its paired WeChat version is unverified — do not upgrade without re-verifying.
- Disable WeChat auto-update after installation (WeChat settings → about; block its update channel with the firewall when necessary).
- The plugin validates the versions `/status` reports against the pins; a mismatch refuses bridging (`version-mismatch`).

## 2. Install and start

```powershell
# Administrator PowerShell (the firewall rule needs it)
.\install.ps1 -InstallDir C:\wechat-bridge -Port 8765
# Start the service (the token prints once on first start; copy it into the DSH connect page)
C:\wechat-bridge\venv\Scripts\python.exe C:\wechat-bridge\wechat_bridge_service.py --host 0.0.0.0 --port 8765
```

1. Start the pinned WeChat PC client and log in with the sacrificial account by scanning the QR.
2. The service watcher detects the login and enables message receiving automatically.
3. Find the Windows host IP from WSL: `ip route show default` (in NAT mode the default gateway is the host IP; it can change on reboot).
4. DSH Plugins → Connectors → WeChat → connect page: enter `http://<host IP>:8765` plus the token, turn on the master switch, and whitelist groups.
5. Firewall: install.ps1 adds the inbound rule `TCP 8765 / remoteip=LocalSubnet` (covers the WSL NAT subnet). Mirrored-mode users enter `http://127.0.0.1:8765`.

Autostart (optional): create a Task Scheduler task that runs the start command at logon, or `schtasks /create /sc onlogon /tn WeChatBridge /tr "<python> <script> --port 8765"`.

## 3. HTTP contract (plugin ↔ service; every route requires `Authorization: Bearer <token>`)

| Route | Meaning |
|---|---|
| `GET /status` | `{service, mode, wechatVersion, wcfVersion, loggedIn, wxid, nickname, killSwitch}` |
| `GET /health` | Aggregated ops health: `{ok, service, mode, time, uptimeSec, wechat:{version,wcfVersion}, login:{loggedIn,wxid,nickname}, killSwitch, events:{watcherAlive,receiving,lastPollAt,lastEventAt,queued,seq,error}}`; `ok` is true only when logged in, the watcher is alive, the kill switch is off, and no error is reported |
| `GET /groups` | `[{roomId, name, memberCount}]` (available once logged in) |
| `GET /contacts` | `{contacts:[{wxid, name}]}` personal contacts, excluding `@chatroom` rows (available once logged in) |
| `GET /login/qr` | `{qrBase64}` (while logged out; comes from the WeChat client) |
| `GET /events?cursor=&timeout=` | Long-poll `{events:[{seq,id,ts,roomId,senderWxid,senderName,type,text,atList,isAtSelf,quote?,appmsg?,image?}], nextCursor}`; server-side ring buffer of 2000 |
| `POST /send` | `{roomId, text, atWxids?, atNames?, quote?}` → `{ok, msgId?, error?}`; `atWxids` accepts several wxids plus `@all` (mapped to `notify@all` on WeChatFerry and `所有人` on hook4). On hook4, `quote: {svrid?, text?}` quotes the latest message in the currently open chat through the message context menu (own messages only; not combinable with `atWxids`) and verifies the stored appmsg type 57 row carries the target `refermsg` svrid; WeChatFerry refuses quote requests |
| `POST /kill` | `{enabled}` → service-side hard stop (receiving and sending) |

Non-text content is normalized by the service: appmsg XML yields `text` lines for title/description/URL plus optional `appmsg` (`title`, `des`, `url`, `subtype`, `image`) and `quote` (`title`, `ref`); image XML keeps the `[图片]` placeholder and adds `image` (`md5`, `size`); other non-text types use placeholder labels (`[语音]`, `[视频]`, `[表情]`, `[名片]`, `[位置]`, `[其他消息]`); sysmsg XML is passed through so the plugin can parse revoke notices. The inbound direction is the plugin dialing out (long-poll); Windows-to-WSL reachability is not required. The plugin persists the cursor and resumes after restarts; a plugin-side msgId dedup set prevents duplicate replies.

## 4. Kill switch (three layers)

1. The DSH master switch `enabled=false`: stops polling, refuses the tools, and calls `/kill` to set the service-side hard stop.
2. The per-group whitelist enable bit: silences one group.
3. The service-side `/kill {enabled:true}`: an independent hard stop inside the service process, not dependent on DSH. The connect page's emergency-stop button reaches this layer directly.

## 5. Ban emergency plan

1. Immediately: turn off the master switch on the connect page (or emergency stop) — the whole chain goes silent.
2. Log out of WeChat; stop the service process (Ctrl+C sets the kill switch and closes automatically).
3. To remove the hook completely: uninstall WeChat or reinstall the official latest version (the hook DLL dies with the process; the sdk.dll/spy.dll files can be deleted).
4. A restricted or banned account: use the appeal flow inside the WeChat client; the plugin stores no WeChat password, so switching accounts only needs a new QR scan.
5. After switching to a new sacrificial account: the whitelist and group-to-session bindings can be kept; observe the new account for a few days before enabling the bridge.
6. Daily risk reduction: passive replies in whitelisted groups only; rate limiting (default minimum send interval 3s plus 0–1.5s jitter); no mass sending, marketing, or friend adding; keep the sacrificial account separate from the main account.

## 6. Version-failure plan

- Symptoms: `/status` version mismatch (version-mismatch), hook failure after a forced WeChat upgrade, SDK initialization errors.
- Handling: (1) stop everything with the kill switch; (2) reinstall the pinned version (install.ps1's WeChatSetup-3.9.12.51.exe; keep an offline copy); (3) if Tencent blocks login on the pinned version, retire this route (the connector description warns about it) and move to the compliant alternatives (the official WeCom/Feishu connectors).
- The wxauto UI-automation fallback (Apache-2.0, actively maintained, no DLL injection, supports newer WeChat): v1 ships the switch plus this runbook; the full wxauto adapter ships in a later release. Manual fallback steps:
  1. `pip install wxauto` (Windows side, separate venv);
  2. log into the WeChat client with the sacrificial account (newer versions work too);
  3. use a wxauto `WeChat()` instance: `AddListenChat(group name)` to listen, `SendMsg(group name, text)` to reply;
  4. wrap the section-3 contract yourself (or wait for the official adapter); @-detection parses UI text and is less reliable than the hook, so it needs separate acceptance.
  The plugin setting `fallback=wxauto` only declares the expectation; the service `--mode wxauto` prints guidance and exits in v1 (the adapter does not ship with v1).

## 7. Credentials and data boundary

- The WeChat login state stays entirely inside the Windows WeChat client; neither the service nor the DSH plugin touches the WeChat password or cookies.
- The service token: generated on first start, printed once, stored in `bridge-token.txt` (restrict that file's ACL yourself); the DSH side keeps it in the plugin config's secret slot and never echoes it.
- Group messages enter DSH sessions on this machine and are then sent to your configured model provider — part of the connector's risk disclosure.
- Logs never contain the token; the wxid in `/status` is the identifier group routing needs, and the UI prefers the nickname.

## 8. Supply-chain trust disclosure

- sdk.dll/spy.dll are upstream prebuilt binaries (not built by this repository); install.ps1 verifies each against the sha256 digests GitHub publishes for the release before using it.
- WeChatFerry core MIT; wcferry MIT; wxauto Apache-2.0. Upstream is archived: no security-fix commitment; using it accepts that risk.
- The upstream disclaimer ships as DISCLAIMER.md with the installation (a release asset).
