# @sparkelf/dsh-dataops-managed

English | [中文](README.zh.md)

This is the DeepSeek Harness integration plugin for DataOps-managed workspaces. It accepts the current DataOps session JWT and provides DataOps tools through credential-backed HTTP MCP; DSH Settings shows a read-only identity and permission summary.

The package starts no OAuth flow and exposes no connect, reauthorize, or disconnect control. The DataOps parent supplies its existing JWT to one fixed Host route; the plugin stores it as a DSH credential, and the MCP transport resolves the current value before every request. DataOps APIs decide the allowed operations from the JWT principal's current roles and resource grants.

Install this package only in a DataOps-managed profile. Standalone DSH deployments that need user authorization use @sparkelf/dsh-dataops-integration; the two packages must not be installed together.

### Wanxiang Branding

The Apply Wanxiang branding setting defaults on and persists in the local browser. When enabled, the sidebar, collapsed rail, New Session welcome view, document title, and favicon use the Wanxiang Data Platform identity; disabling it immediately restores the official DSH identity. The four-unit welcome mark animates a subtle isometric expansion only on hover-capable devices when reduced motion is not requested.

The workspace name follows `platform/workspace_brand_name` and the logo follows `platform/brand_logo`; the portal's own `platform/brand_name` only names portal pages and never renames the workspace. The Host reads them through `/integrations/dataops/branding` with a short cache. The workspace reads them on startup and refreshes periodically and when it becomes visible again, so a portal save lands without a page refresh. An unset workspace name, or a failed read, falls back to the built-in 万相AI中台 default rather than the portal name; a custom image logo replaces the inline mark, while the default keeps the theme-aware inline mark.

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

- Before JWT synchronization, or when DataOps rejects current permissions, the MCP client exposes the corresponding connection or tool error.
