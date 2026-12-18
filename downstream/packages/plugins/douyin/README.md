# @sparkelf/dsh-douyin

English | [中文](README.zh.md)

A Douyin (抖音) connector for DeepSeek Harness. The Host plugin talks directly to the Douyin web API without a browser: it signs requests with `abogus` (a_bogus + browser web parameters), keeps a cookie jar, and stores the login session under `$DSH_HOME/data/douyin/session.json` (mode 0600). Operators log in by exporting cookies from a browser session on douyin.com and importing them on the connector page; the model tools are hidden until the bundled `douyin` skill reference is read. **Unofficial web API: endpoints, signatures, and anti-bot checks may change without notice. Automated access at high frequency can trigger verification or account restrictions.**

### Install

```sh
dsh plugin --profile web add @sparkelf/dsh-douyin@0.1.0
```

The package's `dsh.bundle` mounts the Host plugin and `dsh.client` loads the connect-page section. Installing the bundle registers the `/api/douyin/*` routes, the `douyin` skill provider, and the 4 hidden model tools. Disabling or removing the bundle withdraws tools, routes, and the skill provider together.

### Configuration

| Field | Meaning |
|---|---|
| `enabled` | Master switch; when false the model tools, status checks and cookie import refuse requests while the saved session is kept. Defaults to true. |
| `sessionPath` | Session file path; empty uses `$DSH_HOME/data/douyin/session.json`. Read at plugin start. |
| `requestDelayMs` | Minimum interval between Douyin API requests in milliseconds; defaults to 1500. |
| `requestTimeoutMs` | Per-request timeout in milliseconds; defaults to 20000. |

### Cookie login

1. Sign in to Douyin in a browser (`https://www.douyin.com`).
2. Export the `douyin.com` cookies as a JSON array (`[{ "name": "...", "value": "..." }]`) or a `name=value; ...` header string. At minimum the jar needs `ttwid`; a logged-in account also carries `sessionid` (and `UIFID`, `s_v_web_id` are used as request parameters/headers).
3. Open the 「连接器 → 抖音」 settings section, paste the cookie text into 「导入 Cookie」 and click 「导入 Cookie」. The Host parses the cookies, writes the session with mode 0600, and verifies the identity live through `/aweme/v1/web/user/profile/self/`; the nickname and user ID are written back to the session when verification succeeds.
4. 「清除会话」 deletes the stored session. You can also write the session JSON (`{ cookies, userId, nickname, savedAt }`) to the session path by hand.

Cookies are never passed through model tool arguments; the model tool `dy_login_status` only reports state and the login hint.

### Tools and skill

All 4 tools are registered with `group: 'douyin'` and `disclosure: { default: 'hidden', unlockBy: ['skill:douyin'] }`; they appear after the bundled skill's `references/tools.md` is read (the frontmatter `sections` binds that reference to the `douyin` group):

- `dy_login_status` — read connector/login status; verifies the stored session live against the self-profile endpoint and reports failures in `message`. Works while disabled.
- `dy_search_videos` — search public videos by keyword with `count`, `offset`, `sort` (`general` / `most_liked` / `latest`) and `publish_time` (`all` / `day` / `week` / `half_year`). Rows carry `id`, `desc`, `createTime`, `durationMs`, `author { uid, secUid, nickname, avatar }`, `stats { diggCount, commentCount, collectCount, shareCount, playCount }`, `cover`, `videoUrl`, `shareUrl`, plus `cursor` and `hasMore`. A `verify_check` envelope raises an explicit error instead of an empty list.
- `dy_get_video` — read one video's detail through `/aweme/v1/web/aweme/detail/`. The endpoint currently answers HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found`; the error is reported explicitly and search rows already carry the same detail fields.
- `dy_get_comments` — read one page of comments for a video (author, text, likes, reply count, time, IP location, `cursor`, `hasMore`, `total`).

The skill carrier is `src/skill.ts`; the skill lives in `skills/douyin/SKILL.md` with `skills/douyin/references/tools.md`.

### Session storage and signing

The Host plugin persists `{ cookies, userId, nickname, savedAt }` as JSON at the session path. Writes go through a temporary file, `chmod 0600`, and an atomic rename; the parent directory is created with mode 0700. Cookies are merged from every `Set-Cookie` response header. Requests send the signed `search/item`, `aweme/detail`, `comment/list`, or `user/profile/self` URL built with `abogus`'s `signParams` (a_bogus over the full browser web parameter set and the matching User-Agent fingerprint), plus `cookie`, `uifid`, `referer`, `accept-language`, and `user-agent` headers. The `msToken` is taken from the session/client or generated through `abogus`'s `getMsToken` on first use. Every request passes through the `requestDelayMs` throttle.

### Known limitations

- **Web search is currently blocked by Douyin's `verify_check` response.** Live probing on 2026-12-18 with a logged-in cookie jar showed that the browser's own signed request to `/aweme/v1/web/search/item/` returns 16 results in `data[].aweme_info`, and replaying that exact request URL and headers from Node also returns the results — but a request freshly signed by `abogus` v2.1.1 with identical parameters, cookies, and headers gets HTTP 200 `{"aweme_list":null,"data":[],"search_nil_info":{"search_nil_type":"verify_check"}}`. The same `abogus` signer works for `/aweme/v1/web/comment/list/` and `/aweme/v1/web/user/profile/self/`, so the search endpoint enforces a stricter signature check than `abogus` v2.1.1 produces. `dy_search_videos` reports this as a `DouyinVerifyError` with the `verify_check` message; it does not fake an empty result. When the signing library or endpoint is updated, the same client path will return the rows.
- **Video detail is blocked by the Argus signature check.** `/aweme/v1/web/aweme/detail/` answers HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found` with a plain signed request, and HTTP 200 with an empty body when a `x-secsdk-web-signature` is added. Search result rows already include desc, author, stats, cover, and video URL.
- The Douyin web API is unofficial; endpoints and signing requirements may change at any time and high-frequency use may trigger verification or restrictions.
- Only public video search, detail, and comment reads are implemented. Publishing, liking, commenting, following, and direct messages are not implemented.
- The connector does not wrap `douyin-open-cli` (Douyin Open Platform login, own videos, favorites); that is a separate authorization surface and is not included.

### Verification

Unit tests cover response normalization, signed request parameters/headers, throttling, error mapping, session storage/permissions and cookie input parsing, tool disclosure registration, Host routes, disabled/session-required refusals, client route calls, and the skill carrier sections. A live smoke from this host with an exported logged-in cookie jar confirmed: self-profile verification returns the account (`uid`, `nickname`, `uniqueId`), comment listing returns real comments, and search/detail fail with the explicit errors described above. Completing a new session login still requires the operator to export cookies from a browser.