# Agent Note: dataops-managed selects managed JWT or standalone OAuth

Status: implemented

English | [中文](2026-12-17-dataops-managed-standalone-oauth.zh.md)

## Problem

The standalone `@sparkelf/dsh-dataops-integration` plugin was a second DataOps connection implementation beside `@sparkelf/dsh-dataops-managed`. Desktop and standalone builds needed the OAuth flow that `dataops-integration` carried, while DataOps-managed containers needed the gateway-injected JWT adoption that `dataops-managed` carried. Two owners duplicated the DataOps MCP wiring, credential references, and user journey, and `dataops-integration` registered its callback route under the default Host authentication policy, so a redirect from the system browser to the loopback callback was refused.

## Decision

`@sparkelf/dsh-dataops-managed` owns both connection transports and selects one at activation. `authMode: auto` (default) selects `managed` when any DataOps-managed workspace environment marker is set (`DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL`, `DATAOPS_AI_WORKSPACE_INTERNAL_TOKEN`, or `DATAOPS_AI_WORKSPACE_USER_ID`) and `standalone` otherwise; `managed` and `standalone` pin the transport explicitly. Managed mode keeps request-bearer adoption on `managed-auth` and `auth-state` and exposes no connect controls. Standalone mode does not adopt request headers and answers `managed-auth` with 409.

Standalone mode runs OAuth 2.0 authorization code with PKCE against `baseUrl`: scope `openid dataops.mcp`, client `deepseek-harness-plus`, and the installer builder supplies only the 万相 origin. The DSH Host constructs the callback URL from its own WebServer origin plus `/integrations/dataops/callback` (or the configured `callbackOrigin`); an empty `webBaseUrl` uses the `baseUrl` origin. The callback route is registered `auth: 'anonymous'` and relies on a random 43-character single-use state, an S256 PKCE verifier, and a ten-minute transaction TTL. The callback exchanges the code at `/api/auth/dsh/token`, verifies identity at `/api/auth/dsh/userinfo`, stores the token under `credentialRef` (default `DATAOPS_ACCESS_TOKEN`), and mounts the DataOps MCP client through the same `ensureMcp` path as managed mode. `targetCredentialRef` (default `DATAOPS_DSH_TARGET`) binds the installation to the approving account; sign-out revokes the grant, clears the credential, and rotates a writable target.

The Host reports `GET /integrations/dataops/connection` (`mode`, `baseUrl`, `webBaseUrl`, `connected`, `state`, account identity, and any running connect operation) and creates or resumes a PKCE transaction through `POST /integrations/dataops/oauth/start` returning `{ authorizationUrl }`; `GET /integrations/dataops/auth-state` reports `{ state, mode }`. Standalone also registers the connector account under `@sparkelf/dsh-dataops-managed` on the Plugins page so Connect, Authorize again, Sign out, and Retry are available there.

`@sparkelf/dsh-dataops-integration` is archived at `downstream/archived/plugins/dataops-integration`. It is removed from the workspace, release manifest, dataops-web profile, and impact domains; the Connectors tab's 万相 row now points at `@sparkelf/dsh-dataops-managed@0.4.13`.

## Alternatives considered

**Keep both plugins and mount the right one per edition.** Rejected: desktop team editions already mount `dataops-managed` for its tools, skills, branding, and browser bridge, and a second DataOps connection plugin leaves two owners for one credential and one MCP server.

**Detect managed mode only from a request header.** Rejected: the connection transport decides which routes and connector account are registered at activation, before any browser request arrives; the managed container's stable environment markers identify the transport without waiting for traffic, while an explicit `authMode` covers deployments that diverge.

**Install a temporary `webserver/request` listener for each OAuth attempt.** Rejected: an exact anonymous callback route with single-use state and PKCE binding exposes only the code-exchange handler, rejects unknown or replayed states without touching the pending transaction, and does not depend on middleware ordering.

**Start a second loopback HTTP listener for the callback.** Rejected: the DSH WebServer already listens on the Host loopback origin and can host the exact callback path; a separate listener would introduce a second origin, port lifecycle, and teardown surface.

## Consequences

Managed container behavior is unchanged, while a desktop or standalone profile works with only `baseUrl` configured. The callback is reachable from the system browser and in-window desktop navigation without a DSH cookie, and the code is exchanged once into the shared credential so the existing team data plugins resolve the same token. The OAuth access token still expires with the DataOps `AuthSession` because DataOps issues no refresh token; users reconnect through the connector account section or the re-login prompt. OS-backed credential storage and desktop onboarding UI remain separate follow-ups.