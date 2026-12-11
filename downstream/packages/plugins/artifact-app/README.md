# @sparkelf/dsh-artifact-app

English | [中文](README.zh.md)

The DSH right-Sidebar entry for the DataOps cockpit (Artifact App): cockpit list, sandbox viewer, HTML file preview, template / component / cockpit model tools, the bundled visual style template library, external cockpit registry discovery with Host login (M1/M2), external share links, Ask the cockpit (Cockpit Copilot), and the `artifact-app-authoring` skill.

## Composition

| Part | Role |
| --- | --- |
| `GET /dsh-artifact-app/config` | the client reads render / gateway addresses and tab type |
| `GET /dsh-artifact-app/token` | the same-origin page reads the current workspace DataOps token (only for postMessage injection into the iframe) |
| `GET /dsh-artifact-app/apps` | cockpit list proxy (the browser holds no read-interface token) |
| `POST /dsh-artifact-app/preview` | HTML file preview: create/reuse a draft by file path |
| `GET /dsh-artifact-app/styles` | bundled visual style list (local package files; no DataOps call, no credential) |
| `GET /dsh-artifact-app/render/:id` | fetch HTML (`<appId>`, `template/<id>` or `style/<id>`), validate the contract, inject the document-theme reset / ECharts / runtime, return `text/html` + CSP |
| `GET /dsh-artifact-app/gateway/api/artifact-apps/:id/{query,call-api,html,export}` | the sandbox HTML's only egress; proxies only the fetch/detail/export interfaces, with CORS |
| `GET /dsh-artifact-app/open/events` | SSE: `open_cockpit` / `cockpit_updated`; the client opens tabs and refreshes the viewer accordingly |
| `GET /dsh-artifact-app/external-cockpits` | external cockpit registry list proxy (search / tag / page / pageSize) |
| `GET /dsh-artifact-app/external-cockpits/:id` | external cockpit detail proxy |
| `POST /dsh-artifact-app/external-cockpits/:id/link` | stable-link proxy; returns only HTTPS URLs, no ticket / Cookie |
| `GET /dsh-artifact-app/external-cockpits/:id/credentials` | list credential-manager metadata by `credential_type` + site origin; no secret |
| `POST /dsh-artifact-app/external-cockpits/:id/login` | in-Host Playwright login; headed only with explicit `mode=headed`; returns session id / screenshot address |
| `GET /dsh-artifact-app/external-cockpits/:id/sessions/:sessionId/screenshot` | return the session PNG; sessions bind by browser client id and TTL |
| `DELETE /dsh-artifact-app/external-cockpits/:id/sessions/:sessionId` | end the session immediately and clear storageState / screenshots |
| `GET/POST /dsh-artifact-app/shares`, `PATCH/DELETE /dsh-artifact-app/shares/:id` | share management API: create / list+audit / reschedule+recount / revoke (each call adjudicated by DataOps `canManage`) |
| `GET /dsh-artifact-app/share/:token` | share entry: Wanxiang sign-in check + READ/temporary-READ check, returns the read-only viewer shell page |
| `GET /dsh-artifact-app/share/:token/render` | share sandbox document: always reads the published version, injects runtime + CSP |
| `POST /dsh-artifact-app/share/:token/gateway/api/artifact-apps/:id/{query,call-api}` | share read-only data egress; export/html/grants forbidden, bound to the share's cockpit |
| `POST /dsh-artifact-app/ask` | Ask: lineage-scoped follow-up, AG-UI subset SSE streaming answer (signed in) |
| `POST /dsh-artifact-app/share/:token/ask` | share Ask: token-bound + rate-limited, read-only follow-up |
| `GET /dsh-artifact-app/copilot.js` | standalone copilot script loaded by the share shell page (same core as the React client) |

## Tools

Internal assets: `artifact_template_list`, `artifact_template_get`, `artifact_template_publish`, `component_search`, `component_read`, `cockpit_list`, `cockpit_get`, `cockpit_publish`, `cockpit_open`, `cockpit_update`, `cockpit_delete` (plugin approval), `cockpit_grant`, `cockpit_share` (create/list/update/revoke).

Style library: `artifact_style_list`, `artifact_style_get(style_id)` read the bundled visual style skeletons; they need no DataOps connection.

