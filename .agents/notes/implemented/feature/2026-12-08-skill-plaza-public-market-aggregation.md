# Agent Note: Skill plaza public-market aggregation

Status: implemented

English | [中文](2026-12-08-skill-plaza-public-market-aggregation.zh.md)

## Problem

The skill center's plaza tab rendered only the DataOps internal sharing section through the `skill-center.section` slot. The personal edition does not mount `dataops-managed` (its edition composition lists it for team and intranet-team only), so the slot was empty and the whole tab fell back to a "service not ready" notice: personal-edition users could neither browse nor install any public skill. The task also required guaranteeing that the official `anthropics/skills` catalog stays fully reachable through the aggregated index.

## Decision

`ui-skill-center` owns the public-market aggregation, because it owns the plaza tab and the local install mechanism in every edition. The host half (`src/market.ts`) aggregates the default ClawHub and LobeHub sources, plus the optional skills.sh adapter, into one `MarketListing`; the client half (`src/client/MarketSection.tsx`) renders it above the internal slot section, which still appears when `dataops-managed` is mounted. The internal DataOps chain is unchanged.

- **ClawHub (`https://clawhub.ai`) is the out-of-the-box source.** Search serves native `owner/slug` entries and `skills-sh:owner/repo/slug` index entries; the empty query browses the download-sorted catalog. Slug lookups carry the `owner` parameter because bare slugs are ambiguous (HTTP 409 `AMBIGUOUS_SKILL_SLUG`).
- **LobeHub (`https://market.lobehub.com`) is the second out-of-the-box source.** Its GitHub index (362,036 entries, live-verified 2026-12-09) authenticates list/search with an anonymously registered device client and an HS256 client-assertion M2M bearer; detail and download are public. The [source swap note](2026-12-09-plaza-lobehub-source-swap.md) owns the chain and the verification evidence.
- **skills.sh is the optional legacy source.** Every `skills.sh/api/v1` endpoint requires a Vercel OIDC token (live-verified 401 on all of them), so the source is absent from the listing until `skillsShTokenRef` names a DSH credential holding one; a configured-but-rejected token answers `needs-auth`. Its badge is read-only: the registry has no publish API.
- **Per-source independence.** One `SkillMarket` instance per activation owns the listing cache (TTL via `marketCacheTtlMs`, ETag revalidation, bounded capacity) and the 429 `Retry-After` backoff. A source that fails, backs off, or lacks a token reports its own status and serves stale rows when it has them; it never empties the other source's rows. Merged rows dedup by name+source.
- **Install is confirmed and source-resolved.** `POST /api/dsh-skill-center/market/install` requires `confirmed=true`, re-resolves the entry's files from the source rather than trusting a client reference, and refuses a ClawHub `malicious` moderation verdict. Native ClawHub entries install from their flat ZIP archive (fflate), LobeHub entries from their public detail+download ZIP, skills.sh index entries through their origin GitHub repository via the injectable clone runner, and skills.sh API entries from their file snapshot. All four land through `copyScannedSkills`, the writer extracted from `handleInstallGithub`, into the user skill root; the confirmation dialog states the source badge, origin, third-party risk notice, and the same-name overwrite.
- **anthropics coverage needs no dedicated source.** The official repo's 19 skills (GitHub trees API, `main`, 2026-12-08) are all present in the skills.sh index (21 entries), in ClawHub search (19/19 exact `skills-sh:anthropics/skills/{name}` references), and in LobeHub (19/19, live-verified 2026-12-09). The focused coverage test pins the 19-name list against the aggregated index.
- **Publishing is deferred.** Badges mark ClawHub publishable, LobeHub and skills.sh read-only; no publish route ships this round.

## Alternatives considered

- **Aggregate inside `dataops-managed`.** Loses: the personal edition never mounts that plugin, so the aggregation would not reach the users the task targets; mounting it would pull the DataOps trust-domain machinery into the personal edition, contradicting the requirement that the personal edition not connect to internal sources.
- **A dedicated read-only anthropics GitHub source.** Loses: the live coverage comparison found no gap in either index, so a third source would duplicate entries and spend the anonymous GitHub rate limit for nothing. Reintroduction condition: ClawHub or skills.sh drops the anthropics entries, or the official repo grows skills neither index carries.
- **Anonymous skills.sh browsing.** Not possible: the live API answers 401 on every endpoint and the documentation mandates Vercel OIDC; the token-gated optional source is the honest shape.
- **A new standalone market plugin.** Loses: the plaza tab, the slot contract, and the install-github writer already live in `ui-skill-center`; a new package would need edition-composition changes in every edition to reach the same surface.

## Consequences

The personal-edition plaza browses and installs public skills out of the box; skills.sh shows a `needs-auth` hint until a token is configured. Market install shares the install-github overwrite contract, stated in the dialog before the request. The package gains `fflate` and the `credentials` injection. The coverage test's 19-name list is a fixed fixture of the official repo state on 2026-12-08 and must be re-enumerated when that repo changes.

## Testing

`tests/market.host.spec.ts` covers row mapping, the coverage contract, the token gate, the LobeHub registration/assertion/bearer chain with credential caching and anonymous install, single-source-down fallback, stale-on-error, 429 backoff, cache/ETag, dedup, and every install kind with its refusal paths. `tests/SkillCenterPage.market-section.client.spec.tsx` covers the badges, the needs-auth hint, and the confirm-before-post flow. The existing `host-routes.spec.ts` install-github tests pass unchanged against the extracted writer.

## Related

- [Skill center market UI](2026-12-04-skill-center-market-ui.md) owns the local-row visual design this section sits beside.
- [Plaza LobeHub source swap](2026-12-09-plaza-lobehub-source-swap.md) owns the default-source change and its live verification.
