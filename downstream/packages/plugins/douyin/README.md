# @sparkelf/dsh-douyin

English | [中文](README.zh.md)

A Douyin (抖音) connector for DeepSeek Harness. The Host plugin talks directly to the Douyin web API without a browser: it calls the general search tab endpoint with browser web parameters and no `a_bogus`, signs the other endpoints with `abogus` (a_bogus + browser web parameters), keeps a cookie jar, and stores the login session under `$DSH_HOME/data/douyin/session.json` (mode 0600). Operators log in by exporting cookies from a browser session on douyin.com and importing them on the connector page; the model tools are hidden until the bundled `douyin` skill reference is read. **Unofficial web API: endpoints, signatures, and anti-bot checks may change without notice. Automated access at high frequency can trigger verification or account restrictions.**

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
| `searchCommand` | Optional browser-assisted search fallback command; empty disables the fallback. It receives the search request as JSON on stdin and must print a raw Douyin search JSON envelope on stdout. See "Browser-assisted search fallback". |

### Cookie login

1. Sign in to Douyin in a browser (`https://www.douyin.com`).
2. Export the `douyin.com` cookies as a JSON array (`[{ "name": "...", "value": "..." }]`) or a `name=value; ...` header string. At minimum the jar needs `ttwid`; a logged-in account also carries `sessionid` (and `UIFID`, `s_v_web_id` are used as request parameters/headers).
3. Open the 「连接器 → 抖音」 settings section, paste the cookie text into 「导入 Cookie」 and click 「导入 Cookie」. The Host parses the cookies, writes the session with mode 0600, and verifies the identity live through `/aweme/v1/web/user/profile/self/`; the nickname and user ID are written back to the session when verification succeeds.
4. 「清除会话」 deletes the stored session. You can also write the session JSON (`{ cookies, userId, nickname, savedAt }`) to the session path by hand.

Cookies are never passed through model tool arguments; the model tool `dy_login_status` only reports state and the login hint.

### Tools and skill

All 4 tools are registered with `group: 'douyin'` and `disclosure: { default: 'hidden', unlockBy: ['skill:douyin'] }`; they appear after the bundled skill's `references/tools.md` is read (the frontmatter `sections` binds that reference to the `douyin` group):

- `dy_login_status` — read connector/login status; verifies the stored session live against the self-profile endpoint and reports failures in `message`. Works while disabled.
- `dy_search_videos` — search public videos by keyword with `count` (1-20), `offset`, `sort` (`general` / `most_liked` / `latest`) and `publish_time` (`all` / `day` / `week` / `half_year`). The direct protocol path calls `/aweme/v1/web/general/search/single/` with browser web parameters and no `a_bogus`; Douyin may answer `verify_check` after about two successful searches in the same session and IP (cooldown). Rows carry `id`, `desc`, `createTime`, `durationMs`, `author { uid, secUid, nickname, avatar }`, `stats { diggCount, commentCount, collectCount, shareCount, playCount }`, `cover`, `videoUrl`, `shareUrl`, plus `cursor`, `hasMore`, and `source` (`protocol` or `browser-fallback`). A `verify_check` envelope raises an explicit error instead of an empty list; when `searchCommand` is configured the tool retries through the browser-assisted fallback instead and skips the direct attempt for 10 minutes.
- `dy_get_video` — read one video's detail through `/aweme/v1/web/aweme/detail/`. The endpoint currently answers HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found`; the error is reported explicitly and search rows already carry the same detail fields.
- `dy_get_comments` — read one page of comments for a video (author, text, likes, reply count, time, IP location, `cursor`, `hasMore`, `total`).

The skill carrier is `src/skill.ts`; the skill lives in `skills/douyin/SKILL.md` with `skills/douyin/references/tools.md`.

### Session storage and signing

The Host plugin persists `{ cookies, userId, nickname, savedAt }` as JSON at the session path. Writes go through a temporary file, `chmod 0600`, and an atomic rename; the parent directory is created with mode 0700. Cookies are merged from every `Set-Cookie` response header. Search sends `/aweme/v1/web/general/search/single/` with the full browser web parameter set (`pc_client_type`, browser fingerprint fields, `uifid` when present, `msToken`, `verifyFp`/`fp`) and no `a_bogus`. Detail, comment, and self-profile requests send the `aweme/detail`, `comment/list`, or `user/profile/self` URL built with `abogus`'s `signParams` (a_bogus over the full browser web parameter set and the matching User-Agent fingerprint), plus `cookie`, `uifid`, `referer`, `accept-language`, and `user-agent` headers. The `msToken` is taken from the session/client or generated through `abogus`'s `getMsToken` on first use. Every request passes through the `requestDelayMs` throttle.

### Browser-assisted search fallback

Direct protocol search uses `/aweme/v1/web/general/search/single/` without `a_bogus`; Douyin still answers `verify_check` after about two successful searches in the same session and IP (a cooldown, see "Known limitations"). As an optional fallback, configure `searchCommand` with the bundled helper:

