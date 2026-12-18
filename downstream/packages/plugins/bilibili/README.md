# @sparkelf/dsh-bilibili

English | [中文](README.zh.md)

A Bilibili (哔哩哔哩 / B站) connector for DeepSeek Harness with QR-code login, read tools, and user-authorized write actions. The Host plugin talks directly to the Bilibili web APIs without a browser: it signs WBI requests (`w_rid`/`wts` with keys from `x/web-interface/nav`), keeps browser-like cookies (`buvid3`/`buvid4`/`b_nut` from `x/frontend/finger/spi`, `SESSDATA`, `bili_jct`, `DedeUserID`, `DedeUserID__ckMd5`, `sid`) and Referer/User-Agent headers, and stores the login session under `$DSH_HOME/data/bilibili/session.json` (mode 0600). Users log in by scanning a QR code with the Bilibili mobile app on the plugin's connect page or through the `bb_login_qr_create` / `bb_login_qr_poll` model tools. After login, hidden model tools unlock through the bundled `bilibili` skill for video search, video detail, comments, user profiles, user videos, favorites, and explicitly requested write actions. **Unofficial web API: endpoints and risk-control rules may change without notice, and automated access at high frequency can trigger HTTP 412 / code -352 or account restrictions. Write actions run only when the user explicitly asks.**

### Install

```sh
dsh plugin --profile web add @sparkelf/dsh-bilibili@0.1.0
```

The package's `dsh.bundle` mounts the Host plugin and `dsh.client` loads the connect-page section. Installing the bundle registers the `/api/bilibili/*` routes, the `bilibili` skill provider, and the 19 hidden model tools (4 login/status tools, 8 read/favorites tools, and 7 write tools). Disabling or removing the bundle withdraws tools, routes, and the skill provider together.

### Configuration

| Field | Meaning |
|---|---|
| `enabled` | Master switch; when false the model tools and QR login routes refuse requests while the saved session is kept. Defaults to true. |
| `sessionPath` | Session file path; empty uses `$DSH_HOME/data/bilibili/session.json`. Read at plugin start. |
| `requestDelayMs` | Minimum interval between Bilibili API requests in milliseconds; defaults to 1200. |
| `requestTimeoutMs` | Per-request timeout in milliseconds; defaults to 20000. |

### QR login

1. `bb_login_qr_create` (or `POST /api/bilibili/login/qr`) calls `passport.bilibili.com/x/passport-login/web/qrcode/generate` and returns `qrUrl` (the URL to render as a QR code or open as a link), `qrKey` (`qrcode_key`), `expiresInSeconds` (180), and instructions. Creating a new QR while already logged in is refused until logout.
2. Scan the QR code with the Bilibili mobile app and confirm the login on the phone.
3. Poll through `bb_login_qr_poll(qr_key)` (or `POST /api/bilibili/login/qr/poll`) about every two seconds. `status` moves from `waiting` (86101 未扫码) to `scanned` (86090 已扫码待确认) to `confirmed` (0 成功) or `expired` (86038 过期, which needs a new QR code). On `confirmed` the connector merges cookies from the `Set-Cookie` response headers and the cross-domain `data.url` query (`SESSDATA`, `bili_jct`, `DedeUserID`, `DedeUserID__ckMd5`, `sid`, and fingerprint cookies), verifies the identity through `x/web-interface/nav`, and saves `{ cookies, mid, nickname, avatar, savedAt }` with mode 0600.
4. `bb_logout` or `POST /api/bilibili/logout` clears the stored local session (no remote logout is sent).

The connect page shows the current login state (nickname and UID or 未登录), the enable switch, the session file path, a 「扫码登录」 button that renders the QR image with `qrcode` and polls every ~2 seconds with 已扫码待确认 / 登录成功 feedback, the QR link, and a 「退出登录」 button.

### Tools and skill

All 19 tools are registered with `group: 'bilibili'` and `disclosure: { default: 'hidden', unlockBy: ['skill:bilibili'] }`; they appear after the bundled skill's `references/tools.md` is read (the frontmatter `sections` binds that reference to the `bilibili` group):

- `bb_login_status` — read login status; verifies an existing session live through nav, clears an expired one, and works while disabled.
- `bb_login_qr_create` / `bb_login_qr_poll` — create and poll a QR login.
- `bb_logout` — clear the local session file and login state.
- `bb_search_videos` — search public videos by keyword with `page` and `order` (`totalrank` / `click` / `pubdate` / `dm` / `stow` / `scores`); rows carry `bvid`, `aid`, title (HTML highlights stripped), author, duration (seconds), play, danmaku, like, favorites, pubdate, cover, URL, description, and typename.
- `bb_get_video` — read one video's full detail (title, desc, owner, stats, duration, pubdate, cid, pages, cover, URL); `video_id` accepts BV号, av号, or numeric aid.
- `bb_get_comments` — read one page of comments (`page`, `sort`: `time` / `like` / `reply`) with author, message, likes, reply count, time, IP location, preview sub-replies, `total`, and `hasMore`.
- `bb_get_user` — read a user's public profile, official verification, VIP label, and following/follower counts.
- `bb_get_user_videos` — list one page of a user's posted videos through the WBI-signed space API.
- `bb_self_info` — read the logged-in account's nav profile (UID, nickname, face, coins, B-coin balance, level, moral, VIP status).
- `bb_list_my_favorites` — list the logged-in account's created favorite folders (`mediaId`, title, count, default/private flags).
- `bb_get_favorites` — read one page of videos inside a favorite folder (`media_id`, `page`).
- `bb_like_video` — like (`like=true`, API `like=1`) or unlike (`like=false`, API `like=2`) a video.
- `bb_coin_video` — give 1 or 2 coins (`count`, default 1) and optionally also like (`like`, default false; API `select_like`).
- `bb_favorite_video` — add (`add=true`) or remove (`add=false`) a video from a favorite folder (`media_id` optional); adding without `media_id` uses the account's default folder, removing searches the account's folders for the one containing the video.
- `bb_follow_user` — follow (`follow=true`, API `act=1`) or unfollow (`follow=false`, API `act=2`) a user.
- `bb_comment_video` — post a comment on a video, or reply to a comment with `root` / `parent` (passing only `parent` replies to that top-level comment).
- `bb_delete_comment` — delete one of the logged-in account's own comments (irreversible).
- `bb_like_comment` — like (`like=true`, API `action=1`) or unlike (`like=false`, API `action=0`) a comment.

