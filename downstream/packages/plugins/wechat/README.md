# @sparkelf/dsh-wechat

English | [中文](README.zh.md)

A WeChat group-chat connector for DeepSeek Harness. A Windows machine runs a pinned WeChat PC client (3.9.12.51) logged in with a dedicated sacrificial account, plus the WeChatFerry hook (v39.5.2) behind a small HTTP service that ships in `windows/`. An experimental `hook4` mode targets WeChat PC 4.2.1.53: the bridge service starts with `--mode hook4 --key-file <key file>` and reads the local SQLCipher message databases to receive group messages (group list, @ detection, login state); sending temporarily rewrites the session target and uses background UI delivery (requires the thisprobe hook; see `windows/HOOK4-README.zh.md`). The plugin dials out to that service, long-polls group messages, and admits only messages that @ the bot in a whitelisted, enabled group while the master switch is on. Each admitted message reaches one persistent DSH session per group through the official auto-resume delivery shape; the turn's reply is sent back to the group, @ the sender by default, under a minimum-interval rate limit with jitter. The Connectors tab lists a 微信 row pinned to this package's own release cycle; the connector page configures the endpoint and token, shows login state and the login QR, manages the group whitelist, and carries the master kill switch plus a service-side emergency stop. **Risk disclosure: this automation violates WeChat terms and can restrict or ban the account; use a sacrificial account only. Upstream WeChatFerry is archived and no longer maintained; a WeChat upgrade can break the hook. Group messages enter DSH sessions on this machine and are sent to your configured model provider.**

### Install

```sh
dsh plugin --profile web add @sparkelf/dsh-wechat@0.1.0
```

The Connectors tab's Install button resolves the same pinned spec from npm. The package's `dsh.bundle` mounts the Host plugin and `dsh.client` loads the connect-page section. The Plus personal edition ships and enables the bundle by default (listed in its profile bundles and packages; the team edition does not mount it). The master switch (`enabled`) still defaults to off with an empty whitelist that denies every group and private chat; a profile that does not ship it installs it explicitly. Disabling or removing the bundle withdraws the tools, routes, account, and slot entries together and sets the service-side kill switch best-effort.

### Configuration

| Field | Meaning |
|---|---|
| `endpoint` | HTTP base of the Windows bridge service; WSL NAT uses the Windows host IP (default-gateway), mirrored mode uses `127.0.0.1` |
| `token` | Shared bearer token the service prints once on first start; write-only, never echoed |
| `enabled` | Master kill switch; off stops polling and sending and refuses the tools; defaults to false |
| `fallback` | Transport expectation: `off` (WeChatFerry hook) or `wxauto` (manual runbook; the full adapter ships later) |
| `pinnedWechatVersion` | Required WeChat PC client version; defaults to `3.9.12.51` |
| `pinnedWcfVersion` | Required WeChatFerry SDK version; defaults to `39.5.2` |
| `pollTimeoutMs` | Long-poll hold time in ms; defaults to 25000 |
| `replyTimeoutMs` | Reply wait per message in ms; defaults to 300000; a timeout sends nothing |
| `sendMinIntervalMs` | Minimum interval between outbound sends in ms; defaults to 3000 |
| `sendJitterMs` | Random extra delay ceiling per send in ms; defaults to 1500 |
| `atSender` | Whether group replies @ the sender; defaults to true |
| `sessionCwd` | Default working directory for new group sessions; empty uses the deployment default |
| `sessionAgentId` | Default bot/agent id for new group sessions; when set the session is created with both `agentId` and `agentPreset`; empty falls back to the legacy preset path |
| `sessionPreset` | Legacy default agent preset for new group sessions, used only when `sessionAgentId` is empty; empty uses the deployment default |
| `messageCachePerRoom` | Bounded message cache per group; defaults to 200 |
| `auditLog` | Append one JSONL line per connector operation; defaults to false (off) |
| `auditLogPath` | Audit JSONL file path; empty uses `$DSH_HOME/wechat-audit.jsonl` (or `~/.dsh/wechat-audit.jsonl` when `DSH_HOME` is unset) |

### Windows bridge service

`windows/` ships the service script, a pinned installer (`install.ps1`, sha256-verified release assets), and the runbook (`windows/README.md`): version pins, firewall scoping to the WSL subnet, autostart, the ban emergency plan, the version-failure plan, and the manual wxauto fallback. The service reports the detected WeChat and SDK versions on `/status` and exposes `GET /health` aggregating service, WeChat/login, and events-loop health; the plugin refuses bridging on any pin mismatch (`version-mismatch`) and keeps the refusal visible on the connector page. The plugin never loads the DLL; only the Windows service process does, through the pinned `wcferry` client. The Windows-side procedure is verified against the upstream client source; real-device acceptance awaits a sacrificial account and a Windows environment.

### Connect page

The connector page opens with the risk disclosure, then the bridge status (phase, account nickname, versions, transport mode, whitelisted chat count, failure reason), the endpoint/token form, the master switch, the operation-audit toggle (off by default) with its log path field, the fallback selector, per-group session defaults, the login QR while logged out, and the group whitelist merged from the service's live group list. The whitelist card also has a personal-wxid field and add button for one-to-one chats: a whitelisted personal wxid admits every text message without an @-mention. Each whitelisted row shows its bound session id with Open session (selects that session in the shell) and Reset session (clears the room-session binding so the next message creates a fresh session; the old session record stays) buttons, plus a per-room Agent dropdown that overrides the global Agent setting and clears the current binding when changed so the next message binds the new agent. The global Agent and legacy preset fields are dropdowns fed by the bot-agent list and the deployment preset roster; hidden bots are omitted, a stored value missing from the roster stays selectable, the fields fall back to manual ID entry when a roster is unavailable, and the preset is disabled while an Agent is selected. The emergency-stop button sets the service-side kill switch directly. The account section registered with the official `connectorAccounts` registry shows the same state on the Plugins and Connectors pages and drives the same connect/disconnect actions.

