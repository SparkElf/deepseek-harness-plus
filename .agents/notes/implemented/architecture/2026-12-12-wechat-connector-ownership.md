# Agent Note: The WeChat group bridge is one Plus connector package

Status: implemented

English | [中文](2026-12-12-wechat-connector-ownership.zh.md)

## Problem

A WeChat group bot needs a personal-account hook on a Windows machine (WeChatFerry over a pinned WeChat PC client), while DSH runs in WSL. The harness already has two connector-shaped layers: the account connectors on the Connectors tab, and the experimental IM bot stack (`dsh-im` + `dsh-im-connector` + platform adapters). Placing the bridge in the wrong layer either drags an unpublished experimental composition into shipped profiles or splits one capability across two owners. The upstream hook is also archived, so the capability needs an explicit version-pin and risk posture rather than an assumption of upstream maintenance.

## Decision

`@sparkelf/dsh-wechat` (downstream/plugins/wechat) owns the whole capability: the Host bridge client and state machine, the per-group session routing, the four `wechat_*` tools, the connect-page routes, the connector account registration, the settings schema, the `wechat_bridge` storage domain, the Windows service script and installer under `windows/`, and the bilingual documentation. One Cordis lifecycle carries every registration; disable and removal withdraw them together and set the service-side kill switch best-effort.

The package publishes to npm on its own release cycle; the Connectors catalog row pins `installVersion`. The Plus personal edition ships and enables the bundle by default (`dshPlus.editions.personal` bundles/packages plus its `profile.dependencies` pin); team, intranet-team and police editions do not mount it. The master switch and the group whitelist remain explicit user choices, and an empty whitelist denies everything. The SparkElf Plus release owner is the named maintainer. The only cross-package surface is the catalog row (copy, icon, locale keys) in `client-ui-connectors` plus its Plus residual patch.

The plugin dials out to the Windows service (long-poll inbound, POST outbound) so NAT-mode WSL needs no Windows-to-WSL reachability. Inbound admission requires a whitelisted enabled group, a text message that @s the logged-in account, and the master switch; message ids deduplicate across restarts. Each group binds one persistent DSH session through `sessionController`/`agents` public surfaces with webhook source attribution (`provider: 'wechat'`); replies are captured from the session event feed and sent under a shared minimum-interval rate limiter. The service-reported WeChat and SDK versions are validated against configurable pins (default 3.9.12.51 + 39.5.2); a mismatch refuses bridging and stays visible. The risk disclosure (ToS violation, ban risk, sacrificial account, archived upstream, model-provider data flow) appears in the catalog description, the connect-page banner, and the README.

## Alternatives considered

**Register a WeChat platform on the experimental IM connector.** Rejected: `dsh-im` and its bot stack are not on the Plus release line (the DataOps IM wrapper pins a third-party republish to use them), mounting them pulls an experimental composition into personal profiles, and their management surface is the Bots page rather than the Connectors catalog the user asked for. The bridge reuses the same public session seams instead, at the cost of owning its minimal admission, dedup, and retry logic.

**Web WeChat proxy or protocol-pad impersonation.** Rejected by the user: web login is broadly disabled, and protocol pads carry a heavier gray-market supply chain with faster bans. The official WeCom/Feishu/DingTalk connectors were presented as the ToS-compliant alternatives; the user explicitly chose the sacrificial personal-account route and accepted the ban and version-failure plans.

**A full wxauto UI-automation adapter in v1.** Rejected for scope: v1 ships the fallback switch and the manual runbook; the second transport doubles the surface and its @-detection needs separate acceptance. The adapter is deferred to a later release.

## Consequences

The capability has one owner and one uninstall path, and shipped profiles stay untouched until a user opts in four times. The price is self-owned admission/dedup/retry logic that the IM host would otherwise provide, and a hard dependency on an archived upstream: when the pinned WeChat version stops accepting logins, the route retires rather than waits for a fix. Uninstall cleanup is an explicit purge endpoint plus a documented manual path, because a Cordis dispose cannot distinguish disable from removal and clearing durable state on every dispose would wipe the whitelist on each restart. Real-device acceptance (sacrificial account + Windows machine) is pending; the mock suite covers the closed inbound loop, kill switch, version pin, reconnect dedup, credential redaction, and session persistence.
