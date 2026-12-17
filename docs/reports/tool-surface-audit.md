# Tool surface audit: model-visible tools on DSH 3080 (plus-291)

English | [中文](tool-surface-audit.zh.md)

- Date: 2026-12-17 (Asia/Shanghai).
- Status: audit report; baseline measurement was read-only. Round 2 source changes and the live profile MCP setting are recorded at the end; runtime measurement after release and restart is pending.
- Scope: running DSH on port 3080, Plus release plus-291 (`/root/.dsh/releases/plus/plus-291`), profile plus (`/root/.dsh/profiles/plus`).
- Evidence: the model-visible `tools` array in the latest `request/header` event of a standard main session (`session-2d355441-195d-46ca-891d-7ae48a9f6f47`); all four sampled standard sessions carry the same 150-tool schema.

## Summary

- Every request in a standard main session carries 150 tools; DSH's own token-meter heuristic (compact JSON character count divided by 4, plus 4) prices this schema at 53,831 tokens, matching the reported roughly 50k tokens spent on tools.
- The largest single source is the cua-driver MCP server: 51 tools, 59.8% of all tool schema characters, about 32,174 tokens. DSH's MCP client already supports on-demand loading (`toolLoading: on-demand`): only one loader tool and one catalog line per tool stay in the prompt (about 2,032 tokens together), and the model loads a tool when it needs it. Switching this one server saves about 30,142 tokens (56.0% of the whole tool surface).
- The other 99 tools total about 21,615 tokens. Plugin-specific tools (SQL workbench, API client, SSH manager, WeChat, GenUI, proactive agent, OfficeCLI, MinerU) total about 5,311 tokens and can use the same group/disclosure plus skill `sections` mechanism that knowledge-base already uses; knowledge-base already hides 29 administrative and write tools from normal sessions (about 10,249 tokens avoided), proving the mechanism works.
- Among official core tools, timeline (about 1,426 tokens), schedule (about 1,180), and session query (about 1,176) are the largest groups and serve core workflows without a dedicated skill trigger; gating them needs a product decision. In addition, `memory_context` is a deprecated alias of `memory_search` with identical description and parameter schema; removing or hiding it saves about 895 tokens.
- Recommendation order: P0 switch cua-driver MCP to on-demand loading (about -30k tokens), then P1 gate plugin tool groups behind their skills and hide the duplicate `memory_context` alias (about -7k tokens); with all items applied, the always-on tool surface drops from about 53.8k to about 16.2k tokens.

## Measured totals

| Metric | Value |
|---|---|
| Visible tools in a standard main session | 150 |
| Tool schema characters (compact JSON array) | 215,306 |
| Description characters | 77,750 |
| Parameter schema characters | 127,344 |
| Tool name and JSON structure characters | 10,212 |
| DSH heuristic tool tokens (ceil(chars / 4) + 4) | 53,831 |
| Description-only tokens at chars / 3.5 | 22,214 |
| System prompt text in the same session (for scale) | 12,792 chars, about 3,198 tokens |

The four sampled standard main sessions (`session-2d355441-195d-46ca-891d-7ae48a9f6f47`, `session-80165cea-76f8-4ffa-b2bd-7a26b6c7eaa0`, `session-a6c063f5-d209-4861-80df-ab2d44df6635`, `session-ab2ba8af-56c2-46ab-950b-4a628019416c`) each show the same 150 tools. The memory guardian session (`session-de50f22a-9984-489e-b0be-aa8cdfdb39d1`) sees 179 tools because knowledge-base exempts guardian sessions from disclosure masking; the 29 extra tools are exactly its hidden groups and total 40,996 characters, about 10,249 tokens that normal sessions do not pay.

## Ranked by package

