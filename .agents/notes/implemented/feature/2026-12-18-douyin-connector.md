# Agent Note: Douyin connector with cookie-jar login and web tools

Status: implemented

English | [中文](2026-12-18-douyin-connector.zh.md)

## Problem

Users want DeepSeek Harness sessions to search public Douyin (抖音) videos, read video comments, and check the connector login state without leaving the harness. Douyin's web API is not an official public API: requests need a signed `a_bogus` value computed over a browser web parameter set (`aid=6383`, `device_platform=webapp`, `channel=channel_pc_web`, browser fingerprint fields, `webid`, `uifid`, `msToken`, `verifyFp`/`fp`), matching browser headers (`cookie`, `uifid`, `referer`, `user-agent`), and a cookie jar carrying at least `ttwid` (plus `sessionid` for a logged-in account). There is no Douyin web QR-login flow that works from a bare HTTP client, so the login session is imported from cookies exported out of a browser. The tools must stay hidden until the user asks for Douyin work.

## Decision

`@sparkelf/dsh-douyin` (downstream/packages/plugins/douyin) owns the whole connector. The Host plugin `src/protocol.ts` defines `DouyinClient`: it signs requests with `abogus`'s `signParams` (passing the same browser User-Agent used in request headers), sends browser headers plus the `Cookie` header, merges `Set-Cookie` headers into its jar, throttles with `requestDelayMs`, and maps response envelopes. Endpoints cover `/aweme/v1/web/search/item/` (keyword video search, parsing `data[].aweme_info` and `data[].aweme_list`, with top-level `aweme_list` fallback), `/aweme/v1/web/aweme/detail/`, `/aweme/v1/web/comment/list/`, and `/aweme/v1/web/user/profile/self/` (live login verification). A `search_nil_info.search_nil_type === 'verify_check'` envelope raises `DouyinVerifyError` with an explicit message instead of returning an empty list; HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found` or an empty HTTP 200 body raises `DouyinVerifyError`/`DouyinApiError`; HTTP 429 maps to a rate-limit error; envelope `status_code` 8 or a login message maps to an expired-session error.

The Host persists `{ cookies, userId, nickname, savedAt }` through `src/session.ts` under `$DSH_HOME/data/douyin/session.json` by default, using an atomic temporary-file write with mode 0600 and a 0700 directory. `parseCookieInput` accepts browser-extension JSON arrays, plain name/value JSON objects, or `name=value; ...` header text; a session must carry `ttwid` or a login cookie (`sessionid`/`sid_tt`). The browser half registers a `plugins.bundle.config` section showing login status, an enable switch, the session path, and an import textarea plus a clear-session button. Host routes under `/api/douyin/*` serve status, config (`enabled`, `requestDelayMs`, `requestTimeoutMs`), cookie import, and logout. Import writes the session first, calls the self-profile endpoint, and writes back the verified nickname/user id when verification succeeds.

Four model tools (`dy_login_status`, `dy_search_videos`, `dy_get_video`, `dy_get_comments`) register with `group: 'douyin'` and `disclosure: { default: 'hidden', unlockBy: ['skill:douyin'] }`. They unlock after the bundled skill carrier `src/skill.ts` serves `skills/douyin/SKILL.md`, whose frontmatter `sections` binds `references/tools.md` to the `douyin` group. The config master switch defaults to on, and every request (including status verification and cookie import) refuses while it is off. Normalizers (`normalizeAweme`, `parseSearchResponse`, `parseCommentsResponse`, `parseSelfResponse`) produce compact model-facing rows with author, stats, cover, video URL, share link, duration, and comment fields.

## Alternatives considered

**Browser-assisted search through ego-browser or a headless browser.** Rejected as the primary path because a published connector cannot depend on a logged-in browser on the operator's machine, and a browser fallback adds a large runtime and a heavier anti-bot surface. The protocol path was kept; the live blocker and the exact diff are recorded below.

**Reuse the `douyin-open-cli` open-platform login.** Rejected for this package. `douyin-open-cli` authenticates against the Douyin Open Platform for a user's own videos, favorites, and text parsing; it is a different authorization surface from the web cookie jar used for public search and comments. Wrapping it would add a subprocess boundary and confuse two credential models; it can live in a separate plugin if needed.

**Use the Douyin search HTML page instead of the JSON endpoint.** Rejected after live probing: `/search/<keyword>?type=video` returns a ~387 KB app-shell HTML whose `__pace_f` flight payload has no search result rows. In the browser the results arrive from the signed `/aweme/v1/web/search/item/` XHR (`data` has 16 `aweme_info` rows).

**Treat `verify_check` as an empty result.** Rejected: an empty result would make the model claim there are no videos. `verify_check` / Argus / empty-body responses must be explicit errors so the model reports the verification block instead.

## Consequences

The harness gains a cookie-jar Douyin connector with a durable owner-only session file, hidden tools, and explicit risk handling, without adding a browser dependency. The cost is a hard dependency on an unofficial web API and on `abogus` v2.1.1 for signing; when Douyin changes its endpoints or signature format, the connector can break until updated.

Live verification on 2026-12-18 with a logged-in cookie jar exported from a real browser session showed:

- `selfInfo()` works: the signed `/aweme/v1/web/user/profile/self/` request returns `loggedIn: true` with `uid`, `nickname`, and `uniqueId`.
- `getComments('7693908395836919049')` works: the signed `/aweme/v1/web/comment/list/` request returns 20 comments with `total` and `has_more`.
- `searchVideos('宠物')` currently fails with `DouyinVerifyError` (`search_nil_type: verify_check`). The browser's own request to `/aweme/v1/web/search/item/` returns 16 rows in `data[].aweme_info`, and replaying that exact captured request URL and headers from Node returns the same 1.46 MB response with 16 rows. A freshly signed request with `abogus` `signParams` using the identical parameters, cookies, headers, and User-Agent gets HTTP 200 with `aweme_list: null`, `data: []`, and `search_nil_info.search_nil_type: "verify_check"`. The same signer works on `comment/list` and `user/profile/self`, so the search endpoint currently enforces a check that `abogus` v2.1.1 does not satisfy; the captured `a_bogus` is ~184 characters while `abogus` emits ~188–192.
- `getVideo('7693908395836919049')` currently fails: `/aweme/v1/web/aweme/detail/` returns HTTP 403 `Blocked by ArgusSecurityPlugin Signature Not Found` with a plain signed request, and HTTP 200 with an empty body when a `x-secsdk-web-signature` is appended. Search result rows already carry the same detail fields.

Unit tests cover response normalization, signed request parameters/headers, throttling, error mapping, session storage permissions/validation, cookie input parsing, tool disclosure registration, Host routes, disabled/session-required refusals, client route calls, and the skill carrier sections. The plugin does not mount itself into any profile edition or Connectors catalog row; the release lead owns that integration.