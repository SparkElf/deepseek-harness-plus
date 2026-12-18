# @sparkelf/dsh-xiaohongshu

English | [中文](README.zh.md)

A Xiaohongshu (小红书) connector for DeepSeek Harness with read tools and user-authorized write actions. The Host plugin talks directly to the Xiaohongshu web and creator APIs without a browser: it signs requests with `@ikenxuan/xhshow-ts`, keeps a signed cookie jar, and stores the login session under `$DSH_HOME/data/xiaohongshu/session.json` (mode 0600). Users log in by scanning a QR code with the Xiaohongshu mobile app on the plugin's connect page or through the `xhs_login_qr_create` / `xhs_login_qr_poll` model tools. After login, hidden model tools unlock through the bundled `xiaohongshu` skill for note search, note detail, comments, user profiles, like/collect/comment/follow actions, image-note publishing, and own-note management; when Xiaohongshu answers HTTP 461/471 with a rotation-captcha challenge, `xhs_captcha_solve` downloads the two redcaptcha images for inspection and submits the solved angle. **Unofficial web API: endpoints may change without notice, and automated access at high frequency can trigger captcha challenges or account restrictions. Write actions run only when the user explicitly asks; captcha assistance is limited to solving the challenge the user is currently facing.**

### Install

```sh
dsh plugin --profile web add @sparkelf/dsh-xiaohongshu@0.1.0
```

The package's `dsh.bundle` mounts the Host plugin and `dsh.client` loads the connect-page section. Installing the bundle registers the `/api/xiaohongshu/*` routes, the `xiaohongshu` skill provider, and the 23 model tools (9 login/read tools, 13 write/management tools, and 1 captcha tool). Disabling or removing the bundle withdraws tools, routes, and the skill provider together.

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

All 23 tools are registered with `group: 'xiaohongshu'` and `disclosure: { default: 'hidden', unlockBy: ['skill:xiaohongshu'] }`; they appear after the bundled skill's `references/tools.md` is read (the frontmatter `sections` binds that reference to the `xiaohongshu` group):

- `xhs_login_status` — read login status; verifies an existing session live and clears an expired one.
- `xhs_login_qr_create` / `xhs_login_qr_poll` — start and poll a QR login.
- `xhs_search_notes` — search notes by keyword with paging, sort, and note-type options; rows carry `id`, `xsecToken`, author, and engagement counts.
- `xhs_get_note` — read one note's detail (body, tags, image URLs, video URL); pass the `xsec_token` from a search or user-notes row.
- `xhs_get_comments` — read one page of comments with author, likes, IP location, preview sub-comments, `cursor`, and `hasMore`.
- `xhs_get_user` — read a user's public profile and interaction statistics.
- `xhs_list_user_notes` — list a user's posted notes with `xsecToken` for follow-up calls.
- `xhs_self_info` — read the logged-in account's own profile.
- `xhs_like_note` / `xhs_unlike_note` — like or unlike a note.
- `xhs_collect_note` / `xhs_uncollect_note` — collect or uncollect a note.
- `xhs_comment_note` — post a comment on a note, or reply to a comment when `target_comment_id` is given.
- `xhs_delete_comment` — delete one of the logged-in account's own comments.
- `xhs_like_comment` / `xhs_unlike_comment` — like or unlike a comment.
- `xhs_follow_user` / `xhs_unfollow_user` — follow or unfollow a user.
- `xhs_publish_note` — publish an image note by reading local JPG/JPEG/PNG files (1–18), uploading them through creator upload permits and COS PUT, resolving optional topics, and creating the note through `/web_api/sns/v2/note`; returns the created `noteId` and note URL.
- `xhs_my_notes` — list the logged-in account's own notes; tries the creator platform first (`/api/galaxy/v2/creator/note/user/posted`, legacy `/api/galaxy/creator/note/user/posted` on HTTP 404) and falls back to the web profile endpoint (`source: "web"`).
- `xhs_delete_note` — delete one of the logged-in account's own notes through `/api/galaxy/creator/note/delete`; returns an explicit error that deletion is unconfirmed when the endpoint rejects the request or is unavailable.
- `xhs_captcha_solve` — register a redcaptcha rotation captcha, return local image paths and an optional programmatic angle guess, then submit the clockwise alignment angle.

Write tools require explicit user intent encoded in their descriptions: comment content must come from the user, delete actions must be confirmed first, and publishing is public unless `private: true` is explicitly requested. Delete note and delete comment are irreversible; publish validates title length (≤20), body length (≤1000), image count (1–18), image format, and topic count (≤10). Write and read tools all require `enabled=true` and a logged-in session; `xhs_captcha_solve` requires only `enabled=true` (not a logged-in session), so a QR-login poll that raises 461/471 can be solved too. Failures use Chinese diagnostics that distinguish disabled, not logged in, expired session, captcha (`verifytype`/`verifyuuid`), rate limiting (HTTP 429), unsupported endpoint (code -1), and creator-platform authorization or unconfirmed deletion. Video note publishing, drafts, note editing, and direct messages are not implemented.