The table ranks all 31 packages that contribute at least one visible tool. Schema characters are compact per-tool JSON (UTF-16 code units); the token column divides those characters by 4 (DSH's heuristic density), and description tokens divide description characters by 3.5; share is the percent of the 215,155-character per-tool sum. "Gated?" records whether the visible tools are hidden by skill disclosure today.

| Package (version) | Tools | Schema chars | Tokens | Desc chars | Desc tokens | Examples | Gated? | Recommendation |
|---|---|---|---|---|---|---|---|---|
| `@deepseek-ai/dsh-experimental-computer-use-cua-driver-mcp` (0.3.0-rc.2) | 51 | 128,695 | 32,174 | 47,758 | 13,645 | `get_window_state`, `click`, `run_steps`, +48 | No | P0: switch MCP server `cua-driver-mcp` to `toolLoading: on-demand`; the wrapper currently forces eager loading. |
| `@sparkelf/dsh-knowledge-base` (0.6.81) | 12 | 16,917 | 4,229 | 8,655 | 2,473 | `kb_search`, `kb_outline`, `memory_search`, `workflow_publish`, +8 | Partial (29 hidden groups) | Keep kb-core and mem-core visible; gate the 7 workflow-plaza tools (1,255 tokens) behind a dedicated skill trigger; drop the deprecated `memory_context` alias. |
| `@deepseek-ai/dsh-timeline` (0.3.0-rc.2) | 5 | 5,702 | 1,426 | 1,243 | 355 | `timeline_tasks`, `timeline_tree`, `timeline_read`, +2 | No | Core planning surface; keep visible unless timeline mode becomes opt-in. |
| `@deepseek-ai/dsh-tool-schedule` (0.3.0-rc.2) | 4 | 4,719 | 1,180 | 599 | 171 | `schedule_create`, `schedule_edit`, `schedule_list`, +1 | No | Core automation; keep visible; trim parameter descriptions (3,898 parameter chars). |
| `@deepseek-ai/dsh-tool-session-query` (0.3.0-rc.2) | 5 | 4,704 | 1,176 | 787 | 225 | `session_search`, `session_event_read`, +3 | No | Core history search; keep visible; trim parameter descriptions (3,623 parameter chars). |
| `@sparkelf/dsh-sql-workbench` (0.6.0) | 9 | 4,400 | 1,100 | 1,548 | 442 | `sql_run_query`, `sql_save_connection`, +7 | No | P1: declare `group`/`disclosure` and ship a `sql-workbench` skill; unlock on skill load or split query and connection tools into `sections`. |
| `@deepseek-ai/dsh-tool-fs` (0.3.0-rc.2) | 5 | 3,996 | 999 | 486 | 139 | `read`, `write`, `edit`, `apply_patch`, `read_image` | No | Core file tools; keep visible. |
| `@deepseek-ai/dsh-tool-subagent` (0.3.0-rc.2) | 3 | 3,854 | 964 | 1,647 | 471 | `subagent`, `subagent_fork`, `list_subagent_models` | No | Core delegation; keep visible; descriptions can be shortened. |
| `@sparkelf/dsh-api-client` (0.5.5) | 6 | 3,602 | 900 | 913 | 261 | `api_save_request`, `api_list_requests`, +4 | No | P1: add an `api-client` skill and declare a hidden group unlocked by `skill:api-client`. |
| `@deepseek-ai/dsh-tool-workflow` (0.3.0-rc.2) | 1 | 3,389 | 847 | 1,667 | 476 | `workflow` | No | Keep visible; its 1,667-character description is the largest non-knowledge-base description and should be trimmed per tool-design rules. |
| `@sparkelf/dsh-genui` (0.18.2-sparkelf.1) | 2 | 3,289 | 822 | 1,919 | 548 | `render_ui`, `validate_dsh_ui` | No | P1: add `group` and `disclosure` with `unlockBy: skill:genui`; the `genui` skill ships in the same package. |
| `@sparkelf/dsh-proactive-agent` (0.1.13) | 2 | 2,912 | 728 | 626 | 179 | `proactive_ledger`, `proactive_deliver` | No | P1: gate with `unlockBy: skill:proactive-agent`; verify heartbeat flows load the skill before calling these tools. |
| `@deepseek-ai/dsh-plugin-manager` (0.3.0-rc.2) | 1 | 2,691 | 673 | 851 | 243 | `plugin_manager` | No | Keep visible for plugin management; trim the 851-character description if desired. |
| `@sparkelf/dsh-ssh-manager` (0.7.6) | 8 | 2,605 | 651 | 794 | 227 | `ssh_execute_command`, `ssh_list_hosts`, +6 | No | P1: add an `ssh-manager` skill and declare a hidden group unlocked by `skill:ssh-manager`. |
| `@anysearch/anysearch-dsh` (0.1.8) | 3 | 2,441 | 610 | 485 | 139 | `anysearch_search`, `anysearch_batch_search`, `anysearch_capabilities` | No | Keep `web_search` as the default; gate or exclude the anysearch tools when the provider is not used. |
| `@sparkelf/dsh-officecli` (0.3.5) | 2 | 2,391 | 598 | 1,566 | 447 | `officecli`, `officecli-create` | No | P1: gate with office skills (`word`, `excel`, `pptx`, `officecli`); verify carrier skills load before calls. |
| `@deepseek-ai/dsh-tool-bash` (0.3.0-rc.2) | 1 | 2,280 | 570 | 795 | 227 | `bash` | No | Core shell tool; keep visible; description is long (795 chars). |
| `@deepseek-ai/dsh-tool-document` (0.3.0-rc.2) | 3 | 1,994 | 498 | 281 | 80 | `document_render`, `document_convert`, `document_recalculate` | No | Keep visible. |
| `@deepseek-ai/dsh-tool-subagent-control` (0.3.0-rc.2) | 3 | 1,824 | 456 | 1,214 | 347 | `list_agents`, `send_message`, `wait_agent` | No | Core team control; keep visible. |
| `@deepseek-ai/dsh-tool-goal` (0.3.0-rc.2) | 3 | 1,731 | 433 | 333 | 95 | `create_goal`, `get_goal`, `update_goal` | No | Keep visible. |
| `@sparkelf/dsh-wechat` (0.1.2) | 4 | 1,643 | 411 | 787 | 225 | `wechat_send_group_message`, `wechat_list_groups`, +2 | No | P1: add a `wechat` skill and declare a hidden group unlocked by `skill:wechat`. |
| `@deepseek-ai/dsh-tool-fs-search` (0.3.0-rc.2) | 2 | 1,452 | 363 | 441 | 126 | `glob`, `grep` | No | Core search; keep visible. |
| `@deepseek-ai/dsh-tool-ask-user` (0.3.0-rc.2) | 1 | 1,419 | 355 | 281 | 80 | `ask_user_question` | No | Core interaction; keep visible. |
| `@deepseek-ai/dsh-tool-jobs` (0.3.0-rc.2) | 3 | 1,153 | 288 | 250 | 71 | `job_output`, `job_list`, `job_kill` | No | Keep visible. |
| `@deepseek-ai/dsh-mcp-resources` (0.3.0-rc.2) | 3 | 1,013 | 253 | 206 | 59 | `list_mcp_resources`, `read_mcp_resource`, `list_mcp_resource_templates` | No | Keep visible. |
| `@deepseek-ai/dsh-tool-present` (0.3.0-rc.2) | 1 | 1,006 | 252 | 503 | 144 | `present` | No | Keep visible. |
| `@sparkelf/dsh-bot-agent` (0.2.9-alpha.286) | 2 | 966 | 242 | 279 | 80 | `bot_self_profile_get`, `bot_self_profile_update` | No | Keep visible. |
| `@deepseek-ai/dsh-tool-cordis` (0.3.0-rc.2) | 1 | 797 | 199 | 282 | 81 | `cordis_inspect` | No | Keep visible for plugin work. |
| `@deepseek-ai/dsh-tool-skill` (0.3.0-rc.2) | 1 | 600 | 150 | 183 | 52 | `skill` | No | Core; keep visible. |
| `@deepseek-ai/dsh-tool-web` (0.3.0-rc.2) | 2 | 566 | 142 | 175 | 50 | `web_search`, `web_fetch` | No | Core; keep visible. |
| `@sparkelf/dsh-mineru` (0.1.4) | 1 | 404 | 101 | 196 | 56 | `mineru_parse_pdf` | No | P1: gate on `skill:pdf` and mention the tool in the pdf skill, or leave visible. |

The top 10 packages account for 179,978 of 215,155 characters (83.7%): cua-driver MCP alone is 59.8%, knowledge-base 7.9%, and the next eight packages 16.0%. The remaining 21 packages account for 16.3%.

## Largest individual tools

The table lists the 12 largest non-CUA tools by schema characters; token counts use chars / 4.

| Tool | Package | Schema chars | Desc chars | Tokens | Note |
|---|---|---|---|---|---|
| `memory_context` | `@sparkelf/dsh-knowledge-base` | 3,579 | 1,955 | 895 | Deprecated alias of `memory_search` with identical description and parameters. |
| `memory_search` | `@sparkelf/dsh-knowledge-base` | 3,578 | 1,955 | 894 | Duplicate pair with `memory_context`; both are always visible. |
| `workflow` | `@deepseek-ai/dsh-tool-workflow` | 3,389 | 1,667 | 847 | Largest non-knowledge-base description. |
| `timeline_tasks` | `@deepseek-ai/dsh-timeline` | 2,880 | 535 | 720 | Mostly parameter schema. |
| `plugin_manager` | `@deepseek-ai/dsh-plugin-manager` | 2,691 | 851 | 673 | Single tool with many action-specific parameters. |
| `schedule_create` | `@deepseek-ai/dsh-tool-schedule` | 2,590 | 353 | 648 | Mostly parameter schema. |
| `session_search` | `@deepseek-ai/dsh-tool-session-query` | 2,288 | 347 | 572 | Mostly parameter schema. |
| `proactive_ledger` | `@sparkelf/dsh-proactive-agent` | 2,284 | 345 | 571 | Gated candidate under P1. |
| `bash` | `@deepseek-ai/dsh-tool-bash` | 2,280 | 795 | 570 | Long description and parameter schema. |
| `kb_search` | `@sparkelf/dsh-knowledge-base` | 1,917 | 1,539 | 479 | Long description; always visible core tool. |
| `api_save_request` | `@sparkelf/dsh-api-client` | 1,893 | 321 | 473 | Gated candidate under P1. |
| `subagent` | `@deepseek-ai/dsh-tool-subagent` | 1,859 | 668 | 465 | Core delegation tool. |

Inside cua-driver MCP the schemas are far larger: `get_window_state` is 11,302 characters (about 2,826 tokens) with a 4,944-character description, `run_steps` is 7,343, `click` 7,261, `set_config` 6,748, and `start_recording` 6,350. The single `get_window_state` tool is larger than the entire ssh-manager package (2,605 characters).

## How on-demand disclosure works today

`ctx.tools.register()` accepts `group` and `disclosure: { default: 'hidden', unlockBy }`. An unlock key is `skill:<name>` (unlocked when the skill loads) or `ref:<skill>:<refPath>` (unlocked when that reference is read through the skill tool's `ref` parameter); a skill frontmatter `sections` entry binds a tool group to a reference, so that group unlocks only on the reference read. See the [tools package README](../../packages/core/tools/README.md) and the [tools subsystem reference](../subsystems/tools.md#session-disclosure).

Only knowledge-base declares tool disclosure today. Its `TOOL_VISIBILITY` map in [toolVisibility.ts](../../downstream/packages/plugins/knowledge-base/src/toolVisibility.ts) declares 41 tools: always-visible groups kb-core (3), mem-core (2), and workflow (7); hidden groups kb-files (7), kb-admin (10), kg (4), and mem-write (8). Its skill file [SKILL.md](../../downstream/packages/plugins/knowledge-base/SKILL.md) binds kb-files to `references/organize.md` and `references/summarize.md` and kg to `references/graph.md`; the [memory skill](../../downstream/packages/plugins/knowledge-base/skills/memory/SKILL.md) binds mem-write to `references/guardian.md` and `references/reorg.md`.

A skill `sections` declaration cannot hide a tool whose owning package never declared `group` and `disclosure`; the disclosure coordinator reads those fields off the live registration. Every package other than knowledge-base currently registers tools without them, so gating those tools requires a package change (declaration plus skill and reference trigger) before a skill frontmatter change can take effect.

## Recommendations

### P0: switch the cua-driver MCP server to on-demand loading

Evidence: `@deepseek-ai/dsh-mcp-client` already implements `toolLoading: 'on-demand'`: the server contributes one loader tool, `mcp__<serverName>__load_tools`, and a system prompt section listing each raw tool name with the first description line, capped by `catalogDescriptionMaxLength` (default 160). The behavior and its limits are documented in the [mcp-client README](../../packages/mcp/mcp-client/README.md#on-demand-tool-loading).

Why it costs tokens today: the profile mounts `@deepseek-ai/dsh-experimental-computer-use-cua-driver-mcp` (`/root/.dsh/profiles/plus/cordis.patch.yml`, rows `computer-use` and `computer-use-cua-driver-mcp`). That wrapper's Config schema in [src/index.ts](../../packages/experimental/computer-use-cua-driver-mcp/src/index.ts) exposes `command`, `args`, `toolCallTimeoutMs`, `reconnect`, and `excludeTools`, and forwards them to `McpClient.Config` without `toolLoading`, so the server defaults to eager loading and all 51 schemas ride every request.

Change path (recommended): add optional `toolLoading` (`eager` by default) and `catalogDescriptionMaxLength` to the wrapper Config and forward them to `McpClient.Config`; then set `toolLoading: on-demand` on the profile's `computer-use-cua-driver-mcp` row. Keep the wrapper so the `computerUse` reservation remains intact. Alternative: mount `@deepseek-ai/dsh-mcp-client` directly with `serverName: cua-driver-mcp` and `toolLoading: on-demand` when the reservation is not needed.

Estimated effect: the 51 CUA tools are 128,695 characters, about 32,174 tokens today. On demand they cost the loader definition (about 426 characters, about 107 tokens) plus the catalog (7,702 characters, about 1,926 tokens), about 2,032 tokens together, saving about 30,142 tokens (56.0% of the whole 53,831-token tool surface). Lowering `catalogDescriptionMaxLength` to 80 shrinks catalog lines to about 4,742 characters and saves another roughly 690 tokens; `excludeTools` (already supported by the wrapper, default `browser_*`) can drop unused tools entirely.

Caveats from the mcp-client contract: a loaded tool joins only the calling agent's tool list, and subagents, forks, and resumed sessions start without loaded tools (they can call the loader); loaded tools live in the agent's own scope and bypass `tools.restrict()` allow and deny masks, so execution guards must deny sensitive loadable tools; the catalog is a system prompt section and changes when the server tool list changes.

### P1: gate plugin tool groups with skill triggers

Each gated tool needs `group` and `disclosure` declarations on its definition (following the knowledge-base `declareToolVisibility()` pattern) plus a skill trigger: `skill:<name>` for whole-skill unlock, or a `sections` entry for reference-read unlock.

| Package | Tools | Tokens | Existing skill | Recommendation and change |
|---|---|---|---|---|
| `@sparkelf/dsh-genui` | 2 | 822 | `genui` (ships in package) | Add group `genui` with hidden default and `unlockBy: skill:genui` to `render_ui` and `validate_dsh_ui`; verify the model loads `genui` before emitting UI. |
| `@sparkelf/dsh-proactive-agent` | 2 | 728 | `proactive-agent` (ships in package) | Add a hidden group with `unlockBy: skill:proactive-agent` to `proactive_ledger` and `proactive_deliver`; verify heartbeat and guardian flows load the skill first. |
| `@sparkelf/dsh-officecli` | 2 | 598 | `word`, `excel`, `pptx`, `data-dashboard` (ship in package); `officecli` in catalog | Add a hidden group with `unlockBy` on the office skills; check that carrier skills load before `officecli` calls. |
| `@sparkelf/dsh-mineru` | 1 | 101 | `pdf` (user skill at `/root/.dsh/skills/pdf`) | Add a hidden group with `unlockBy: skill:pdf` and mention `mineru_parse_pdf` in the pdf skill so the loaded tool is discoverable. |
| `@sparkelf/dsh-sql-workbench` | 9 | 1,100 | none | Add a `sql-workbench` skill to the package; declare group `sql` hidden with `unlockBy: skill:sql-workbench` (optionally split query tools and connection-management tools into sections). |
| `@sparkelf/dsh-api-client` | 6 | 900 | none | Add an `api-client` skill; declare group `api` hidden with `unlockBy: skill:api-client`. |
| `@sparkelf/dsh-ssh-manager` | 8 | 651 | none | Add an `ssh-manager` skill; declare group `ssh` hidden with `unlockBy: skill:ssh-manager`. |
| `@sparkelf/dsh-wechat` | 4 | 411 | none | Add a `wechat` skill; declare group `wechat` hidden with `unlockBy: skill:wechat`; keep the tools only in the WeChat-enabled profile. |

These eight packages total 34 tools and 21,246 schema characters, about 5,311 tokens (9.9% of the surface). Gating applies on demand: once the skill loads in a session, the tools return to that session's tool list and cost their full schema again.

### P2: other reductions and what to leave visible

- Knowledge-base workflow plaza group: 7 tools, 5,019 characters, about 1,255 tokens. The visibility map keeps this group visible because scheduled workflow-plaza sessions and plaza tasks call these tools without loading the knowledge-base skill, and no reliable unlock trigger exists; do not bind it to the knowledge-base skill sections. Leave it visible unless a dedicated workflow-plaza skill trigger is added.
- Deprecated `memory_context` alias: 3,579 characters, about 895 tokens. The source marks it as a deprecated alias of `memory_search` kept for existing prompts and skills; description and parameter schema are identical. Remove the registration from the default surface after checking references, or hide it behind a legacy skill trigger.
- Description and parameter trimming for always-visible tools: descriptions are 77,750 characters (36.1%) and parameter schemas 127,344 characters (59.2%). Apply the tool-design rules from the `agent-experience` skill: put parameter rules on the parameter, state each fact once, delete obvious constraints. The largest descriptions are `memory_context` and `memory_search` (1,955 characters each), `workflow` (1,667), `kb_search` (1,539), `validate_dsh_ui` (1,155), and `kb_outline` (1,153); the largest parameter schemas include `timeline_tasks`, `schedule_create`, `session_search`, `proactive_ledger`, and `bash`.
- Leave core official tool groups visible: timeline (5 tools, 1,426 tokens), schedule (4 tools, 1,180), session query (5 tools, 1,176), file tools (5 tools, 999), subagent (3 tools, 964), tool workflow (1 tool, 847), document (3 tools, 498), and the remaining small core groups. They have no natural skill trigger and hiding them would add discovery calls or missed-tool failures.

## Expected savings

| Stage | Change | Est tokens | Saving |
|---|---|---|---|
| Baseline | 150 visible tools | 53,831 | - |
| P0 | cua-driver MCP on demand: 51 tools become one loader plus a 51-line catalog | 23,689 | -30,142 |
| P0 + P1 | gate the eight plugin groups (34 tools) | 18,378 | -5,311 |
| plus workflow plaza | gate 7 knowledge-base workflow tools | 17,123 | -1,255 |
| plus `memory_context` | hide or remove 1 duplicate alias | 16,228 | -895 |
| Total | 92 full tool schemas removed from the always-on list | 16,228 | -37,603 (69.8%) |

These figures count tool schema tokens only; after a skill loads or the model calls `load_tools`, the unlocked tool definitions return to that session's tool list and cost their schema again. Estimates use DSH's /4 heuristic; real provider tokenization differs.

## Round 2 changes (2026-12-17)

Round 2 implements the P0 and P1 tool-loading changes in the `feat/tool-surface-governance` worktree; the packages are not released yet.

- **cua-driver MCP on-demand loading**: `packages/bundle/plus/src/capabilities.ts` now writes `toolLoading: on-demand` into the `computer-use-cua-driver-mcp` row when creating or editing a profile, and the live `/root/.dsh/profiles/plus/cordis.patch.yml` row has the same setting (backed up before the edit). The MCP server contributes one loader tool plus one catalog line per driver tool instead of all 51 schemas; the expected saving is about 30,142 tokens once the profile is restarted.
- **Skill-gated plugin groups**: model-facing tools in `@sparkelf/dsh-sql-workbench` (group `sql`), `@sparkelf/dsh-api-client` (`api`), `@sparkelf/dsh-ssh-manager` (`ssh`), `@sparkelf/dsh-wechat` (`wechat`), `@sparkelf/dsh-officecli` (`officecli`), `@sparkelf/dsh-proactive-agent` (`proactive`), `@sparkelf/dsh-genui` (`genui`), `@sparkelf/dsh-mineru` (`mineru`), and the seven knowledge-base `workflow_*` tools (`workflow`) declare `disclosure: { default: 'hidden', unlockBy }`. Each owning package ships or already ships a skill whose frontmatter `sections` binds the group to a reference (`references/tools.md` for the new skills and the Word/Excel/PPTX carriers, `references/workflow-plaza.md` for the knowledge-base workflow tools, and `references/tools.md` for proactive-agent and genui); reading that reference unlocks the group for the session. The skill providers expose the parsed `metadata.sections` to the skill registry; `mineru` unlocks on loading the existing external `pdf` skill.
- **Expected reduction**: the gated plugin groups remove about 5,311 tokens and the knowledge-base workflow group about 1,255 tokens from the resident tool surface; together with the MCP switch the resident surface is expected to drop by about 36.7k tokens (from 53.8k to roughly 17.1k). `memory_context` remains visible in this round. Loading a skill or reference adds those tool schemas back for that session.
- **Verification status**: package tests cover the new tool declarations, the parsed skill sections metadata, and the hidden-by-default behavior. Measuring the restarted deployment is pending package release and profile restart.

## Method and limitations

- Measurement: decompressed `/root/.dsh/sessions/--root-projects--/session-2d355441-195d-46ca-891d-7ae48a9f6f47/session.v4.jsonl.zstd`, read the last `request/header` event, and used `header.tools`. Counts and character lengths are exact UTF-16 lengths of compact JSON; the token figure applies `estimateToolsTokens` from `packages/llm/token-meter` (`ceil(JSON.stringify(tools).length / 4) + 4`).
- Attribution: matched each observed tool name against host `lib/index.js` definitions of the packages installed under `/root/.dsh/profiles/plus/node_modules`; `mcp__cua-driver-mcp__*` tools belong to the MCP server started by the cua-driver-mcp wrapper. Per-package schema characters sum to 215,155; the array adds 151 separator and bracket characters, giving 215,306.
- Disclosure checks: read the `group` and `disclosure` fields in installed host libraries, the knowledge-base visibility map, and SKILL.md frontmatter `sections` across the installation and skill roots; verified the guardian session's 179-tool list equals the 150 standard tools plus the 29 hidden knowledge-base tools.
- Limits: this is a static and session-log audit; no runtime or source change was applied or tested. Token numbers are DSH's heuristic, not a provider tokenizer count. Gating changes need package releases and skill edits; profile-only changes exist for the MCP on-demand switch (after wrapper passthrough) and `excludeTools`.
