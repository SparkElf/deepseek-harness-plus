# @sparkelf/dsh-xiaohongshu

English | [中文](README.zh.md)

A read-only Xiaohongshu (小红书) connector for DeepSeek Harness. The Host plugin talks directly to the Xiaohongshu web API without a browser: it signs requests with `@ikenxuan/xhshow-ts`, keeps a signed cookie jar, and stores the login session under `$DSH_HOME/data/xiaohongshu/session.json` (mode 0600). Users log in by scanning a QR code with the Xiaohongshu mobile app on the plugin's connect page or through the `xhs_login_qr_create` / `xhs_login_qr_poll` model tools. After login, hidden model tools unlock through the bundled `xiaohongshu` skill for note search, note detail, comments, user profiles, and own-account info. **Unofficial web API: endpoints may change without notice, and automated access at high frequency can trigger captcha challenges or account restrictions. The connector never publishes, likes, comments, or follows.**

### Install

```sh
dsh plugin --profile web add @sparkelf/dsh-xiaohongshu@0.1.0
```

The package's `dsh.bundle` mounts the Host plugin and `dsh.client` loads the connect-page section. Installing the bundle registers the `/api/xiaohongshu/*` routes, the `xiaohongshu` skill provider, and the nine model tools. Disabling or removing the bundle withdraws tools, routes, and the skill provider together.

### Configuration

| Field | Meaning |
|---|---|
| `enabled` | Master switch; when false the model tools and QR login routes refuse requests while the saved session is kept. Defaults to true. |
| `sessionPath` | Session file path; empty uses `$DSH_HOME/data/xiaohongshu/session.json`. Read at plugin start. |
| `requestDelayMs` | Minimum interval between Xiaohongshu API requests in milliseconds; defaults to 1200. |
| `requestTimeoutMs` | Per-request timeout in milliseconds; defaults to 20000. |

### QR login

1. `xhs_login_qr_create` (or `POST /api/xiaohongshu/login/qr`) starts a fresh guest identity with generated `a1` / `webId` cookies, calls `login/activate`, and requests `login/qrcode/create`. It returns the `qrUrl` to render as a QR code plus `qrId` and `code`.
2. Scan the QR code with the Xiaohongshu mobile app and confirm the login on the phone.
3. Poll through `xhs_login_qr_poll(qr_id, code)` (or `POST /api/xiaohongshu/login/qr/poll`) about every two seconds. `status` moves from `waiting` to `scanned` to `confirmed` (or `expired`, which needs a new QR code). On `confirmed` the connector calls `login/qrcode/status`, retries briefly until the returned session belongs to the confirmed `userId` (verified with `GET /api/sns/web/v2/user/me`), saves the cookie jar with mode 0600, and reports the account.
4. `POST /api/xiaohongshu/logout` clears the stored session and returns to a fresh guest identity.

The connect page shows the current login state (nickname, user id, Xiaohongshu ID or 未登录), the enable switch, the session file path, a 「扫码登录」 button that renders the QR image and polls every ~2 seconds with 已扫码待确认 / 登录成功 feedback, and a 「退出登录」 button.

### Tools and skill

Nine tools are registered with `group: 'xiaohongshu'` and `disclosure: { default: 'hidden', unlockBy: ['skill:xiaohongshu'] }`; they appear after the bundled skill's `references/tools.md` is read (the frontmatter `sections` binds that reference to the `xiaohongshu` group):

- `xhs_login_status` — read login status; verifies an existing session live and clears an expired one.
- `xhs_login_qr_create` / `xhs_login_qr_poll` — start and poll a QR login.
- `xhs_search_notes` — search notes by keyword with paging, sort, and note-type options; rows carry `id`, `xsecToken`, author, and engagement counts.
- `xhs_get_note` — read one note's detail (body, tags, image URLs, video URL); pass the `xsec_token` from a search or user-notes row.
- `xhs_get_comments` — read one page of comments with author, likes, IP location, preview sub-comments, `cursor`, and `hasMore`.
- `xhs_get_user` — read a user's public profile and interaction statistics.
- `xhs_list_user_notes` — list a user's posted notes with `xsecToken` for follow-up calls.
- `xhs_self_info` — read the logged-in account's own profile.

All read tools require `enabled=true` and a logged-in session; failures use Chinese diagnostics that distinguish disabled, not logged in, expired session, captcha (`verifytype`), rate limiting (HTTP 429), and unsupported endpoint (code -1). There are no write tools (no publish, like, comment, follow, or message).

### Session storage and signing

The Host plugin persists `{ cookies, userId, nickname, redId, savedAt }` as JSON at the session path. Writes go through a temporary file, `chmod 0600`, and an atomic rename; the parent directory is created with mode 0700. Cookies are merged from every `Set-Cookie` response header. Requests send the signed headers from `@ikenxuan/xhshow-ts` (`x-s`, `x-s-common`, `x-t`, `x-b3-traceid`, `x-xray-traceid`, `x-mns`, `xy-direction`, plus `x-rap-param` for search/feed) alongside explicit browser headers, `Cookie`, and `service-tag: webcn` on QR polling. User profile and user-notes endpoints use the XYW signature format; search and feed use x-rap-param. HTTP 461/471 raise a captcha error, envelope code -100 marks the session expired, and code 300012/300015 map to IP-restriction and signature errors.

### Known limitations

- Read-only by design; publishing, liking, collecting, commenting, following, and messaging are not implemented.
- The Xiaohongshu web API is unofficial and may change or require additional verification at any time; a guest session cannot read note search, feed, comments, or user profiles.
- `xhs_get_note` and `xhs_get_comments` rely on the `xsec_token` returned with search or user-notes rows; calls without it may be rejected or return no items.
- QR codes expire after roughly four minutes; `xhs_login_qr_poll` must be called while the QR code is valid.
- One login session is stored per configured `sessionPath`; there is no multi-account support.
- The connector does not integrate an HTML fallback for endpoints that reject the API, and it does not mount itself into any profile edition or Connectors catalog row; install the bundle explicitly or let a profile ship it.
- Please keep request volume low; the built-in request delay is a minimum, not permission for bulk scraping.