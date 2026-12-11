---
description: "The Plus fallback search provider for ctx.web: tries the primary registered provider and falls back to the fallback provider on absence, unavailability, or failure."
kind: "package-reference"
---

# @sparkelf/dsh-web-search-mixed

English | [中文](README.zh.md)

## Summary

With `dsh-web-search-mixed`, one pinned `searchProvider` routes each search through two registered backends: the primary serves when it is registered and usable, and the fallback serves when the primary is unregistered, unavailable, or fails. The Plus profile pins `anysearch-deepseek`, with [AnySearch](https://github.com/anysearch-team/anysearch-dsh) primary and the official DeepSeek Search API fallback, so a search keeps working when AnySearch has no quota, no key, or an outage. Delegates are resolved by id through `ctx.web.getSearchProvider()` at call time; this package imports no backend package.

## Table of Contents

- [Use this package](#use-this-package)
  - [When to choose it](#when-to-choose-it)
  - [Minimal configuration](#minimal-configuration)
  - [Fallback semantics](#fallback-semantics)
  - [Failures and recovery](#failures-and-recovery)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

## Use this package

<a id="when-to-choose-it"></a>
### When to choose it

Choose it when a deployment wants one search backend preferred and another as a safety net, without a per-search choice. It is a Host plugin over the official [web seam](../../web/web/README.md); it registers no Client half and no settings section of its own.

<a id="minimal-configuration"></a>
### Minimal configuration

```yaml
- insert:
    - id: web-search-mixed
      name: '@sparkelf/dsh-web-search-mixed'

- id: web
  config:
    searchProvider: anysearch-deepseek
    fetchProvider: http
```

| Field | Default | Meaning |
|---|---|---|
| `primaryId` | `anysearch` | Registry id of the search provider tried first. |
| `fallbackId` | `deepseek-search-api` | Registry id used when the primary cannot serve the search. |

Both fields are volatile: a settings change applies to the next search without remounting. The delegates themselves are mounted by their own rows or bundles; this package only routes between whatever is registered.

<a id="fallback-semantics"></a>
### Fallback semantics

- The primary runs when it is registered and its `available()` answers true; its result returns unchanged.
- The fallback runs when the primary is unregistered, unavailable, or its search throws. A primary failure is logged before the fallback attempt.
- A cancelled search is never retried: an aborted signal or a `WEB_ABORTED` failure propagates without a fallback attempt.
- `available()` answers true when either delegate is usable; `ready()` answers from the primary when it is usable and ready, otherwise from the fallback.
- When both ids name the same provider, the failed provider is not retried.

<a id="failures-and-recovery"></a>
### Failures and recovery

When both delegates fail, the fallback's error propagates. When no fallback can run, the provider throws `WebError` `WEB_PROVIDER_UNAVAILABLE` naming both ids, with the primary failure as `cause` when it had one. The seam still enforces `request.maxResults` on whichever result returns.

## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Function plugin: `name`/`inject`/`Config`/`apply`, registering one `MixedSearchProvider` with `ctx.web` |
| [`src/provider.ts`](src/provider.ts) | `MixedSearchProvider`: call-time delegate lookup, availability, readiness, and the fallback search routing |

The provider snapshots the delegate ids once per operation, so one search never mixes two config sections. Registration is an effect of the plugin fiber: disposing the fiber unregisters the provider.

</details>

## Further Exploration

- [Web seam](../../web/web/README.md) — provider registration, selection, and the id lookup this package composes.
- [dsh-tool-web](../../web/tool-web/README.md) — the model-facing `web_search` tool over the seam.
- [Plus distribution](../../bundle/plus/README.md) — the profile layer that pins this provider.

## Model Experience

Indirectly, through `dsh-tool-web`, which renders the seam's normalized search results; this provider contributes no prompt or schema of its own.

#### KV Cache effect

No direct invalidation; the named consumer owns any request-prefix changes.

## Known Limitations and Deferred Work

- **Search only** — the package registers a search provider; fetch routing stays with the configured fetch provider, and a fetch fallback would be a separate registration.
- **One fallback step** — routing is primary-then-fallback, not a chain; a third backend is a profile-layer composition, not a config field.
- **The thrown code names the final failure** — when both delegates fail, consumers routing on the error code see the fallback's code; the primary failure travels as `cause` only when no fallback can run.