External registry (M1): `external_cockpit_search(query?, tag?, limit?)`, `external_cockpit_get(id)`, `external_cockpit_link(id)`. The three tools accept only search terms or registry ids, never arbitrary URLs; returned content is display metadata and stable links only, with no secret / Cookie / login recipe / launch ticket.

There is no `cockpit_create` / `cockpit_save_html` / `cockpit_preview`: a draft is simply an HTML file in the workspace.

## Style template library

`templates/<style>/` ships four self-contained single-file HTML skeletons (`index.html` + `manifest.json`): `tech-blue` (科技蓝黑, dark, default), `elegant-white` (淡雅白底, light), `red-gold` (红金主题, dark), `fusion` (国风科技融合, light). All four share one byte-identical layout grid (header + 4 KPI cards + a three-column two-row grid with a spanning center + footer) and demo script; only the CSS token layer (colors / fonts / radii) and decorations differ.

- Theme: each skeleton declares `<meta name="artifact-app-theme" content="dark|light">` plus the static `<html data-artifact-theme>` attribute. The render route, the sidebar viewer config and the share shell follow that declaration; undeclared documents keep the historical dark reset, so existing cockpits render unchanged.
- License gate: `manifest.license` is mandatory and non-empty; a style without a declared license is refused. All bundled artwork is self-drawn (CSS / inline SVG, MIT); no third-party code is copied, and no map is bundled. Adding a map requires a compliant source (Tianditu / Ministry of Civil Affairs geojson) with the map review number (审图号) displayed.
- Generation: the authoring skill picks a style by visual scenario (default `defaultStyle`, `tech-blue`), fills the `data-slot` regions with real `artifactApp.query` data and the block-lineage attributes required by authoring hard rule 10, and keeps the grid, tokens and runtime markers unchanged. A style id is not a DataOps `template_id`.

## Client

- Right-Sidebar tab `dataops-artifact-apps` (title "Cockpits"): internal segments "Internal assets" + "External cockpits".
- "Internal assets" keeps the original app / template / component lists, adds the bundled style library section (preview + add-to-conversation with a `style` reference), and the sandbox iframe viewer; external sources never enter that iframe.
- "External cockpits": registry list, keyword search, open stable link (new window), copy link; empty, loading, and error-retry states, plus a manual fallback link when the new window does not appear.
- The app card's "Share" button (visible only with `canManage`) opens the share dialog: create a link (expiry / use count / label), copy the link, reschedule / recount, revoke, and the audit list.
- HTML file viewer: matches only `/artifact-apps/**/*.html` whose file head contains `<meta name="artifact-app" content="cockpit">`; opening creates/reuses a preview draft and renders.
- `OpenCockpitBridge`: SSE → `betterSidebar.openTab` / `updateTab`.

## External cockpits (M1)

The scope is "registry discovery + links": registration, editing, permissions, and audit all live in the DataOps portal / API; the plugin is read-only.

The DataOps-side contract (the plugin calls accordingly; backend M1 must stay consistent):

```text
GET  /api/external-cockpits?search=&tag=&page=&pageSize=
     → { items: ExternalCockpit[], total, page, pageSize }
GET  /api/external-cockpits/:id
     → ExternalCockpit
POST /api/external-cockpits/:id/link
     → { id, url, expiresAt? }        # url 必须是绝对 HTTPS 地址
```

Fields of `ExternalCockpit` the plugin reads and may return to the model / page:

| Field | Description |
| --- | --- |
| `id` | registry id (letters, digits, `_`, `-`, max 64); not a URL |
| `name` / `description` | display information |
| `url` | external cockpit target address; the plugin blanks it when not HTTPS |
| `tags` / `ownerId` / `visibility` | tags, owner, `PRIVATE` / `DEPARTMENT` / `ALL` |
| `credentialType` / `credentialHint` | `http` / `custom` / `none` and account hint (no password) |
| `enabled` / `health` / `updatedAt` | enabled state, last probe, update time |

Extra backend fields such as `loginRecipe`, `allowedOrigins`, `cookie`, `token`, `password` never enter plugin output. `launchTicket` / `ticket` in the `link` response are likewise discarded; only the stable `url` is used, and it must be HTTPS.

