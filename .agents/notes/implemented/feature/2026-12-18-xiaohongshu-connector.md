# Agent Note: Xiaohongshu connector with QR login and model tools

Status: implemented

English | [中文](2026-12-18-xiaohongshu-connector.zh.md)

## Problem

Users want DeepSeek Harness sessions to search and read Xiaohongshu (小红书) notes, comments, and user profiles without leaving the harness. Xiaohongshu's web API is not an official public API: every request needs browser-style headers, a valid cookie jar (`a1`, `webId`, `web_session`), and signed headers (`x-s`, `x-s-common`, `x-t`, trace ids, and `x-rap-param` on search/feed). Logging in requires a QR code scanned in the Xiaohongshu mobile app and a cookie session that survives restarts. The capability also needs a way for the model to discover the tools only when a user asks for Xiaohongshu work, and a risk posture that originally kept the connector strictly read-only.

## Decision

`@sparkelf/dsh-xiaohongshu` (downstream/packages/plugins/xiaohongshu) owns the whole connector. The Host plugin `src/protocol.ts` defines `XhsClient`: it signs requests with `@ikenxuan/xhshow-ts` (`CryptoConfig.forUserAgent`, `Xhshow`, `SessionManager`), sends explicit browser headers plus the `Cookie` header, merges `Set-Cookie` headers into its jar, and maps the `{code, success, data, msg}` envelope. Read endpoints cover `search/notes` (with `x-rap-param`), `feed` (note detail), `comment/page`, `user/otherinfo` and `user_posted` (XYW signature format), and `v2/user/me` (self info and guest detection). HTTP 461/471 raise a captcha error carrying `verifytype`/`verifyuuid`, code `-100` marks the session expired, code 300012/300015 map to IP-restriction and signature errors, and HTTP 429 maps to a rate-limit message. `requestDelayMs` throttles consecutive requests.

QR login uses `login/activate` with a generated `a1`/`webId` pair, `login/qrcode/create` (`qr_type: 1`), `qrcode/userinfo` with `service-tag: webcn` (codeStatus 0/1/2/3), and `login/qrcode/status` to exchange cookies. `completeLogin` retries the status exchange and verifies the logged-in user through `v2/user/me` until it matches the confirmed `userId`, because the first completion response can still carry the guest session. `login/qrcode/create` returns the URL the mobile app scans; the client UI renders it as a QR image with `qrcode` and polls about every two seconds. The Host persists `{cookies, userId, nickname, redId, savedAt}` through `src/session.ts` under `$DSH_HOME/data/xiaohongshu/session.json` by default, using an atomic temporary-file write with mode 0600 and a 0700 directory.

The login and read surface registers nine model tools (`xhs_login_status`, `xhs_login_qr_create`, `xhs_login_qr_poll`, `xhs_search_notes`, `xhs_get_note`, `xhs_get_comments`, `xhs_get_user`, `xhs_list_user_notes`, `xhs_self_info`) with `group: 'xiaohongshu'` and `disclosure: { default: 'hidden', unlockBy: ['skill:xiaohongshu'] }`. They unlock after the bundled skill carrier `src/skill.ts` serves `skills/xiaohongshu/SKILL.md`, whose frontmatter `sections` binds `references/tools.md` to the `xiaohongshu` group. The browser half registers a `plugins.bundle.config` section that shows login state, an enable switch, the session path, a 「扫码登录」 button with QR rendering and status polling, and a 「退出登录」 button. Host routes under `/api/xiaohongshu/*` serve status, config (`enabled`, `requestDelayMs`, `requestTimeoutMs`), QR create/poll, and logout. The config master switch defaults to on, and every tool and QR route refuses while it is off. The read-only restriction was later lifted by [Xiaohongshu write actions, image publishing, and own-note management](2026-12-18-xiaohongshu-write-tools.md), which adds signed write tools and own-note management; direct messages remain unimplemented.

The plugin reads the note and user identifiers and `xsec_token` values that the API returns instead of guessing them, and `normalizeSearchResult`/`normalizeComments`/`normalizeUserInfo`/`normalizeUserNotes`/`normalizeNoteDetail`/`normalizeSelfInfo` produce compact model-facing rows. `src/protocol.ts` does not use the obsolete `v1/user/selfinfo` endpoint, which answered HTTP 200 with code `-104` during verification.

## Alternatives considered

**Drive a real browser or extract cookies from headless Chrome.** Rejected: the connector is meant to run without a browser, and a browser dependency (Camoufox/Playwright/ego) adds a large runtime, cookie-extraction fragility, and a heavier anti-bot surface. The signed HTTP client was verified from this host against a fresh QR login and a guest session.

**Wrap a Python Xiaohongshu CLI as a subprocess.** Rejected: the reference CLI confirmed the endpoint contracts and response shapes, but shipping it would add a Python runtime and a process boundary for a small endpoint set. Reimplementing the client in TypeScript with `xhshow-ts` keeps the package self-contained.

**Add publish/like/comment tools or write through a browser fallback.** Rejected for the original read-only change: the user asked for read-only tools, and write actions carry account-safety and consent risk that needs its own approval and design. That restriction was later superseded by [Xiaohongshu write actions, image publishing, and own-note management](2026-12-18-xiaohongshu-write-tools.md), which uses the signed web API rather than a browser fallback.

**Register a Connectors catalog row and profile-edition defaults in the same package change.** Deferred: those are release/edition integration surfaces owned by the release lead. The package registers its connect-page section through the existing `plugins.bundle.config` slot, which works as soon as the bundle is installed and does not require a catalog row.

**Use the `v1/user/selfinfo` endpoint for verification.** Rejected after live probing: it returned `code: -104` even with a valid cookie jar, while `v2/user/me` returned the user id and `guest: true/false`; the connector uses `v2/user/me` and treats `guest` as logged out.

## Consequences

The harness gains a dependency-free-browser Xiaohongshu reader with a durable, owner-only session file and explicit risk handling; the read-only constraint was later lifted by the write-tools note. The cost is a hard dependency on an unofficial API and on `@ikenxuan/xhshow-ts` for signing; when Xiaohongshu changes its endpoints or signature format, the connector can break until updated. The session file stores live cookies in plaintext with mode 0600, so it is only as safe as the local account; logout clears it. `get_note` and `get_comments` depend on the `xsec_token` returned with search/user-note rows, and captcha responses stop requests with a `verifytype` message instead of retrying automatically. One session is stored per `sessionPath` and there is no multi-account support.

Verification covers the protocol unit suite with mocked fetch (signing headers, cookie header, envelope/captcha errors, recorded QR-login response shapes with retry), session storage permissions and validation, tool disclosure registration, plugin routes, disabled/expired refusals, client route calls, and the skill carrier sections. A real smoke from this host creates a QR code through the connector client and asserts the returned mobile-login URL; completing a login still requires a user to scan the QR code with the Xiaohongshu app.
