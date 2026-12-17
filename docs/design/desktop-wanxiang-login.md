# Desktop 万相 (DataOps) login and connection

English | [中文](desktop-wanxiang-login.zh.md)

- Date: 2026-12-17. Status: design.

## Context

The intranet team edition runs DeepSeek Harness in a DataOps workspace container. The DataOps portal embeds DSH as an iframe through a per-tab route token, and the gateway attaches the current workspace bearer as `Authorization: Bearer <jwt>` on every browser request; `dataops-managed` adopts that header into the shared credential `DATAOPS_ACCESS_TOKEN`. Portal login (password and MFA, OIDC SSO, or certificate login) is owned by the DataOps portal, and the browser session slides with activity.

The Windows desktop Host runs on `127.0.0.1` with an OS-assigned port and authenticates its own renderer through the private `dsh-desktop-session` cookie. There is no DataOps gateway in front of it, the renderer origin is `dsh-app://app`, and the existing welcome flow only covers DeepSeek Platform sign-in or a provider API key.

## Connection architecture

- One connection implementation: `dataops-managed` handles both environments. There is no separate `dataops-integration` plugin; that package is retired and archived. Desktop team editions mount `dataops-managed` and the shared team data plugins, not a second connector.
- Environment detection: in a managed workspace container the presence of the gateway environment markers selects managed mode, where the plugin adopts the request bearer as before. In a standalone desktop install with no gateway and no injected header, the plugin selects standalone mode and runs OAuth 2.0 authorization code with PKCE against DataOps.
- Builder input: the installer builder supplies only the 万相 address, as `baseUrl` (the API origin the Host calls) and `webBaseUrl` (the browser-facing portal origin; it defaults to `baseUrl`). Both are validated absolute HTTP(S) origins with no path, query, credentials, or fragment.
- Client-constructed callback: the OAuth callback URL is constructed by the client from the DSH Host loopback origin (`http://127.0.0.1:<webServer port>`) plus `/integrations/dataops/callback`; the builder never supplies it. `dataops-managed` owns the single-use state, PKCE S256 verifier, 10-minute transaction TTL, code exchange at `/api/auth/dsh/token`, userinfo verification, credential storage under the shared `DATAOPS_ACCESS_TOKEN` reference, and the DataOps MCP server at `/api/ai/data-query/mcp`.
- Login page: authorization uses the same 万相 login/authorize page as the web flow (`/api/auth/dsh/authorize`); the portal handles password/MFA, SSO, and certificate login.
- Host surface for desktop: authenticated `GET /integrations/dataops/connection` reports `mode`, `baseUrl`, `webBaseUrl`, `connected`, `state` (`unknown`/`valid`/`expired`), the account identity, and any running connect operation; authenticated `POST /integrations/dataops/oauth/start` creates or resumes the PKCE transaction and returns `{ authorizationUrl }`; the callback route is anonymous on the Host loopback origin and returns a short result page. `GET /integrations/dataops/auth-state` still reports the observed credential state.
- The callback route accepts only the single-use state and PKCE-bound authorization code; the state and verifier are deleted on first use and expire after ten minutes. The credential value never reaches the renderer; desktop reads only configured/connected/state facts and the account display record.

## Desktop startup, login, and in-place navigation

- Startup check: after the Host is ready, desktop reads `GET /integrations/dataops/connection` and falls back to the stored `DATAOPS_ACCESS_TOKEN` presence only when that route is unavailable.
- Valid credential (`connected: true` and state not `expired`) enters the AI workspace (the DSH main UI) directly, without showing the welcome gate.
- Missing credential, an `expired` state, or a Wanxiang team build without a configured address does not force the authorization page. A build with a configured Wanxiang address, the team edition flag (`dshDesktopEdition: team`), or the Host connection route shows the Wanxiang onboarding welcome window with two choices: "Sign in to Wanxiang" and "Skip and enter the workspace". Skipping enters the DSH workspace directly; base DSH and Plus capabilities remain available, only Wanxiang-dependent features (dataops-managed query, knowledge base, MCP tools) are unavailable, and the Connections and Settings surfaces show "Not connected to Wanxiang" with a later sign-in path. Builds with no Wanxiang signal keep the stock DeepSeek welcome behavior.
- Sign in from onboarding or Settings: desktop calls `POST /integrations/dataops/oauth/start` and navigates the main Electron window in place to the returned authorization URL. It does not open another window and does not call `shell.openExternal`.
- After login, DataOps redirects to the loopback callback in the same window. Desktop detects the callback navigation, waits briefly for the Host to report `connected: true` and state `valid`, then navigates the same window back to `dsh-app://app/` (AI workspace). A failed or cancelled callback leaves the result page in the window and re-shows the onboarding choice when that window still exists; the user can navigate back and retry.
- A `401` from DataOps records `state: 'expired'`; startup offers the onboarding choice, and an in-session prompt asks the user to sign in again through the same in-window login flow.
- In-place navigation rule: every page transition triggered for 万相 (login/authorize, loopback callback, portal home, DataOps web pages) navigates the current main window; no new `BrowserWindow` and no system-browser window is opened for these transitions. Only unrelated external links keep the existing system-browser behavior.
- If the Host handshake is not available in a profile (the connection route returns 404 or the OAuth start route fails), desktop treats the presence of the shared DataOps credential as the gate and opens the portal home at `webBaseUrl` in the same window as a safe fallback; this handshake coupling is a tracked TODO until `dataops-managed` standalone is present in every team build.

