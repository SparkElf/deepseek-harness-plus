# Agent Note: Mobile bridge service selection, pairing-code login, and session-read revalidation

Status: implemented

English | [中文](2026-12-18-mobile-bridge-service-select-pair-code-cache.zh.md)

## Problem

The phone landing page at `/bridge/` only exposed QR scanning until a stored pair existed, so a fresh phone could not choose another relay or pair from the six-character code shown on the desktop. The desktop kept the E2EE pairing secret only inside the QR payload, so the pairing-code field required a prior scan. Separately, cold starts pulled the full session list and repeated identical session reads over the relay even when the desktop value had not changed, while history itself was already bounded by `session/follow` snapshots and `session/page` backward cursors.

## Decision

**Service selection.** The landing page renders a bridge-service selector defaulting to `tokensfree` (`https://www.tokensfree.eu.cc`), with a custom `http(s)` origin input. The client accepts only a scheme of `http`/`https`, a non-empty host, no credentials, and no path beyond `/bridge`; it normalizes to the origin and navigates to `<origin>/bridge/`. Display text uses `textContent`, never injected HTML. The selection is stored under `dshmb-bridge-url` in the page's own localStorage.

**Pair-code login.** The desktop derives a key from the pairing code (PBKDF2-SHA256, 100,000 iterations, fixed salt, code bound as AES-GCM AAD), seals the same phone-side payload carried by the QR (`s`, `u`, `c`/`b`, optional empty-passphrase marker `k`, cache/heartbeat fields, `exp`) with AES-256-GCM, and uploads it to the relay's ticket through `POST /bridge/api/bridge/secret` authenticated by the desktop's bridge credentials. The relay stores the ciphertext only on the live, unused ticket; `POST /bridge/api/pair/code` returns it only after `liveTicket(code)` succeeds (bridge online, unused, unexpired), and the phone decrypts it locally before proceeding through the unchanged `registerSw` → `/api/login/bridge` flow (including the email two-factor challenge). Rotation issues a new ticket and drops the old sealed secret; consumption marks the ticket used. The existing QR payload is unchanged and older relays/desktops degrade to QR-only pairing (`pairing code requires QR scan`).

**Honest security limit.** The relay issues and validates the pairing code, so a malicious or compromised relay knows the code and can open the sealed secret while the ticket is live. The six-character code (24 bits, about 16.7 million values) and five-minute lifetime also bound offline-guessing strength; PBKDF2 slows but does not defeat that attack. QR pairing remains the stronger channel, and eliminating this trust assumption needs an interactive PAKE/ECDH exchange (deferred).

**Session-read cache/incremental.** The SW keeps its per-pair encrypted snapshots of `session/list`, `session/page`, and `session/events`, and now sends `x-dsh-rpc-etag: 1` on those reads. The Connection RPC host computes an opt-in ETag over the handler result only (never over `rpcId`), answers `If-None-Match` matches with 304, and the desktop relay forwards the ETag response header. The SW stores the ETag and a request-semantics fingerprint (payload without `rpcId`) beside each snapshot; it sends `If-None-Match` only when the fingerprint matches the current request, and on 304 replays the cached decrypted envelope with the current `rpcId`. Changed values return a new ETag and refresh the snapshot. Pair rotation renames the per-pair buckets (old ones deleted), device revocation (4003) clears all `dshmb-*` buckets, and TTL expiry drops snapshots. History was already incremental: `session/follow` streams a bounded opening snapshot plus live events, and `session/page` pages backward by `beforeSeq`; no full-history fetch was added.

**Shell note.** The Android shell's native-port origin gate remains pinned to its configured relay/direct origin, so switching relay inside the page keeps the web UI usable but leaves native push/biometric ports off until the shell is launched with that `relayUrl`.

## Alternatives considered

**Relay-side ECDH/PAKE exchange.** It could preserve blindness against a malicious relay but adds an interactive protocol, desktop key endpoints, and state changes beyond this change; the sealed-code approach is simpler and documented as a deliberate tradeoff.

**Caching full session payloads in the SW without validation.** Serving stale session lists or pages online would hide new/removed sessions; opt-in ETag revalidation keeps freshness while avoiding repeated full transfers.

**Persisting the session list inside the web client.** A second client-side persistence layer would duplicate the SW's per-pair encrypted cache ownership and pair-revocation cleanup; the SW + RPC ETag seam stays contained to the tunnel.
