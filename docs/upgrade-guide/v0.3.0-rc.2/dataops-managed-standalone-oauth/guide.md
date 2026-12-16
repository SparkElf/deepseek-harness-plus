---
kind: upgrade-guide
description: "The standalone DataOps connector moves from @sparkelf/dsh-dataops-integration into @sparkelf/dsh-dataops-managed."
---

# Replace the DataOps integration plugin with dataops-managed

English | [中文](guide.zh.md)

## Change

`@sparkelf/dsh-dataops-integration` is archived and no longer part of the workspace or release profile. Its OAuth 2.0 authorization code + PKCE flow now lives in `@sparkelf/dsh-dataops-managed`: `authMode: auto` selects managed JWT adoption when the DataOps-managed workspace environment markers are present and standalone OAuth otherwise. A standalone profile configures `baseUrl` (the 万相 origin), optionally `webBaseUrl`, `credentialRef` (default `DATAOPS_ACCESS_TOKEN`), `targetCredentialRef` (default `DATAOPS_DSH_TARGET`), and `callbackOrigin` (defaults to the DSH WebServer loopback origin). The OAuth callback at `/integrations/dataops/callback` now runs without Host authentication and is protected by the single-use PKCE state. Profiles that still mount `dataops-integration`, or that rely on its `DATAOPS_MCP_TOKEN` credential for the shared team data plugins, need to move to `dataops-managed` and reconnect.

## Migration

1. Remove the `dataops-integration` row from the profile's `cordis.patch.yml` (or uninstall `@sparkelf/dsh-dataops-integration` from the profile) and make sure `dataops-managed` is installed and enabled.
2. Configure `dataops-managed` with `baseUrl` pointing at the 万相 origin; set `webBaseUrl` only for a split portal/API deployment. Use `credentialRef: DATAOPS_ACCESS_TOKEN` so `knowledge-base`, `group-chat`, and the other team plugins read the same credential; keep `targetCredentialRef` at its default unless the old `DATAOPS_DSH_TARGET` must be preserved.
3. Start DSH and open the Plugins page's `dataops-managed` bundle detail; if the credential does not carry over, click **Connect DataOps**, complete login on the 万相 authorize page, and verify `GET /integrations/dataops/connection` reports `mode: "standalone"`, `connected: true`, and `state: "valid"`.