Write tools require explicit user intent encoded in their descriptions: comment content must come from the user or be confirmed by them, delete actions must be confirmed first, and coin counts are limited to 1–2. All write tools require `enabled=true`, a logged-in session, and a `bili_jct` cookie; read tools and login tools work without a session (public reads rely on the `buvid3`/`buvid4` fingerprint cookies, while favorites list/contents and `bb_self_info` require login). Failures use explicit Chinese diagnostics that distinguish disabled, not logged in/expired (`-101`), CSRF failure (`-111`), risk control (HTTP 412 / `-412` / `-352` / HTTP 429 / `-509`), WBI rejection (`v_voucher`, refreshed once), and business error codes (for example `-104` 硬币不足, `34002` 不能给自己投币, `11201` 已经收藏过了, `22001` 不能关注自己, `12002` 评论区已关闭, `12015` 需要评论验证码, `65006` 重复点赞).

### Session storage and signing

The Host plugin persists `{ cookies, mid, nickname, avatar, savedAt }` as JSON at the session path. Writes go through a temporary file, `chmod 0600`, and an atomic rename; the parent directory is created with mode 0700. Cookies are merged from every `Set-Cookie` response header, and a missing `buvid3` triggers one best-effort `GET x/frontend/finger/spi` that stores `buvid3` (`b_3`), `buvid4` (`b_4`), and `b_nut` (login timestamp). WBI requests are signed with the documented mixin-key reorder table (`wts` plus sorted, `encodeURIComponent`-encoded parameters whose values drop `!'()*`, then MD5 of the query plus the mixin key as `w_rid`); the `img_key`/`sub_key` pair is extracted from `x/web-interface/nav`'s `wbi_img` URLs, cached for six hours, and refreshed once when the server answers with `-352` or `v_voucher`. Requests carry browser headers (`referer: https://www.bilibili.com/`, `origin` and `content-type: application/x-www-form-urlencoded` on POSTs, desktop Chrome `user-agent`), the `Cookie` jar, and `requestDelayMs` throttling. Write requests are form-encoded POSTs with `csrf` = cookie `bili_jct`: `/x/web-interface/archive/like` (`like` 1/2), `/x/web-interface/coin/add` (`multiply`, `select_like`), `/x/v3/fav/resource/deal` (`rid`, `type=2`, `add_media_ids`/`del_media_ids`), `/x/relation/modify` (`fid`, `act` 1/2, `re_src=11`), `/x/v2/reply/add` (`type=1`, `oid`, `message`, optional `root`/`parent`), `/x/v2/reply/del` (`type=1`, `oid`, `rpid`), and `/x/v2/reply/action` (`type=1`, `oid`, `rpid`, `action` 1/0).

### Known limitations

- The Bilibili web APIs are unofficial and may change or add WBI/risk checks at any time; HTTP 412, `-352`, `v_voucher`, and 429/-509 are reported as explicit Chinese risk errors and the connector stops instead of retrying in a loop.
- QR codes expire after about three minutes; one login session is stored per configured `sessionPath`; there is no multi-account support.
- Video upload/publishing, dynamic posting, danmaku sending, private messages, profile editing, and video editing are not implemented.
- Comment posting may require a captcha (`12015`); the connector reports that it cannot solve it automatically and asks the user to retry later or use the web UI.
- Public reads (search/detail/comments/users/user videos) can be attempted without login using fingerprint cookies, but login raises risk-control acceptance; favorites and all write actions require a logged-in session.
- `bb_coin_video` defaults to `like=false` so it never likes a video unless the user explicitly passes `like=true`.
- The connector does not mount itself into any profile edition or Connectors catalog row in this package change; the release lead owns edition integration and live QR verification.

### Verification

Unit tests cover WBI mixin-key and signing vectors from the public documentation, HTML/duration/identifier normalization, mocked search/detail/comment/user/user-video/favorites flows, QR generate/poll statuses and cookie extraction, session storage permissions and validation, tool registration/disclosure, parameter validation, write-endpoint request bodies and error codes, disabled/not-logged-in refusals, client route calls, and the skill carrier sections. Live API verification on this host was not performed in this change (the release lead performs the real QR login and smoke test).