Integration points:

- Authentication reuses the plugin's existing DataOps JWT: `credentialRef` (default `DATAOPS_ACCESS_TOKEN`) → `Authorization: Bearer` in `ArtifactApi.request`; no new secret.
- Permissions stay in DataOps: read interfaces use `artifact-app:read` by design (or the backend's final equivalent); the plugin does not replicate visibility rules.
- The backend response body is the object directly (consistent with `/api/artifact-apps`), without an extra `{code,data}` wrapper.
- If the backend returns 401, the plugin follows existing logic to report the `expired` state of `/integrations/dataops/auth-state`.

## External cockpits (M2: credentials + Host login + screenshots)

M2 adds one minimal closed loop on top of M1's registry discovery:

```text
用户点「登录并截图」
→ 面板读取 /credentials（按 credential_type + 站点 origin 匹配）
→ 用户选择凭据
→ Host 从 credential-manager 的 Host-only service 读取 secret
→ Playwright（默认 headless）新建隔离 context，执行 login recipe
→ 成功：截图 + storageState（仅进程内存，TTL）→ 面板显示截图 / 打开原站
→ 失败：MFA/验证码返回明确 code + headed 接管提示
```

### Login recipe

Registry detail may optionally return `loginRecipe`; otherwise the plugin config `externalLoginRecipes[<registry-id>]` is used (admins provide it in cordis.yml; neither model nor page can write a recipe):

```json
{
  "version": 1,
  "steps": [
    { "action": "goto", "url": "{{url}}" },
    { "action": "fill", "selector": "input[name=username]", "value": "{{username}}" },
    { "action": "fill", "selector": "input[type=password]", "value": "{{password}}" },
    { "action": "click", "selector": "button[type=submit]" },
    { "action": "waitForURL", "pattern": "**/dashboard" }
  ],
  "success": { "selector": "[data-cockpit-ready]" },
  "timeoutMs": 30000
}
```

- Actions: `goto` / `fill` / `click` / `waitForSelector` / `waitForURL` / `wait` (one of `selector`, `url`, or `ms`);
- Placeholders: `{{url}}`, `{{username}}`, `{{password}}`, `{{token}}`, `{{secret}}`, `{{secondary}}`; real values resolve only inside the Host;
- A recipe allows no arbitrary JS, arbitrary URL, control characters, or unclosed placeholders; `goto` allows only `{{url}}` or an allowlisted absolute HTTPS address;
- A recipe is not a secret container: admins must not write passwords/tokens as literals; credential fields use placeholders only.

### Security boundary

- Only registry ids are accepted, never arbitrary URLs; targets must be HTTPS, and navigation allows only `allowedOrigins` (default the cockpit origin);
- Each login creates a new browser context; no shared cookie jar; storageState / screenshots live only in Host memory, expire by TTL, and can be cleared immediately via the panel's "End session";
- Subresources allow only HTTPS/WSS and public hosts; loopback, private, link-local, and cloud-metadata addresses are rejected; HTTP is always blocked;
- Secrets never enter the model, page, URL, logs, or audit; audit carries only `cockpitId`, `credentialId`, mode, result, and duration;
- Headless by default; `mode: "headed"` must be explicitly chosen by the user, and a deployment can disable it with `externalHeadedEnabled: false`;
- The panel binds sessions with a random browser-session id; the DSH Host has no request seam authenticated by user principal, so this is not equivalent to multi-tenant identity authentication.

M2 still excludes: live CDP screencast, launch-ticket consumption, a UI for writing recipes to the DataOps registry, and automatic MFA handling. M3 re-evaluates live viewing and the headed takeover experience.

## Ask the cockpit (Cockpit Copilot)

Lineage-aware block-level follow-up questions; the approved design lives in `docs/design/cockpit-copilot.md` of the archived source repo `SparkElf/dsh-plugins-plus`.

- **Switch**: `<meta name="artifact-app-ai-copilot" content="true">` in the artifact HTML head is the only switch, off by default. The `artifact-app-authoring` skill writes it at authoring time per the user's wish; the client component and `/ask` mount/admit only when it is on.
- **Provenance**: every semantic block carries `data-provenance={resourceRef,sql,aggKey,asOf}` (baked blocks backfill the authoring run's execute_sql; query blocks write the same and pass `key` to `artifactApp.query`, with the runtime recording `window.__provenance[key]` as fallback). Managed Wyn blocks' pivot-coordinate variants share the same context schema; their execution channel waits for the bi-proxy bridge (currently an explicit 501).
- **Interaction**: hover a semantic block → a bot avatar + "Ask" indicator floats beside the block; click → a popover anchored to the block edge: preset chips for definition / period-over-period / top-3 drill-down plus 2-3 AI recommendations from the /ask first frame; Enter or a chip click → parameterized SQL (expandable) → execute_sql truth table → streaming explanation → follow-up chips. Esc/outside click closes; mobile long-press triggers.
- **Scoped**: execution sources are always rebuilt server-side from the artifact HTML declarations; a resourceRef outside the sources is 403, a seed SQL missing the declared definition is 403; the SQL guard allows a single SELECT/WITH, forbids writes and DDL, aliases ⊆ declarations, LIMIT≤200. DataOps remains the only authority for resource permissions.
- **Ephemeral**: follow-up conversations live in plugin-instance memory (TTL 30min, ≤8 turns, ≤100 messages FIFO), never in the DSH main session and never on disk; closing the popover discards them.
- **Model**: uses the existing `ctx.get('llm')` + `agentDefaultModel.currentSelection()`, zero new MCP/DSH tools; an unavailable llm returns 503.
- **WebMCP**: `navigator.modelContext.registerTool('ask-metric')` is an optional standard track; Config `webMcpEnabled` defaults false.

## External share links

### Link and sign-in path (cookie SSO)

A share link looks like `<portal origin>/dsh-artifact-app/share/<token>` and goes through the Wanxiang gateway:

1. **Signed in (silent)**: with a valid `dataops_dsh_session` cookie, Nginx `auth_request` admits silently
   and injects the caller's DataOps runtime JWT into `Authorization`. The plugin confirms identity against
   `/api/auth/me`, validates the share token, then renders the read-only viewer — no sign-in interaction at all.
2. **Signed out / expired (redirect)**: when the request reaches the plugin without a usable Bearer (direct
   connection, or `me` answers 401), the plugin 302-redirects to `<portal origin>/?returnUrl=<share path>`
   (the Wanxiang sign-in entry). Reopening the link after sign-in takes the silent path. Through the box
   Nginx without a cookie the 401 arises at the gateway (never reaching the plugin); a gateway-level redirect
   can be added with `error_page 401 = @share_login;` + `location @share_login { return 302 /?returnUrl=$request_uri; }`
   inside the `dsh-artifact-app` location (an optional deployment-side enhancement; this package does not change Nginx).

### Permission checks

- The caller's JWT hits DataOps `GET /api/artifact-apps/:id`: 200 = own READ/MANAGE (data fetches inject
  **the caller's own JWT**, audit records `via=grant`); 403/404 = no grant, the redeemed share token confers
  **temporary READ** (audit records `via=share`).
- Temporary READ applies only at the share boundary: HTML always reads the **published version**, fetched
  through the workspace credential; the iframe injects only the share-token placeholder, **never the issuer's
  JWT**; the share gateway recognizes the placeholder and fetches data with the workspace credential. DataOps
  remains the only authority for permanent grants.
- Read-only: the share gateway admits only `query`/`call-api`, and the cockpit id must equal the token's bound
  value; no export/html/grants/metadata writes.

### Token design

`s1.<base64url(payload)>.<base64url(HMAC-SHA256)>`, payload = `{ v, sid(share id), cid(cockpit id), exp, max }`.
The signing key is a workspace-local random 32 bytes (`share-secret`, 0600). Records (revocation state, used
count, label, creator) live in `shares.json` (atomic write); audit appends to `shares-audit.jsonl`
(create/update/revoke/open/deny/ask). The directory convention matches dataops-managed:
`$DSH_HOME/artifact-app/` (default `/workspace/.dataops/dsh/artifact-app/`).
Expiry/count are **record-authoritative** (after a reschedule, an old token's self-contained claims are
rejected); revocation takes effect immediately. Uses count "opening the share link"; render/gateway
subresources do not count but remain bound by signature/expiry/revocation.

### Routing boundary (important)

The Wanxiang Nginx routes `/dsh-artifact-app/*` by the caller's cookie to **the caller's own workspace**,
while share records and the signing key are workspace-local state, and the DataOps backend has no shares API.
Therefore:

- Share links work fully when "the gateway routes to the issuing workspace": shared-workspace deployments,
  the issuer opening their own link, standalone DSH.
- A cross-workspace recipient lands in their own workspace where the token cannot verify → an explicit
  refusal ("possibly issued by another workspace").
- True cross-workspace temporary READ needs a backend extension: an `artifact_app_shares` table +
  `POST/GET/DELETE /api/artifact-apps/:id/shares` (MANAGE-gated) + AuthGuard/resource services accepting
  `?shareToken=` as temporary-READ evidence (including revocation/count/expiry); the frontend/plugin then
  only passes the token through. That extension is out of this package's scope.

The existing grants flow (`cockpit_grant`, list visibility, both parties seeing the cockpit after a grant) is unchanged.

## Configuration

```yaml
- insert:
    - id: artifact-app
      name: '@sparkelf/dsh-artifact-app'
      config:
        baseUrl: http://host.docker.internal:3101   # DataOps API
        webBaseUrl: ''                              # 浏览器可达的 DataOps 前端；空则用请求 origin
        credentialRef: DATAOPS_ACCESS_TOKEN         # 与 dataops-managed 共用
        htmlMaxBytes: 2097152
        injectRuntime: true
        workspaceRoot: /workspace                   # html_path 的相对根
        requestTimeoutMs: 30000
        externalSessionTtlMs: 900000                # 登录会话（截图/storageState）内存 TTL
        externalMaxSessions: 20                     # 保留的会话上限，超出淘汰最旧
        externalLoginTimeoutMs: 45000               # 单次 recipe 总预算
        externalHeadedEnabled: true                 # false 时拒绝显式 headed
        externalBrowserChannel: ''                  # 例如 chrome；空则用 Playwright 自带浏览器
        externalLoginRecipes: {}                    # 可选：按 registry id 提供 M2 recipe
        askRatePerMinute: 12          # 登录态 /ask 每调用方 IP 每分钟上限
        askShareRatePerMinute: 6      # 外链 /ask 每 token 每分钟上限
        webMcpEnabled: false          # WebMCP registerTool 标准轨，默认关
        defaultStyle: tech-blue       # 生成驾驶舱未指定风格时的默认风格模板
```

## Security

- Cockpit HTML is treated as untrusted content: iframe `sandbox="allow-scripts"` (opaque origin), CSP forbids external links and allows only the DSH-origin gateway.
- The token enters neither HTML nor URL; the parent page injects it into the runtime closure via `postMessage`, re-fetching and re-sending on 401.
- The share token enters the URL (the nature of a share link): the signature prevents tampering, expiry and use count bound it, and it is revocable; audit records opens/denials. A temporary viewer's page never receives the issuer's JWT.
- Before publication, validate `window.artifactApp`, `artifactApp.ready()`, `data-slot="charts"`, no external resources, ≤ `htmlMaxBytes`; missing items return `TEMPLATE_CONTRACT_MISSING`.
- Authorization always lives in the DataOps API: the plugin does not replicate permission rules; the skill discloses by `artifact-app:create`.
- Ask is scoped: sources are rebuilt server-side, the seed SQL must hit a declared definition, cross-source is 403; share-state requests are token-bound and rate-limited; credentials never enter logs/audit/SSE/error copy.
- External cockpits accept only registry ids (the id regex in `external.ts`), rejecting URLs, paths, and control characters; all target links allow only `https:`. External pages use no iframe, no Cookie, and return no ticket / secret to the model.
- M2 login reads recipes only from registry detail or admin config; model tools add no login entry, and secrets never pass through the model. Playwright is an optional peer (`playwright` / `playwright-core`); when absent it returns `BROWSER_UNAVAILABLE` and the plugin still loads.

## Development

```bash
npm test           # vitest：API / 工具 / 面板 / broker（recipe、TTL、MFA、allowlist）/ 路由
npm run build      # tsdown：lib/index.js + lib/client.js + lib/copilot.js
npm run typecheck
```
