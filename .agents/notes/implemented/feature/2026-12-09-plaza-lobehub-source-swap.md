# Agent Note: Plaza LobeHub source swap

Status: implemented

English | [中文](2026-12-09-plaza-lobehub-source-swap.zh.md)

## Problem

The plaza's public market shipped with ClawHub out of the box and skills.sh as a token-gated optional source: every skills.sh endpoint requires a Vercel OIDC token, so personal-edition users saw a needs-auth hint instead of a second index. The author asked whether LobeHub's skill market (advertised 330k skills) could replace skills.sh, and required live verification before any source swap.

## Decision

The default sources are **ClawHub + LobeHub**; skills.sh stays as an optional legacy adapter that joins the listing only when `skillsShTokenRef` names a credential holding a Vercel OIDC token. The live verification (2026-12-09, evidence archived locally) found LobeHub indexing 362,036 GitHub skills with anthropics 19/19 and the openclaw/skills repository, but 0/5 sampled ClawHub community originals — LobeHub indexes GitHub, not the ClawHub registry, so it replaces skills.sh and cannot replace ClawHub.

- **Anonymous machine auth for list/search.** `POST /api/v1/clients/register` with `clientName`/`clientType`/`deviceId` returns a device client without a human account; an HS256 client assertion (`iss`/`sub` = clientId, `aud` = the token endpoint, 5-minute expiry, signed with the device secret) exchanges at `POST /oauth/token` for an M2M bearer. The registration is cached at `$DSH_HOME/skill-center-lobehub-client.json` (mode 0600, outside any repository) because the endpoint is rate-limited to 5 attempts per 30 minutes per IP; a rejected exchange re-registers once.
- **Public detail/download.** `GET /api/v1/skills/{identifier}` and `/download` answer without an Authorization header and refuse an M2M bearer; the install path (`lobehub-zip`) resolves the skill name from the public detail, downloads the ZIP, wraps the flat archive by that name, and lands through `copyScannedSkills`.
- **Edge and rate limits.** Every LobeHub request carries a browser user agent (the edge denies non-browser signatures with Cloudflare 1010); list/search answer 60 requests per 60 seconds and reuse the shared 429 `Retry-After` backoff. A 401 mid-read drops the cached bearer so the next read re-chains.
- **Badge and gate.** LobeHub is read-only in the badge: publishing exists upstream but needs a browser OIDC login plus GitHub ownership proof. The install confirmation gate, risk notice, and row-list rendering are unchanged; the client accepts the `lobehub` source id and renders its badge through the same records.

## Alternatives considered

- **LobeHub as the single source replacing ClawHub and skills.sh.** Loses: 0/5 ClawHub community originals are indexed (pskoett/self-improving-agent, spclaudehome/skill-vetter, ivangdavila/self-improving, steipete/github, oswalpalash/ontology); every LobeHub entry carries a `github.url` reference and none carries a ClawHub registry source.
- **Keep three sources on by default.** Loses: skills.sh adds a token-gated GitHub index that LobeHub's anonymous 362k index already covers; the adapter and its token entry remain for deployments that configured it.
- **Keep skills.sh as a default needs-auth row.** Loses: an optional source that is off should be absent, not a permanent hint; the needs-auth state remains for a configured-but-rejected token and the explicit status rows still render any blocked source.

## Consequences

Personal-edition users browse and install from two anonymous sources out of the box. The device registration persists in the runtime home, so repeated reads stay off the rate-limited registration endpoint. The discovery document's `authentication.enabled=false` claim is inaccurate for list/search (bearer required) and the OpenAPI endpoint answers 500; the adapter follows the measured behavior, not the documents.

## Testing

`tests/market.host.spec.ts` covers the registration → assertion → bearer chain (JWT header/claims asserted), credential caching across reads, lobehub 429 backoff independent of ClawHub, denied-registration fallback, and the anonymous detail+download install (no bearer on either route). The skills.sh gate tests assert the source is absent without a token and present with one; the publish gate pins the three-source key set. The package suite passes 172/172.

## Related

- [Skill plaza public-market aggregation](2026-12-08-skill-plaza-public-market-aggregation.md) owns the aggregation, cache, and install gate this swap extends.
- [Plaza public-market row list](2026-12-09-plaza-market-row-list.md) owns the row rendering the new source flows through.