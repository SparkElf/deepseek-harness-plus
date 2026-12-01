# Agent Note: Plus routes web search through a mixed AnySearch-first provider

Status: implemented

English | [中文](2026-12-01-plus-web-search-mixed-fallback.zh.md)

## Problem

Plus routed `web_search` through a load-time selector: `process.env.EXA_API_KEY ? 'exa' : 'deepseek-search-api'`, with the Exa row mounted unconditionally ([Exa mount note](../../archived/architecture/2026-11-16-plus-mounts-exa-search-provider.md)). The product decision retires Exa and prefers AnySearch, which the profile already mounts through `@anysearch/anysearch-dsh`. AnySearch serves an anonymous quota without a key and raises it with `ANYSEARCH_API_KEY`, but a quota exhaustion, outage, or missing credential must not break search: the official DeepSeek Search API stays the safety net.

The web seam selects one provider id per operation and has no failure fallback, and its registry exposed no public way to resolve a registered provider object by id — `listProviders()` returns picker entries only. A fallback router therefore needs a seam lookup, not an import of the backends it routes between.

## Decision

The seam gains a minimal Host-only lookup, and a Plus-owned provider composes it:

- `WebRuntime.getSearchProvider(id)` / `getFetchProvider(id)` return the live registered provider or `undefined`, including unavailable providers, and reflect disposal. The change ships as the `web-provider-lookup` dsh-source patch entry, republishing `@sparkelf/dsh-web@0.2.3-alpha.3`; the lookup is not a Remote method.
- `@sparkelf/dsh-web-search-mixed` (`packages/plus/web-search-mixed`) registers the provider `anysearch-deepseek`. `primaryId` / `fallbackId` are volatile config fields defaulting to `anysearch` / `deepseek-search-api`. Each search snapshots the ids, resolves the delegates through the lookup, runs the primary when registered and available, and falls back when the primary is unregistered, unavailable, or throws. An aborted signal or `WEB_ABORTED` propagates without a fallback attempt; identical ids are not retried; when no fallback can run, `WEB_PROVIDER_UNAVAILABLE` names both ids and carries the primary failure as `cause`. `available()` answers true when either delegate is usable; `ready()` asks the usable primary first, then the fallback.
- The bundle patch inserts the `web-search-mixed` row and pins `web.searchProvider: anysearch-deepseek`, restating `fetchProvider: http`. The Exa insert row and its `dshPlus.profile.dependencies` pin are removed; `packages/web/web-search-exa` source stays in the tree unmounted.
- The install-time capability interview swaps `exa` for `anysearch`: the answer writes `ANYSEARCH_API_KEY` to the deployment env file and no profile row, because the bundle mounts the provider and the distribution mounts the router. `EXA_API_KEY` stays an owned env name so a rewrite removes the retired assignment. `dsh-plus start` drops a retired `web-search-exa` insert row from the user layer before the launcher reads it, because the profile no longer installs that package.

## Alternatives considered

**Import the AnySearch package inside the router.** Rejected: it couples the Plus router to a third-party implementation and duplicates its credential handling; the seam lookup keeps delegation at the published extension point, resolved by id at call time.

**Keep a load-time env selector, as Exa had.** Rejected: the expression evaluates once and cannot fall back on a per-search failure, which is the whole requirement.

**Patch the fallback into `WebRuntime.search`.** Rejected: it hardcodes one deployment's routing into the official seam; a registered provider keeps the choice configurable and composable, and the seam change stays a read-only lookup.

**Keep Exa mounted but inert.** Rejected: retirement means the profile neither installs nor mounts it; an inert row still costs a dependency pin and a compatibility surface.

## Consequences

A search survives AnySearch quota exhaustion, outage, or a missing key through the DeepSeek Search API, and a deployment without the AnySearch bundle still searches through the fallback. The lookup is a new public Host surface on the seam; the archived observation-surface decision still stands for Remote consumers. The republish adds `@sparkelf/dsh-web` to the derived override set, so the next release publishes that build. A user-layer `web` selector row written by an operator or an earlier release still overrides the distribution pin until it is removed; the retirement cleanup drops only the retired Exa insert row, not operator routing. Fetch routing is unchanged (`http`).

## Testing

`packages/plus/web-search-mixed/tests/mixed.spec.ts` covers routing, cancellation, readiness, config changes, and disposal over the real seam; `composition.spec.ts` boots the seam, the router, and two scripted backends through the real Loader and a profile. `packages/web/web/tests/web.spec.ts` covers the lookup; `packages/bundle/plus/tests/capabilities.spec.ts` covers the interview swap, the retired-key cleanup, and the retired-row drop. `pnpm run verify:plus-governance` accepts the mixed row ownership and the new patch entry.

## Related

- [Web capability seam](2026-06-24-web-capability-seam.md) — the seam this provider composes.
- [Plus mounts Exa as its search provider](../../archived/architecture/2026-11-16-plus-mounts-exa-search-provider.md) — the superseded mount decision, archived with this change.