### Group routing and tools

One persistent DSH session per whitelisted group or personal wxid: the first admitted message creates the session (configurable agent id, legacy preset fallback, and working directory, per-group overrides), stores the binding in the `wechat_bridge` storage domain, and later messages resume it; a deleted session rebinds a new one. Inbound delivery reuses the webhook source attribution (`provider: 'wechat'`), so no session-format change is involved. Appmsg (type 49) events expose their parsed XML title, description, target URL, numeric subkind, and `refermsg` quote facts, with title/description/URL joined into the delivered text; image events parse `md5` and byte-size facts from `<img>` attributes alongside the `[图片]` placeholder; other non-text events surface placeholder labels (`[语音]`, `[视频]`, `[表情]`, `[名片]`, `[位置]`). Revokemsg sysmsg events surface as cached type `revoke` without starting a turn. Message ids deduplicate across restarts via the persisted poll cursor and a bounded seen-id set. Five tools serve the model: `wechat_send_group_message` (accepts several `at_wxids` entries plus `@all`, and the `at_all` shorthand; entries pass to the bridge which maps `@all` to its transport token; optional `quote_msg_id`/`quote_text` quote the latest message in the room on the hook4 transport, where the target chat must be open and quoting cannot be combined with mentions), `wechat_list_groups`, `wechat_read_group_messages` (the bounded bridge cache, not the full WeChat history), `wechat_get_login_status`, and `wechat_bind_group_agent` (binds a group or personal wxid to an agent id, adding a missing whitelist entry when the room is reported by the bridge or an explicit `name` is given; a changed agent clears the room's session binding while the same agent keeps it). All five are registered with `group: 'wechat'` and `disclosure: { default: 'hidden', unlockBy: ['skill:wechat'] }`, and unlock after the bundled `wechat` skill's `references/tools.md` is read. `GET /api/wechat/health` returns a small plugin health summary. Sends refuse while the bridge is disabled or not running, and manual sends share the inbound reply rate limiter.

### Operation audit

`auditLog` defaults to false and writes nothing until enabled on the connector page or in config. When on, the plugin appends one JSON line per operation to `auditLogPath` (default `$DSH_HOME/wechat-audit.jsonl`, falling back to `~/.dsh/wechat-audit.jsonl`). Records carry `time` (ISO-8601), `action` (`send`, `inbound`, `revoke` for inbound revoke notices, `whitelist.add`/`remove`/`enable`/`disable`/`reset`/`setAgent`, `config.update`), and optional `roomId`, `agentId`, `text` (first 200 characters), `atWxids`, `quote`, `msgId`, `fields` (changed config keys for `config.update`), `ok`, and `error` on failure. Config updates record changed field names only, never values such as the service token. Writes are asynchronous and best-effort in submission order: a missing or unwritable file logs a warning and never fails or delays a send, whitelist edit, or config update. The plugin does not expose `send_image`, `send_file`, or an outbound `revoke` operation yet, so only operations it performs are recorded; operations inside the bridge service are not audited.

### Known limitations

- Upstream WeChatFerry is archived (final release v39.5.2, WeChat 3.9.12.51); no upstream fixes exist for newer WeChat versions. The `hook4` mode targets WeChat 4.2.1.53; sending relies on target rewrite + background UI delivery (see `windows/HOOK4-README.zh.md`) and has not yet been end-to-end verified against a real group @ round-trip.
- The wxauto fallback ships as a configuration switch plus the manual runbook; the full second adapter is deferred to a later release.
- `wechat_read_group_messages` returns only messages observed while the bridge ran, bounded per room.
- Inbound non-text messages surface as placeholder labels (`[图片]`, `[语音]`, `[视频]`, etc.) and media files are not downloaded; voice/video sending is not implemented. Only hook4 mode exposes experimental `/send_image` and `/send_file` clipboard routes. WeChat 4 `.dat` image decryption is not implemented: the file-format algorithm is unverified without a live database, so only the XML `md5`/size facts are parsed.
- Outbound quoting is hook4-only and limited: `/send` accepts `quote: {svrid?, text?}` and the tool exposes `quote_msg_id`/`quote_text`, but the hook4 UI automation only quotes the latest message in the currently open chat, only locates the logged-in account's own green bubble, cannot combine with `at_wxids`/`at_all`, depends on the pinned WeChat 4.2.1.53 Chinese context-menu layout (「引用」 is the ninth item), and verifies the resulting database row (appmsg type 57 with the target `refermsg` svrid). The WeChatFerry transport refuses quote requests because its `send_xml` has no verified refermsg contract.
- Every member of a whitelisted group shares that group's session context; the group itself is the privacy boundary.
- Uninstall cleanup runs through `POST /api/wechat/purge` while installed (or the documented manual path); a plain disable keeps the whitelist and bindings, and group sessions themselves are user data and are never deleted by the plugin.
- Two processes sharing one `$DSH_HOME` would both poll the service; run one bridge per deployment.
- Connector-page edits take effect immediately and persist through the settings service; until the assembled config catches up, a session edit takes precedence over the stock settings form's value for the same key.
