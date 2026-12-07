# @sparkelf/dsh-artifact-app

English | [中文](README.zh.md)

The DSH right-Sidebar entry for the DataOps cockpit (Artifact App): cockpit list, sandbox viewer, HTML file preview, template / component / cockpit model tools, external cockpit registry discovery with Host login (M1/M2), and the `artifact-app-authoring` skill.

## Composition

| Part | Role |
| --- | --- |
| `GET /dsh-artifact-app/config` | the client reads render / gateway addresses and tab type |
| `GET /dsh-artifact-app/token` | the same-origin page reads the current workspace DataOps token (only for postMessage injection into the iframe) |
| `GET /dsh-artifact-app/apps` | cockpit list proxy (the browser holds no read-interface token) |
| `POST /dsh-artifact-app/preview` | HTML file preview: create/reuse a draft by file path |
| `GET /dsh-artifact-app/render/:id` | fetch HTML, validate the contract, inject theme / ECharts / runtime, return `text/html` + CSP |
| `GET /dsh-artifact-app/gateway/api/artifact-apps/:id/{query,call-api}` | the sandbox HTML's only egress; proxies only these two gateway interfaces, with CORS |
| `GET /dsh-artifact-app/open/events` | SSE: `open_cockpit` / `cockpit_updated`; the client opens tabs and refreshes the viewer accordingly |
| `GET /dsh-artifact-app/external-cockpits` | external cockpit registry list proxy (search / tag / page / pageSize) |
| `GET /dsh-artifact-app/external-cockpits/:id` | external cockpit detail proxy |
| `POST /dsh-artifact-app/external-cockpits/:id/link` | stable-link proxy; returns only HTTPS URLs, no ticket / Cookie |
| `GET /dsh-artifact-app/external-cockpits/:id/credentials` | list credential-manager metadata by `credential_type` + site origin; no secret |
| `POST /dsh-artifact-app/external-cockpits/:id/login` | in-Host Playwright login; headed only with explicit `mode=headed`; returns session id / screenshot address |
| `GET /dsh-artifact-app/external-cockpits/:id/sessions/:sessionId/screenshot` | return the session PNG; sessions bind by browser client id and TTL |
| `DELETE /dsh-artifact-app/external-cockpits/:id/sessions/:sessionId` | end the session immediately and clear storageState / screenshots |

## Tools

Internal assets: `artifact_template_list`, `artifact_template_get`, `artifact_template_publish`, `component_search`, `component_read`, `cockpit_list`, `cockpit_get`, `cockpit_publish`, `cockpit_open`, `cockpit_update`, `cockpit_delete` (plugin approval), `cockpit_grant`.

External registry (M1): `external_cockpit_search(query?, tag?, limit?)`, `external_cockpit_get(id)`, `external_cockpit_link(id)`. The three tools accept only search terms or registry ids, never arbitrary URLs; returned content is display metadata and stable links only, with no secret / Cookie / login recipe / launch ticket.

There is no `cockpit_create` / `cockpit_save_html` / `cockpit_preview`: a draft is simply an HTML file in the workspace.

## Client

- Right-Sidebar tab `dataops-artifact-apps` (title "Cockpits"): internal segments "Internal assets" + "External cockpits".
- "Internal assets" keeps the original app / template / component lists and the sandbox iframe viewer; external sources never enter that iframe.
- "External cockpits": registry list, keyword search, open stable link (new window), copy link; empty, loading, and error-retry states, plus a manual fallback link when the new window does not appear.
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
```

## Security

- Cockpit HTML is treated as untrusted content: iframe `sandbox="allow-scripts"` (opaque origin), CSP forbids external links and allows only the DSH-origin gateway.
- The token enters neither HTML nor URL; the parent page injects it into the runtime closure via `postMessage`, re-fetching and re-sending on 401.
- Before publication, validate `window.artifactApp`, `artifactApp.ready()`, `data-slot="charts"`, no external resources, ≤ `htmlMaxBytes`; missing items return `TEMPLATE_CONTRACT_MISSING`.
- Authorization always lives in the DataOps API: the plugin does not replicate permission rules; the skill discloses by `artifact-app:create`.
- External cockpits accept only registry ids (the id regex in `external.ts`), rejecting URLs, paths, and control characters; all target links allow only `https:`. External pages use no iframe, no Cookie, and return no ticket / secret to the model.
- M2 login reads recipes only from registry detail or admin config; model tools add no login entry, and secrets never pass through the model. Playwright is an optional peer (`playwright` / `playwright-core`); when absent it returns `BROWSER_UNAVAILABLE` and the plugin still loads.

## Development

```bash
npm test           # vitest：API / 工具 / 面板 / broker（recipe、TTL、MFA、allowlist）/ 路由
npm run build      # tsdown：lib/index.js + lib/client.js
npm run typecheck
```
