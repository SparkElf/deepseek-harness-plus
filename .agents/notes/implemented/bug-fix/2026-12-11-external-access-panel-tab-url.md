# Agent Note: External Access panel requests ride the per-tab route prefix

Status: implemented

English | [中文](2026-12-11-external-access-panel-tab-url.zh.md)

## Problem

The External Access panel (`dataops-managed` client `ExternalAccessSection`) reads the unified MCP entry URLs and manages the caller's MCP API keys through root-absolute fetches: `fetch(\`/${MCP_ACCESS_PATH}\`)` and `fetch(\`/${MCP_KEYS_PATH}\`)`. The portal mounts DSH under a per-tab path prefix `/dsh/t/<token>/`, and only requests that carry that prefix reach the workspace Host through the `/dsh` proxy. A root-absolute request resolves against the portal origin root, leaves the `/dsh` proxy, and lands on the portal SPA fallback (`text/html`). The panel's JSON parsers reject the HTML body, so the three URL cards stay in their loading state and key issuance returns `null`. The standalone root mount is unaffected, because there the root path is the workspace Host itself.

The same plugin's other workspace calls already resolve against the document base: `branding-client` uses `tabUrl(BRANDING_PATH)`, and the managed-auth and browser-bridge calls use `tabUrl()` / `new URL(path, document.baseURI)`. The External Access client was the inconsistent one.

## Decision

The four fetch helpers — `fetchMcpAccess`, `fetchMcpKeys`, `issueMcpKey`, `revokeMcpKey` — resolve their paths through `tabUrl()`. `tabUrl` reads `document.baseURI` on every call and prefixes the workspace path with the base pathname, so a route-token renewal that swaps the document base in place takes effect on the next request. At the standalone root mount the base pathname is `/`, so `tabUrl` returns the unchanged root path and the previous behavior is preserved.

## Alternatives considered

**Add an `/integrations` proxy route to the portal or the backend HTTP forward service.** Rejected. The backend forward service deliberately excludes `/integrations/*` because those paths conflict with the portal's own managed-auth routes; widening the forwarding surface would re-open that conflict. A portal proxy would duplicate the per-tab path resolution the `/dsh` route already performs. The defect is the client's URL resolution, and it is fixed where every other workspace client already resolves correctly.

## Consequences

The panel loads its URL cards and issues, lists, and revokes keys inside the embedded portal iframe. The change is client-only: the Host routes and the DataOps backend are unchanged. The `dataops-managed` package version advances so consumers do not install the stale build; the deployment picks the fix up at the next workspace image rebuild and adopt, and the standalone DSH mount is unaffected.

## Testing

The focused Vitest file `tests/external-access-client.test.ts` covers the standalone root mount (no regression), the per-tab prefix for all four helpers, and a negative control asserting that the pre-fix root-absolute pattern drops the prefix `tabUrl` preserves. Against the pre-fix code the four per-tab tests fail; with `tabUrl` they pass. `tests/branding-client.test.ts` confirms the shared `tabUrl` path is unchanged. A full-identity iframe recheck on the deployed portal records the same contrast at the wire: the root-absolute GET returns the `text/html` SPA fallback, the `tabUrl` GET returns `application/json`, the issue POST returns the one-time plaintext, and DELETE revokes.