### Captcha assist

When Xiaohongshu answers HTTP 461/471 with `verifytype`/`verifyuuid` headers, the model calls `xhs_captcha_solve` without an angle. The connector registers a challenge with `POST /api/redcaptcha/v2/captcha/register`, decrypts the returned `captchaInfo` (DES-ECB, key `76a2171c`), downloads the 334x222 background and 222x222 center image into a `captcha/` directory beside the session file, and returns `{ rid, backgroundPath, captchaPath, suggestedAngle? }`. A pure-TypeScript PNG decoder and circular seam color matching provide the optional `suggestedAngle`; non-PNG or unsupported images omit it. The model views both images (for example with `read_image`) or uses the suggestion, then calls `xhs_captcha_solve` with `angle`: the clockwise rotation in degrees (0–360) that aligns the center image with the background. The connector maps the angle onto the server's fixed 286-unit scale, synthesizes a mouse trajectory, encrypts `mouseEnd`/`time`/`track` with the protocol's DES-ECB keys, and posts to `/api/redcaptcha/v2/captcha/check`. On `result.success` the pending images are deleted and the model retries the request that raised 461/471; the next signed request carries the cleared verification state. A failed check keeps the handler error visible (server code/message) and asks for a fresh captcha rather than guessing repeatedly.

### Session storage and signing

The Host plugin persists `{ cookies, userId, nickname, redId, savedAt }` as JSON at the session path. Writes go through a temporary file, `chmod 0600`, and an atomic rename; the parent directory is created with mode 0700. Cookies are merged from every `Set-Cookie` response header. Requests send the signed headers from `@ikenxuan/xhshow-ts` (`x-s`, `x-s-common`, `x-t`, `x-b3-traceid`, `x-xray-traceid`, `x-mns`, `xy-direction`, plus `x-rap-param` for search/feed) alongside explicit browser headers, `Cookie`, and `service-tag: webcn` on QR polling. User profile and user-notes endpoints use the XYW signature format; search and feed use x-rap-param. Write endpoints use the same signed POST helper to `edith.xiaohongshu.com`; creator-platform endpoints send XYW_ signatures with app id `ugc` to `creator.xiaohongshu.com`, while the upload permit tries the documented edith/creator signing variants in order and image uploads go to the permit's `uploadAddr` (or `ros-upload.xiaohongshu.com`) with `X-Cos-Security-Token`. HTTP 461/471 raise a captcha error carrying `verifytype` and `verifyuuid`, envelope code -100 marks the session expired, and code 300012/300015 map to IP-restriction and signature errors. Every request, including upload PUTs, passes through the `requestDelayMs` throttle.

### Known limitations

- The Xiaohongshu web and creator APIs are unofficial and may change or require additional verification at any time; a guest session cannot read note search, feed, comments, or user profiles, and creator-platform endpoints may require creator-platform cookies that the web QR login does not provide.
- Publishing and note deletion depend on the creator-platform login state; when it is missing, the tools report a clear authorization error. The creator delete endpoint is community-observed rather than officially confirmed and may return HTTP 404; the tool then reports that deletion is unconfirmed instead of claiming success, and the user should delete the note in the creator web UI.
- `xhs_my_notes` falls back to `GET /api/sns/web/v1/user_posted` when the creator API rejects the session; fallback rows may lack status and some interaction counts.
- Video note publishing, drafts, note editing, and direct messages are not implemented; `xhs_publish_note` supports image notes only.
- `xhs_get_note` and `xhs_get_comments` rely on the `xsec_token` returned with search or user-notes rows; calls without it may be rejected or return no items.
- QR codes expire after roughly four minutes; `xhs_login_qr_poll` must be called while the QR code is valid.
- One login session is stored per configured `sessionPath`; there is no multi-account support.
- The connector does not integrate an HTML fallback for endpoints that reject the API, and it does not mount itself into any profile edition or Connectors catalog row; install the bundle explicitly or let a profile ship it.
- Please keep request volume low; the built-in request delay is a minimum, not permission for bulk scraping, bulk likes, or automated posting.
- Captcha assist depends on the unofficial redcaptcha v2 endpoints, DES keys, and the 286-unit rotation scale; if Xiaohongshu changes them the tool returns a clear decrypt or HTTP error until updated. Programmatic `suggestedAngle` is available only for 8-bit non-interlaced PNG images; otherwise the model or user must supply the angle, and a wrong angle is rejected by the check endpoint without automatic retry. Downloaded captcha images stay under the `captcha/` directory beside the session file until the next solve or logout.
