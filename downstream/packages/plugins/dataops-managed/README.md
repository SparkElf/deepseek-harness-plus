# @sparkelf/dsh-dataops-managed

English | [中文](README.zh.md)

This is the DeepSeek Harness integration plugin for DataOps (万相) workspaces. It selects one DataOps connection transport from the process environment and provides DataOps tools through credential-backed HTTP MCP; DSH Settings shows a read-only identity and permission summary.

In a DataOps-managed workspace container, the DataOps gateway attaches the current workspace bearer as `Authorization: Bearer <jwt>` to browser requests. The plugin detects the container from the `DATAOPS_AI_WORKSPACE_*` environment markers, adopts that header into the shared DSH credential on the `managed-auth` and `auth-state` routes, and exposes no connect, reauthorize, or disconnect control. The MCP transport resolves the current credential before every request. DataOps APIs decide the allowed operations from the JWT principal's current roles and resource grants.

In a standalone or desktop installation with no gateway, the plugin runs DataOps OAuth 2.0 authorization code with PKCE. The Plugins page's connector account section, or `POST /integrations/dataops/oauth/start`, returns the DataOps authorize page at `/api/auth/dsh/authorize` on `baseUrl`. DataOps redirects the browser to the DSH Host's own loopback callback (`<webServer origin>/integrations/dataops/callback` unless `callbackOrigin` is configured), which validates the single-use state and PKCE verifier, exchanges the code at `/api/auth/dsh/token`, verifies the identity at `/api/auth/dsh/userinfo`, and stores the token in the shared `credentialRef` (`DATAOPS_ACCESS_TOKEN` by default). The callback route is exempt from Host authentication and relies on the unguessable single-use state and PKCE binding. The `targetCredentialRef` (`DATAOPS_DSH_TARGET`) binds the installation to the first approving DataOps account; sign-out revokes the grant, clears the credential, and rotates a writable target. The access token expires with the DataOps `AuthSession`; there is no background refresh.

### Configuration

- `authMode` — `auto` (default) selects `managed` when any of `DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL`, `DATAOPS_AI_WORKSPACE_INTERNAL_TOKEN`, or `DATAOPS_AI_WORKSPACE_USER_ID` is set, and `standalone` otherwise; `managed` and `standalone` pin the transport explicitly.
- `baseUrl` — DataOps API origin; the installer builder supplies this 万相 address.
- `webBaseUrl` — browser-facing DataOps origin used by the resource sidebar and logo links; in standalone mode an empty value uses the `baseUrl` origin.
- `credentialRef` — shared DSH credential reference; defaults to `DATAOPS_ACCESS_TOKEN`.
- `targetCredentialRef` — standalone OAuth connection-target credential reference; defaults to `DATAOPS_DSH_TARGET`.
- `callbackOrigin` — optional explicit DSH browser origin for the OAuth callback; defaults to the DSH WebServer origin (protocol, bind host, and bound port).
- `GET /integrations/dataops/connection` — authenticated route reporting `mode`, `baseUrl`, `webBaseUrl`, `connected`, `state`, the account identity, and any running connect operation; `GET /integrations/dataops/auth-state` reports the observed credential state and mode.

```yaml
- id: dataops-managed
  config:
    baseUrl: https://wanxiang.example.com
```

### Wanxiang Branding

The Apply Wanxiang branding setting defaults on and persists in the local browser. When enabled, the sidebar, collapsed rail, New Session welcome view, document title, and favicon use the Wanxiang Data Platform identity; disabling it immediately restores the official DSH identity. The four-unit welcome mark animates a subtle isometric expansion only on hover-capable devices when reduced motion is not requested.

The workspace name follows `platform/workspace_brand_name` and the logo follows `platform/brand_logo`; the portal's own `platform/brand_name` only names portal pages and never renames the workspace. The Host reads them through `/integrations/dataops/branding` with a short cache. The workspace reads them on startup and refreshes periodically and when it becomes visible again, so a portal save lands without a page refresh. An unset workspace name, or a failed read, falls back to the built-in 万相AI中台 default rather than the portal name; a custom image logo replaces the inline mark, while the default keeps the theme-aware inline mark.

In the portal-hosted workspace, clicking the expanded sidebar brand asks the DataOps portal shell to return to its home page on desktop. Mobile clients (narrow viewport, mobile browser, or native shell) keep the workspace shell's own brand action.

### Model Experience

The package adds namespaced DataOps MCP tool schemas but never places the JWT in the system prompt, tool arguments, results, or Session log. Authentication adds no model tokens and does not affect the KV cache.

### Permission-Based Tool Disclosure

The workspace's DataOps role decides which skill and review tools the model can see. The plugin reads `/api/ai/review/context` when the JWT changes, on the first connect, and whenever the review-context route refreshes, then registers or disposes tools according to the `skill:*` capabilities and review role. A tool the principal cannot use is never offered. Execution does not re-read the role; DataOps still performs final authorization, parameter validation, approval and audit on every API call. `dataops_api_docs` is disclosed only to 超级管理员 and 管理员; it searches `/api/openapi.json` read-only. The backend's MCP workflow tools — `workflow_query`, `workflow_definition`, `workflow_deployment`, and `workflow_run_control` — are likewise disclosed only to 超级管理员: their model-facing names are `mcp__<serverName>__<name>`, and the plugin maps that name back to the declaration so a group-chat room hides any tool its speaker could not use. The same scope is applied to the skill catalog through `ctx.skills.useViewer`; the skill center's connector tab reads `/api/dsh-skill-center/connectors`, which omits capabilities the account cannot use.

### Browser Version Notice

The shell-overlay banner prompts an upgrade when the browser is below its engine floor. The threshold table in `src/client/browser-version.ts` (rendered by `BrowserVersionPrompt.tsx`) is a copy of the authoritative table in the DataOps frontend (`frontend/src/modules/account/browserVersion.ts`, SparkElf/dataops); the repos share no package, so a threshold change must land in both in the same batch. Floors benchmark Chrome 150 stable (2026-06-30) against same-period engines: Chromium ≥150 (Chrome/Chromium/Edge/ego lite; ego lite ships a plain Chrome token), Gecko ≥152 (Firefox 152.0 shipped 2026-06-16; GeckoView's independent weekly version 162 ≥ 152, so the Android shell never prompts), Safari ≥26 (Apple year naming since 2025-09). An unrecognized engine renders nothing.

| Engine state | Banner | Action |
| --- | --- | --- |
| Chromium below 150 | current version + floor | offline bridge installer download |
| Firefox/GeckoView below 152 | current version + floor | own-channel upgrade guidance, no Chromium installer |
| Safari below 26 | current version + floor | system-update guidance, no Chromium installer |
| At or above floor, or unknown engine | none | — |

The banner is advice, dismissible via Later, and never blocks the workspace; its action stays the workspace bridge-installer route. The DataOps login page and browser-bridge page present the same table and offer a three-choice download dialog: ego lite (official online installer, the Chromium default), Firefox (official download page, the Gecko/WebKit default and the fallback for machines that cannot install ego lite), and the intranet offline Chrome package (Chrome 159, same-origin direct download, always visible). Legacy devices that cannot run a current engine follow the chrome60 downgrade bundle in `docs/design/mobile-p0-webview.md` §3.3 (feature detection, not UA sniffing).

### Known Limitations

- Before the managed JWT is synchronized or a standalone OAuth login completes, or when DataOps rejects the current permissions, the MCP client exposes the corresponding connection or tool error.
- A standalone OAuth access token expires with the DataOps `AuthSession`; reconnect from the connector account section or the re-login prompt.
