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

### Known Limitations

- Before JWT synchronization, or when DataOps rejects current permissions, the MCP client exposes the corresponding connection or tool error.
