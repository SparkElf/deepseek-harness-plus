# Agent Note: MCP external exposure uses the backend unified entry and the auth-center token

Status: proposed

English | [中文](2026-12-11-mcp-unified-entry-auth-center.zh.md)

## Problem

The 2026-12-10 agent-scoped exposure draft (#796) recommended starting with a per-workspace MCP endpoint and an owner-self-signed bearer. External AI integrators would each discover and fill in workspace URLs, and every workspace owner would issue and revoke their own tokens outside the unified auth center. The user rejected both: external exposure must present one unified URL, and credentials must come from the unified auth center. #821 reverted the draft from master; the replacement design needs a decision record so the rejected direction is not re-proposed.

## Proposal

Adopt the replacement design ([docs/design/mcp-unified-exposure.md](../../../../docs/design/mcp-unified-exposure.md), review draft R1):

- Deployment: the backend unified MCP entry is the first-version form. KB/data-query retrieval stays on the implemented backend unified servers (`ai/knowledge-mcp`, `ai/data-query/mcp`); the agent-scoped session-tool/skill layer is a backend→workspace relay (the mobile-bridge relay pattern) terminating in a fresh-agent-per-connection server. stdio remains an optional local-development mode.
- Authentication: Bearer = the unified auth-center token accepted directly; an AuthGuard external-token path proxy-verifies every request through the existing verifyExternalAccessToken chain (SSO userinfo claims jh/gmsfz → account match) and signs a server-internal short JWT discarded after use — zero manual exchange. API Key (the existing x-api-key surface) is the long-term option; the certlogin-exchanged JWT is debug-only; OAuth 2.1 auto-refresh stays M3. No owner-self-signed tokens.
- Scope: reuse the ai-knowledge-mcp scope vocabulary and the kb-scope-policy fail-closed gates; no second policy.
- Phasing: the central gateway belongs to M1/M2, not an evaluation; M3 becomes attach/old-session + OAuth 2.1 evaluation.

Implementation still requires the security opt-in approval; this note records the approved direction, not shipped behavior. The external integration guide ([docs/user/guide/mcp-external-integration.md](../../../../docs/user/guide/mcp-external-integration.md)) documents the implemented unified URLs and the credential chain for integrators.

## Alternatives considered

**Per-workspace endpoints first (the #796 draft).** Each workspace exposes its own MCP URL and the owner issues bearers. Rejected by the user: external AI should not discover URLs per person, and self-signed tokens duplicate credential management outside the unified auth center.

**Move KB/data-query tools into workspace MCP servers (option C).** Rejected earlier (principle draft §3): guardian write authority, credentials, and personal scope would need cross-process bridges; the backend unified servers already implement retrieval with the caller's principal.

**Defer the central gateway to M3.** Rejected by the user ruling: the unified entry is the first-version form; only attach/old sessions and OAuth remain evaluations.

## Acceptance criteria

- The replacement design draft records the ruling (ADR-M-7/M-8 + the revision record) and passes the docs gates.
- The external integration guide documents the implemented unified URLs, the certlogin exchange, client snippets, scope rules, error codes, and token lifecycle.
- M1 implementation acceptance follows the design draft §6.2: unified-URL connection, routing isolation, disclosure projection, dispose release.

## Risks

- The relay hop adds one network boundary; mis-routing is countered by the ai-dsh-route binding precedent (userId, workspaceId, authTabId) and server-side owner re-check.
- Auth-center gateway unavailability fails closed (the GATEWAY_UNAVAILABLE precedent); external calls refuse rather than fall back to anonymous or self-signed credentials.
- The proposed `ai/agent-mcp` route is not implemented; the guide keeps implemented URLs separate from design assertions.