```yaml
searchCommand: node /path/to/@sparkelf/dsh-douyin/scripts/ego-search.mjs
```

The helper drives an already logged-in Douyin page in [ego-browser](https://github.com/citro-labs/ego): it finds an open `douyin.com` tab, runs the search fetch inside that page (so the page's own security SDK signs `a_bogus`), and prints the raw search envelope on stdout. It requires ego-browser installed and a logged-in www.douyin.com tab open in a task space. On WSL it spawns the Windows ego-lite executable directly through its `/mnt/<drive>/...` path when that executable exists, and falls back to `powershell.exe` otherwise; set the `EGO_BROWSER_BIN` environment variable to override the executable (`C:\...` and `/mnt/c/...` forms are both accepted). When the protocol search fails with `verify_check` (or no cookie session is imported but `searchCommand` is configured), `dy_search_videos` runs the command with `{ keyword, count, offset, sort, publishTime }` as JSON on stdin and returns the normalized rows with `source: "browser-fallback"`. After a `verify_check` with `searchCommand` configured, subsequent searches skip the direct protocol attempt for 10 minutes and go straight to the browser fallback; the marker resets when the session changes (import or logout), `searchCommand` changes, the TTL expires, or a direct search succeeds. Comment and profile reads stay on the direct signed HTTP path and are unaffected.

### Known limitations

- **Direct web search can enter a `verify_check` cooldown.** The direct protocol search calls `/aweme/v1/web/general/search/single/` with the general-tab parameters (`search_channel=aweme_general`, `search_source=tab_search`, `query_correct_type=1`, `is_filter_search=0`, `offset`, `count` up to 20, `list_type=multi`, `need_filter_settings=1`, `enable_history=1`, `type=video`) plus the standard browser web parameters (`uifid`, `verifyFp`/`fp`, `msToken`) and **no `a_bogus`**. Live probing on 2026-12-18 returned HTTP 200 with `data[].aweme_info` rows in about 1.2-1.35 s, but after about two successful searches in the same session and IP the endpoint flips to `search_nil_info.search_nil_type: "verify_check"` for a cooldown window. The legacy `/aweme/v1/web/search/item/` endpoint rejects freshly signed `abogus` v2.1.1 requests with `verify_check` because the search page's `bdms`/`webmssdk` SDK injects its own `a_bogus` from page runtime values; the browser fallback runs its fetch inside the logged-in page so that SDK signs it. The same `abogus` signer works for `/aweme/v1/web/comment/list/` and `/aweme/v1/web/user/profile/self/`. Without `searchCommand`, `dy_search_videos` reports a `DouyinVerifyError` with the `verify_check` message instead of faking an empty result; with `searchCommand`, it uses the browser-assisted fallback and skips the direct attempt for 10 minutes after a `verify_check`.
- **Video detail is blocked by the Argus signature check.** `/aweme/v1/web/aweme/detail/` answers HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found` with a plain signed request, and HTTP 200 with an empty body when a `x-secsdk-web-signature` is added. Search result rows already include desc, author, stats, cover, and video URL.
- The Douyin web API is unofficial; endpoints and signing requirements may change at any time and high-frequency use may trigger verification or restrictions.
- Only public video search, detail, and comment reads are implemented. Publishing, liking, commenting, following, and direct messages are not implemented.
- The connector does not wrap `douyin-open-cli` (Douyin Open Platform login, own videos, favorites); that is a separate authorization surface and is not included.

### Verification

Unit tests cover response normalization, general-search request parameters/headers (no `a_bogus`, count capped at 20, filter mapping), numeric and string `cursor`/`has_more` parsing, signed detail/comment/profile requests, throttling, error mapping, session storage/permissions and cookie input parsing, tool disclosure registration, Host routes, disabled/session-required refusals, the `searchCommand` fallback (verify_check retry, no-session fallback, command failure), the verify_check skip window (TTL expiry, direct success, session and config resets), the WSL ego-browser spawn path, client route calls, and the skill carrier sections. A live smoke from this host with an exported logged-in cookie jar confirmed: self-profile verification returns the account (`uid`, `nickname`, `uniqueId`), comment listing returns real comments, and the direct general search returned 9 `aweme_info` rows (cursor 10, `hasMore: true`) in 1.6 s on the first attempt; repeated searches can flip to `verify_check` for a cooldown. With the bundled `ego-search.mjs` helper configured as `searchCommand`, the Host fallback command returned a real search envelope with 10 `aweme_info` rows that normalized into video rows (first result: `7709448346464816422`, author 郝好做宠物, 2024 likes). Detail still fails with the explicit Argus error described above. Completing a new session login still requires the operator to export cookies from a browser, and the browser fallback requires an already logged-in Douyin page in ego-browser.