## Runtime configuration and workspace connection

- Desktop persists the user's Wanxiang address in `<userData>/desktop/wanxiang.json`. The packaged manifest value (`dshDesktopWanxiang`) or development environment is the default until the user saves an override; an empty or absent manifest value means unconfigured and the app still starts normally.
- Settings → General → Wanxiang shows the connection status (`Not connected to Wanxiang`, `Connected to Wanxiang`, or `Wanxiang sign-in expired`), an address input, a "Sign in to Wanxiang" action that saves the address and starts the in-window sign-in flow, and "Open Wanxiang portal" when an address exists. This row is available in every desktop build so a skip-configuration installer can be configured after installation.
- Saving an address writes the desktop overlay `<userData>/desktop/wanxiang.patch.yml` (`- id: dataops-managed` with `baseUrl`, `webBaseUrl`, and `authMode: standalone`). The desktop Host loads that overlay with `--patch`; the Host's HMR profile watcher reloads `dataops-managed` with the new origins, and desktop waits for `GET /integrations/dataops/connection` to report those origins before starting OAuth.
- When `dataops-managed` is mounted, the Connections page's Wanxiang account shows "Not connected to Wanxiang" and a connect action for later sign-in. Without a connection, desktop raises no fatal errors and does not block the workspace: local sessions and base capabilities work, while Wanxiang tools are unavailable until the user configures the address and signs in.

## Logo and DataOps web pages

- Logo click: the expanded sidebar brand/logo in the DSH workspace calls the desktop `wanxiang.openPortal` action and navigates the same window in place to the 万相 portal home at `webBaseUrl`. The collapsed rail logo keeps its sidebar expand toggle.
- Returning to DSH: in-window history back returns from the portal to the DSH workspace. Desktop supports the mouse back button, Alt+Left on Windows/Linux, and Cmd+[ or Cmd+Left on macOS while the window is on a 万相 origin or the callback; navigating to DSH again also reloads `dsh-app://app/`. Host-hosted sessions remain intact; the SPA reloads.
- DataOps web pages: the portal origin `webBaseUrl` is opened in the same desktop window using the Electron session's portal cookies. SSO and MFA are handled by the portal login page. `baseUrl` stays the Host-side API origin and `webBaseUrl` is always explicit on desktop so resource tabs and portal links resolve to the portal rather than the Host origin.

## Installer builder fields

- 万相 URL (optional): the builder field `DSH_DESKTOP_WANXIANG_URL` (validated HTTP(S) origin without path, query, credentials, or fragment) and optional `DSH_DESKTOP_WANXIANG_WEB_URL` for a split portal/API deployment are written to the packaged manifest as `dshDesktopWanxiang: { baseUrl, webBaseUrl }`; `webBaseUrl` defaults to `baseUrl`. When the URL is omitted or empty, the manifest omits `dshDesktopWanxiang` (or leaves it empty) and the application still packages and starts normally; the user configures the address and sign-in later in Settings. The profile config for `dataops-managed` receives the same origins from the desktop overlay when configured.
- Team edition: `DSH_DESKTOP_EDITION=team` writes `dshDesktopEdition: team` into the manifest so the Wanxiang onboarding choice is offered even in a skip-configuration build; materialize the team bundle and plugin set (`dataops-managed`, `knowledge-base`, `ocr`, `artifact-app`, `task-bus`, `group-chat`, `dataops-im`, `data-insight`, `query-result-analysis`, and the remaining shared team plugins) into `$DSH_HOME/profiles/desktop`; no `dataops-integration`.
- Browser: egolite is bundled as the fallback portal/login browser surface; the default path uses the Electron window in place.
- Dependencies: provided through the intranet Astrum dependency supply described in [desktop Astrum](dsh-plus-desktop-astrum.md); the installer completes dependency installation asynchronously with sidebar progress.
- Model and branding: the team profile seeds the deployment's model provider (the 万相 user token is not a model API key), supplies 万相 brand assets, and sets `webBaseUrl`/`baseUrl`/`credentialRef` for the shared team plugins.

## Remaining risks and follow-ups

- Refresh: the current DataOps OAuth access token has no refresh token and expires with the remaining `AuthSession`; long-lived desktop sessions need a rotating refresh grant or a revocable desktop runtime grant on the DataOps side.
- In-session `401` action: the existing `dataops-managed` client prompt must invoke the desktop in-window login action rather than reloading the page; the desktop Settings Wanxiang row already provides that action.
- Secret storage: decide whether the desktop team profile adds an OS credential provider (Windows Credential Manager/DPAPI via Electron `safeStorage`) instead of `credentials.yaml`.
- Offline and failure UX: portal unreachable, callback failure, and the handshake fallback need explicit retry/cancel copy and a way to stay in the workspace with local sessions.
- Multi-server and reset: changing the 万相 URL after a credential exists overwrites the desktop overlay and reloads `dataops-managed`; moving machines and restoring `$DSH_HOME` backups still need one documented reset path.
