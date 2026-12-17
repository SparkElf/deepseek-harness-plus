# DSH 3080（plus-291）工具面审计：模型可见工具、来源与按需披露建议

[English](tool-surface-audit.md) | 中文

- 日期：2026-12-17（Asia/Shanghai）。
- 状态：审计报告；基线测量为只读实测。第二轮源码改动与在线 profile 的 MCP 配置记录见文末；发布并重启后的运行时测量待补。
- 范围：运行在 3080 端口的 DSH，Plus 发布 plus-291（`/root/.dsh/releases/plus/plus-291`），profile plus（`/root/.dsh/profiles/plus`）。
- 证据：标准主会话最新 `request/header` 事件中的模型可见 `tools` 数组（`session-2d355441-195d-46ca-891d-7ae48a9f6f47`）；抽样的 4 个标准会话工具 schema 完全相同（150 个工具）。

## 摘要

- 标准主会话每次请求都携带 150 个工具；按 DSH 自己的 token 计量启发式（紧凑 JSON 字符数除以 4 再加 4）计算为 53,831 tokens，与用户反馈的工具约占 5 万 tokens 吻合。
- 最大来源是 cua-driver MCP 服务器：51 个工具，占全部工具 schema 字符的 59.8%，约 32,174 tokens。DSH 的 MCP 客户端已支持按需加载（`toolLoading: on-demand`）：提示词里只保留 1 个加载工具和每个工具一行目录（合计约 2,032 tokens），模型需要时再加载具体工具。仅切换这一项就能省约 30,142 tokens（整个工具面的 56.0%）。
- 其余 99 个工具合计约 21,615 tokens。插件类工具（SQL 工作台、API 客户端、SSH 管理器、微信、GenUI、proactive agent、OfficeCLI、MinerU）合计约 5,311 tokens，可以复用 knowledge-base 已经在用的 group/disclosure 加技能 `sections` 机制按需披露；knowledge-base 已经把 29 个管理和写入工具从普通会话里隐藏（约省 10,249 tokens），证明这套机制有效。
- 官方核心工具里，timeline（约 1,426 tokens）、schedule（约 1,180）和会话查询（session query，约 1,176）是最大的几组，服务于核心工作流且没有专用技能触发点；是否门控需要产品决策。另外 `memory_context` 是 `memory_search` 的废弃别名，描述和参数 schema 完全相同；删除或隐藏它能省约 895 tokens。
- 建议顺序：P0 把 cua-driver MCP 改成按需加载（约 -3 万 tokens），然后 P1 把插件工具组挂到各自技能后面并隐藏重复的 `memory_context` 别名（约 -7k tokens）；全部落地后，常驻工具面从约 53.8k 降到约 16.2k tokens。

## 实测总量

| 指标 | 数值 |
|---|---|
| 标准主会话可见工具数 | 150 |
| 工具 schema 字符数（紧凑 JSON 数组） | 215,306 |
| 描述字符数 | 77,750 |
| 参数 schema 字符数 | 127,344 |
| 工具名与 JSON 结构字符数 | 10,212 |
| DSH 启发式工具 token（ceil(字符数 / 4) + 4） | 53,831 |
| 仅描述按 字符数 / 3.5 估算的 token | 22,214 |
| 同一会话的系统提示词文本（作对比） | 12,792 字符，约 3,198 tokens |

抽样的 4 个标准主会话（`session-2d355441-195d-46ca-891d-7ae48a9f6f47`、`session-80165cea-76f8-4ffa-b2bd-7a26b6c7eaa0`、`session-a6c063f5-d209-4861-80df-ab2d44df6635`、`session-ab2ba8af-56c2-46ab-950b-4a628019416c`）都显示相同的 150 个工具。记忆守护会话（`session-de50f22a-9984-489e-b0be-aa8cdfdb39d1`）看到 179 个工具，因为 knowledge-base 豁免了守护会话的披露遮罩；多出的 29 个工具正好是它的隐藏组，合计 40,996 字符，约 10,249 tokens，普通会话无需承担。

## 按包排名

表格列出所有 31 个至少贡献一个可见工具的包。schema 字符数是每个工具的紧凑 JSON（UTF-16 码元）；token 列按字符数除以 4 估算（DSH 启发式密度），描述 token 按描述字符数除以 3.5 估算；占比是相对 215,155 字符（逐工具求和）的百分比。“Gated?”表示当前可见工具是否被技能披露隐藏。

| 包（版本） | 工具数 | Schema 字符 | Tokens | 描述字符 | 描述 Tokens | 示例 | Gated? | 建议 |
|---|---|---|---|---|---|---|---|---|
| `@deepseek-ai/dsh-experimental-computer-use-cua-driver-mcp` (0.3.0-rc.2) | 51 | 128,695 | 32,174 | 47,758 | 13,645 | `get_window_state`、`click`、`run_steps` 等 48 个 | 否 | P0：把 MCP 服务器 `cua-driver-mcp` 改成 `toolLoading: on-demand`；包装层当前强制 eager 加载。 |
| `@sparkelf/dsh-knowledge-base` (0.6.81) | 12 | 16,917 | 4,229 | 8,655 | 2,473 | `kb_search`、`kb_outline`、`memory_search`、`workflow_publish` 等 8 个 | 部分（29 个隐藏组） | 保持 kb-core 和 mem-core 可见；把 7 个 workflow-plaza 工具（1,255 tokens）挂到专用技能触发点后面；去掉废弃的 `memory_context` 别名。 |
| `@deepseek-ai/dsh-timeline` (0.3.0-rc.2) | 5 | 5,702 | 1,426 | 1,243 | 355 | `timeline_tasks`、`timeline_tree`、`timeline_read` 等 2 个 | 否 | 核心规划工具面；保持可见，除非 timeline 模式改为显式启用。 |
| `@deepseek-ai/dsh-tool-schedule` (0.3.0-rc.2) | 4 | 4,719 | 1,180 | 599 | 171 | `schedule_create`、`schedule_edit`、`schedule_list` 等 1 个 | 否 | 核心自动化工具；保持可见；精简参数描述（参数占 3,898 字符）。 |
| `@deepseek-ai/dsh-tool-session-query` (0.3.0-rc.2) | 5 | 4,704 | 1,176 | 787 | 225 | `session_search`、`session_event_read` 等 3 个 | 否 | 核心历史检索工具；保持可见；精简参数描述（参数占 3,623 字符）。 |
| `@sparkelf/dsh-sql-workbench` (0.6.0) | 9 | 4,400 | 1,100 | 1,548 | 442 | `sql_run_query`、`sql_save_connection` 等 7 个 | 否 | P1：声明 `group`/`disclosure` 并在包内新增 `sql-workbench` 技能；按技能加载解锁，或用 `sections` 把查询工具和连接管理工具拆开。 |
| `@deepseek-ai/dsh-tool-fs` (0.3.0-rc.2) | 5 | 3,996 | 999 | 486 | 139 | `read`、`write`、`edit`、`apply_patch`、`read_image` | 否 | 核心文件工具；保持可见。 |
| `@deepseek-ai/dsh-tool-subagent` (0.3.0-rc.2) | 3 | 3,854 | 964 | 1,647 | 471 | `subagent`、`subagent_fork`、`list_subagent_models` | 否 | 核心委派工具；保持可见；描述可以缩短。 |
| `@sparkelf/dsh-api-client` (0.5.5) | 6 | 3,602 | 900 | 913 | 261 | `api_save_request`、`api_list_requests` 等 4 个 | 否 | P1：新增 `api-client` 技能，声明隐藏工具组并由 `skill:api-client` 解锁。 |
| `@deepseek-ai/dsh-tool-workflow` (0.3.0-rc.2) | 1 | 3,389 | 847 | 1,667 | 476 | `workflow` | 否 | 保持可见；它的 1,667 字符描述是 knowledge-base 之外最长的描述，应按工具设计规则精简。 |
| `@sparkelf/dsh-genui` (0.18.2-sparkelf.1) | 2 | 3,289 | 822 | 1,919 | 548 | `render_ui`、`validate_dsh_ui` | 否 | P1：给 `render_ui` 和 `validate_dsh_ui` 加上 `group` 与 `disclosure`，并设置 `unlockBy: skill:genui`；`genui` 技能随同一个包发布。 |
| `@sparkelf/dsh-proactive-agent` (0.1.13) | 2 | 2,912 | 728 | 626 | 179 | `proactive_ledger`、`proactive_deliver` | 否 | P1：用 `unlockBy: skill:proactive-agent` 门控；验证心跳流程会先加载技能再调用这些工具。 |
| `@deepseek-ai/dsh-plugin-manager` (0.3.0-rc.2) | 1 | 2,691 | 673 | 851 | 243 | `plugin_manager` | 否 | 插件管理保留可见；如有需要可精简 851 字符的描述。 |
| `@sparkelf/dsh-ssh-manager` (0.7.6) | 8 | 2,605 | 651 | 794 | 227 | `ssh_execute_command`、`ssh_list_hosts` 等 6 个 | 否 | P1：新增 `ssh-manager` 技能，声明隐藏工具组并由 `skill:ssh-manager` 解锁。 |
| `@anysearch/anysearch-dsh` (0.1.8) | 3 | 2,441 | 610 | 485 | 139 | `anysearch_search`、`anysearch_batch_search`、`anysearch_capabilities` | 否 | 默认保留 `web_search`；不使用该提供方时门控或排除 anysearch 工具。 |
| `@sparkelf/dsh-officecli` (0.3.5) | 2 | 2,391 | 598 | 1,566 | 447 | `officecli`、`officecli-create` | 否 | P1：用 Office 技能（`word`、`excel`、`pptx`、`officecli`）门控；验证载体技能在调用前已加载。 |
| `@deepseek-ai/dsh-tool-bash` (0.3.0-rc.2) | 1 | 2,280 | 570 | 795 | 227 | `bash` | 否 | 核心 shell 工具；保持可见；描述较长（795 字符）。 |
| `@deepseek-ai/dsh-tool-document` (0.3.0-rc.2) | 3 | 1,994 | 498 | 281 | 80 | `document_render`、`document_convert`、`document_recalculate` | 否 | 保持可见。 |
| `@deepseek-ai/dsh-tool-subagent-control` (0.3.0-rc.2) | 3 | 1,824 | 456 | 1,214 | 347 | `list_agents`、`send_message`、`wait_agent` | 否 | 核心团队控制工具；保持可见。 |
| `@deepseek-ai/dsh-tool-goal` (0.3.0-rc.2) | 3 | 1,731 | 433 | 333 | 95 | `create_goal`、`get_goal`、`update_goal` | 否 | 保持可见。 |
| `@sparkelf/dsh-wechat` (0.1.2) | 4 | 1,643 | 411 | 787 | 225 | `wechat_send_group_message`、`wechat_list_groups` 等 2 个 | 否 | P1：新增 `wechat` 技能，声明隐藏工具组并由 `skill:wechat` 解锁。 |
| `@deepseek-ai/dsh-tool-fs-search` (0.3.0-rc.2) | 2 | 1,452 | 363 | 441 | 126 | `glob`、`grep` | 否 | 核心检索工具；保持可见。 |
| `@deepseek-ai/dsh-tool-ask-user` (0.3.0-rc.2) | 1 | 1,419 | 355 | 281 | 80 | `ask_user_question` | 否 | 核心交互工具；保持可见。 |
| `@deepseek-ai/dsh-tool-jobs` (0.3.0-rc.2) | 3 | 1,153 | 288 | 250 | 71 | `job_output`、`job_list`、`job_kill` | 否 | 保持可见。 |
| `@deepseek-ai/dsh-mcp-resources` (0.3.0-rc.2) | 3 | 1,013 | 253 | 206 | 59 | `list_mcp_resources`、`read_mcp_resource`、`list_mcp_resource_templates` | 否 | 保持可见。 |
| `@deepseek-ai/dsh-tool-present` (0.3.0-rc.2) | 1 | 1,006 | 252 | 503 | 144 | `present` | 否 | 保持可见。 |
| `@sparkelf/dsh-bot-agent` (0.2.9-alpha.286) | 2 | 966 | 242 | 279 | 80 | `bot_self_profile_get`、`bot_self_profile_update` | 否 | 保持可见。 |
| `@deepseek-ai/dsh-tool-cordis` (0.3.0-rc.2) | 1 | 797 | 199 | 282 | 81 | `cordis_inspect` | 否 | 插件开发工具；保持可见。 |
| `@deepseek-ai/dsh-tool-skill` (0.3.0-rc.2) | 1 | 600 | 150 | 183 | 52 | `skill` | 否 | 核心工具；保持可见。 |
| `@deepseek-ai/dsh-tool-web` (0.3.0-rc.2) | 2 | 566 | 142 | 175 | 50 | `web_search`、`web_fetch` | 否 | 核心工具；保持可见。 |
| `@sparkelf/dsh-mineru` (0.1.4) | 1 | 404 | 101 | 196 | 56 | `mineru_parse_pdf` | 否 | P1：挂到 `skill:pdf` 后面并在 pdf 技能里提到该工具，或保持可见。 |

前 10 个包占 215,155 字符中的 179,978 字符（83.7%）：cua-driver MCP 一家 59.8%，knowledge-base 7.9%，其余 8 个包 16.0%。剩下的 21 个包占 16.3%。

## 单工具大头

表格按 schema 字符数列出 12 个最大的非 CUA 工具；token 按字符数 / 4 估算。

| 工具 | 包 | Schema 字符 | 描述字符 | Tokens | 说明 |
|---|---|---|---|---|---|
| `memory_context` | `@sparkelf/dsh-knowledge-base` | 3,579 | 1,955 | 895 | 已废弃的 `memory_search` 别名，描述与参数完全相同。 |
| `memory_search` | `@sparkelf/dsh-knowledge-base` | 3,578 | 1,955 | 894 | 与 `memory_context` 成对重复；两者都常驻可见。 |
| `workflow` | `@deepseek-ai/dsh-tool-workflow` | 3,389 | 1,667 | 847 | knowledge-base 之外最长的描述。 |
| `timeline_tasks` | `@deepseek-ai/dsh-timeline` | 2,880 | 535 | 720 | 主要是参数 schema。 |
| `plugin_manager` | `@deepseek-ai/dsh-plugin-manager` | 2,691 | 851 | 673 | 单个工具带很多按 action 区分的参数。 |
| `schedule_create` | `@deepseek-ai/dsh-tool-schedule` | 2,590 | 353 | 648 | 主要是参数 schema。 |
| `session_search` | `@deepseek-ai/dsh-tool-session-query` | 2,288 | 347 | 572 | 主要是参数 schema。 |
| `proactive_ledger` | `@sparkelf/dsh-proactive-agent` | 2,284 | 345 | 571 | P1 门控候选。 |
| `bash` | `@deepseek-ai/dsh-tool-bash` | 2,280 | 795 | 570 | 描述和参数 schema 都较长。 |
| `kb_search` | `@sparkelf/dsh-knowledge-base` | 1,917 | 1,539 | 479 | 描述较长；常驻可见的核心工具。 |
| `api_save_request` | `@sparkelf/dsh-api-client` | 1,893 | 321 | 473 | P1 门控候选。 |
| `subagent` | `@deepseek-ai/dsh-tool-subagent` | 1,859 | 668 | 465 | 核心委派工具。 |

cua-driver MCP 内部的 schema 大得多：`get_window_state` 为 11,302 字符（约 2,826 tokens），描述 4,944 字符；`run_steps` 7,343 字符，`click` 7,261，`set_config` 6,748，`start_recording` 6,350。仅 `get_window_state` 一个工具就比整个 ssh-manager 包（2,605 字符）还大。

## 现有按需披露机制

`ctx.tools.register()` 接受 `group` 和 `disclosure: { default: 'hidden', unlockBy }`。解锁键可以是 `skill:<name>`（技能加载时解锁）或 `ref:<skill>:<refPath>`（通过 skill 工具的 `ref` 参数读到该参考文件时解锁）；技能 frontmatter 的 `sections` 条目把一个工具组绑定到某个参考文件，该组只在读到参考文件时解锁。参见 [tools 包 README](../../packages/core/tools/README.zh.md) 和 [tools 子系统参考](../subsystems/tools.zh.md#session-disclosure)。

目前只有 knowledge-base 声明了工具披露。它在 [toolVisibility.ts](../../downstream/packages/plugins/knowledge-base/src/toolVisibility.ts) 里的 `TOOL_VISIBILITY` 表声明了 41 个工具：常驻可见组 kb-core（3 个）、mem-core（2 个）和 workflow（7 个）；隐藏组 kb-files（7 个）、kb-admin（10 个）、kg（4 个）和 mem-write（8 个）。技能文件 [SKILL.md](../../downstream/packages/plugins/knowledge-base/SKILL.md) 把 kb-files 绑定到 `references/organize.md` 和 `references/summarize.md`，把 kg 绑定到 `references/graph.md`；[memory 技能](../../downstream/packages/plugins/knowledge-base/skills/memory/SKILL.md) 把 mem-write 绑定到 `references/guardian.md` 和 `references/reorg.md`。

如果工具所属的包没有在注册定义里声明 `group` 和 `disclosure`，光写技能 `sections` 无法把它藏起来；披露协调器是从实时注册对象上读取这两个字段的。除 knowledge-base 外，当前所有包注册工具时都没有这两个字段，所以门控这些工具需要先改包（加声明以及技能/参考触发点），再改技能 frontmatter 才生效。

## 建议

### P0：把 cua-driver MCP 服务器改成按需加载

证据：`@deepseek-ai/dsh-mcp-client` 已实现 `toolLoading: 'on-demand'`：该服务器只贡献 1 个加载工具 `mcp__<serverName>__load_tools`，并在系统提示词里放一个目录段，逐行列出原始工具名和描述第一行，长度上限由 `catalogDescriptionMaxLength`（默认 160）控制。行为和限制见 [mcp-client README](../../packages/mcp/mcp-client/README.zh.md#on-demand-tool-loading)。

目前为什么费 token：该 profile 挂载的是 `@deepseek-ai/dsh-experimental-computer-use-cua-driver-mcp`（`/root/.dsh/profiles/plus/cordis.patch.yml`，`computer-use` 和 `computer-use-cua-driver-mcp` 两行）。它的包装层 [src/index.ts](../../packages/experimental/computer-use-cua-driver-mcp/src/index.ts) 的 Config schema 只暴露 `command`、`args`、`toolCallTimeoutMs`、`reconnect` 和 `excludeTools`，转发给 `McpClient.Config` 时没有 `toolLoading`，所以服务器默认 eager 加载，51 个 schema 每次请求都跟着走。

改动路径（推荐）：给包装层 Config 增加可选的 `toolLoading`（默认 `eager`）和 `catalogDescriptionMaxLength`，并转发给 `McpClient.Config`；然后在 profile 的 `computer-use-cua-driver-mcp` 行设置 `toolLoading: on-demand`。保留包装层，这样 `computerUse` 占位机制不受影响。备选方案：不需要该占位时，直接用 `@deepseek-ai/dsh-mcp-client` 挂载，配置 `serverName: cua-driver-mcp` 和 `toolLoading: on-demand`。

预计效果：51 个 CUA 工具现在为 128,695 字符，约 32,174 tokens。按需加载后成本是加载工具定义（约 426 字符，约 107 tokens）加上目录（7,702 字符，约 1,926 tokens），合计约 2,032 tokens，省约 30,142 tokens（整个 53,831-token 工具面的 56.0%）。把 `catalogDescriptionMaxLength` 降到 80 可以把目录行压到约 4,742 字符，再省约 690 tokens；`excludeTools`（包装层已支持，默认 `browser_*`）可以彻底去掉不用的工具。

mcp-client 约定里的注意事项：加载后的工具只加入调用方 agent 的工具列表，subagent、fork 和恢复的会话一开始没有这些工具（它们可以调用加载工具）；加载后的工具位于 agent 自己的 scope，不受 `tools.restrict()` 的允许/拒绝遮罩过滤，所以敏感的可加载工具必须用执行守卫拒绝；目录是系统提示词里的一段，会随服务器工具列表变化而变化。

### P1：给插件工具组绑定技能触发点

每个被门控的工具都需要在定义上加 `group` 和 `disclosure` 声明（仿照 knowledge-base 的 `declareToolVisibility()` 模式），再加一个技能触发点：`skill:<name>` 表示整技能加载即解锁，`sections` 条目表示读到参考文件才解锁。

| 包 | 工具数 | Tokens | 现有技能 | 建议与改动 |
|---|---|---|---|---|
| `@sparkelf/dsh-genui` | 2 | 822 | `genui`（随包发布） | 给 `render_ui` 和 `validate_dsh_ui` 加隐藏组 `genui`，`unlockBy: skill:genui`；验证模型在输出 UI 前会加载 `genui`。 |
| `@sparkelf/dsh-proactive-agent` | 2 | 728 | `proactive-agent`（随包发布） | 给 `proactive_ledger` 和 `proactive_deliver` 加隐藏组，`unlockBy: skill:proactive-agent`；验证心跳和守护流程会先加载技能。 |
| `@sparkelf/dsh-officecli` | 2 | 598 | `word`、`excel`、`pptx`、`data-dashboard`（随包发布）；目录里有 `officecli` | 加隐藏组，`unlockBy` 绑定这些 Office 技能；确认载体技能在 `officecli` 调用前已加载。 |
| `@sparkelf/dsh-mineru` | 1 | 101 | `pdf`（用户技能，位于 `/root/.dsh/skills/pdf`） | 加隐藏组，`unlockBy: skill:pdf`，并在 pdf 技能里提到 `mineru_parse_pdf`，保证加载后可发现。 |
| `@sparkelf/dsh-sql-workbench` | 9 | 1,100 | 无 | 在包内新增 `sql-workbench` 技能；声明隐藏组 `sql`，`unlockBy: skill:sql-workbench`（可选：把查询工具和连接管理工具拆进不同 sections）。 |
| `@sparkelf/dsh-api-client` | 6 | 900 | 无 | 新增 `api-client` 技能；声明隐藏组 `api`，`unlockBy: skill:api-client`。 |
| `@sparkelf/dsh-ssh-manager` | 8 | 651 | 无 | 新增 `ssh-manager` 技能；声明隐藏组 `ssh`，`unlockBy: skill:ssh-manager`。 |
| `@sparkelf/dsh-wechat` | 4 | 411 | 无 | 新增 `wechat` 技能；声明隐藏组 `wechat`，`unlockBy: skill:wechat`；只在启用微信的 profile 保留这些工具。 |

这 8 个包合计 34 个工具、21,246 schema 字符，约 5,311 tokens（工具面的 9.9%）。门控是按需生效的：技能在某个会话里加载后，这些工具会回到该会话的工具列表，并重新付出完整 schema 成本。

### P2：其他可省项与建议保持可见的部分

- knowledge-base 的 workflow plaza 组：7 个工具，5,019 字符，约 1,255 tokens。可见性表让这个组保持可见，是因为定时的 workflow-plaza 会话和广场任务不加载 knowledge-base 技能也会调用这些工具，而且目前没有可靠的解锁触发点；不要把它绑到 knowledge-base 技能的 sections 上。除非增加专用的 workflow-plaza 技能触发点，否则保持可见。
- 废弃的 `memory_context` 别名：3,579 字符，约 895 tokens。源码注明它是 `memory_search` 的废弃别名，为了兼容现有提示词和技能而保留；描述和参数 schema 完全相同。检查引用后可把注册从默认工具面移除，或藏到一个旧版技能触发点后面。
- 常驻可见工具的描述和参数精简：描述 77,750 字符（36.1%），参数 schema 127,344 字符（59.2%）。按 `agent-experience` 技能里的工具设计规则处理：参数规则写在参数上、同一事实只说一次、删掉显然的约束。最大的描述是 `memory_context` 和 `memory_search`（各 1,955 字符）、`workflow`（1,667）、`kb_search`（1,539）、`validate_dsh_ui`（1,155）和 `kb_outline`（1,153）；较大的参数 schema 包括 `timeline_tasks`、`schedule_create`、`session_search`、`proactive_ledger` 和 `bash`。
- 官方核心工具组建议保持可见：timeline（5 个工具，1,426 tokens）、schedule（4 个，1,180）、会话查询（5 个，1,176）、文件工具（5 个，999）、subagent（3 个，964）、tool workflow（1 个，847）、document（3 个，498），以及其余小核心组。它们没有自然的技能触发点，藏起来会增加发现调用或漏调工具的风险。

## 预期收益

| 阶段 | 改动 | 估算 tokens | 节省 |
|---|---|---|---|
| 基线 | 150 个可见工具 | 53,831 | - |
| P0 | cua-driver MCP 按需加载：51 个工具变成一个加载工具加 51 行目录 | 23,689 | -30,142 |
| P0 + P1 | 门控 8 个插件组（34 个工具） | 18,378 | -5,311 |
| 再加 workflow plaza | 门控 7 个 knowledge-base workflow 工具 | 17,123 | -1,255 |
| 再加 `memory_context` | 隐藏或移除 1 个重复别名 | 16,228 | -895 |
| 合计 | 常驻列表移除 92 个完整工具 schema | 16,228 | -37,603（69.8%） |

这些数字只计工具 schema tokens；技能加载后或模型调用 `load_tools` 后，解锁的工具定义会回到该会话的工具列表并重新计费。估算使用 DSH 的 /4 启发式，真实提供方分词结果会不同。

## 第二轮改动（2026-12-17）

第二轮在 `feat/tool-surface-governance` 分支实现了 P0 与 P1 的工具加载改动；相关包尚未发布。

- **cua-driver MCP 按需加载**：`packages/bundle/plus/src/capabilities.ts` 在新建或编辑 profile 时给 `computer-use-cua-driver-mcp` 行写入 `toolLoading: on-demand`，在线 `/root/.dsh/profiles/plus/cordis.patch.yml` 的同一行也已设置（修改前已备份）。该 MCP 服务器只贡献一个加载工具与每个驱动工具一行的目录，不再常驻 51 个 schema；重启 profile 后预期节省约 30,142 tokens。
- **技能门控的插件组**：`@sparkelf/dsh-sql-workbench`（组 `sql`）、`@sparkelf/dsh-api-client`（`api`）、`@sparkelf/dsh-ssh-manager`（`ssh`）、`@sparkelf/dsh-wechat`（`wechat`）、`@sparkelf/dsh-officecli`（`officecli`）、`@sparkelf/dsh-proactive-agent`（`proactive`）、`@sparkelf/dsh-genui`（`genui`）、`@sparkelf/dsh-mineru`（`mineru`）的模型工具，以及 knowledge-base 的 7 个 `workflow_*` 工具（`workflow`）都声明了 `disclosure: { default: 'hidden', unlockBy }`。所属包各自随包发布（或已有）一个技能，其 frontmatter `sections` 把工具组绑定到参考文件（新技能及 Word/Excel/PPTX 载体为 `references/tools.md`，knowledge-base 的 workflow 工具为 `references/workflow-plaza.md`，proactive-agent 与 genui 为 `references/tools.md`）；读取该参考文件后，该工具组在本会话解锁。各技能提供方把解析后的 `metadata.sections` 暴露给技能注册表；`mineru` 在加载现有的外部 `pdf` 技能时解锁。
- **预期减少**：被门控的插件组从常驻工具面移除约 5,311 tokens，knowledge-base 的 workflow 组约 1,255 tokens；加上 MCP 开关，常驻工具面预期减少约 36.7k tokens（从 53.8k 降到约 17.1k）。本轮 `memory_context` 保持可见。加载技能或参考文件后，这些工具 schema 会在该会话重新加入。
- **验证状态**：各包测试覆盖新增的工具声明、技能 sections 元数据解析与默认隐藏行为；重启后的部署测量待包发布与 profile 重启后补做。

## 方法与限制

- 测量：解压 `/root/.dsh/sessions/--root-projects--/session-2d355441-195d-46ca-891d-7ae48a9f6f47/session.v4.jsonl.zstd`，读取最后一个 `request/header` 事件并使用 `header.tools`。数量和字符长度是紧凑 JSON 的精确 UTF-16 长度；token 数使用 `packages/llm/token-meter` 里的 `estimateToolsTokens`（`ceil(JSON.stringify(tools).length / 4) + 4`）。
- 归属：把每个观测到的工具名与 `/root/.dsh/profiles/plus/node_modules` 下已安装包宿主 `lib/index.js` 里的定义匹配；`mcp__cua-driver-mcp__*` 工具属于 cua-driver-mcp 包装层启动的 MCP 服务器。按包汇总的 schema 字符合计 215,155，数组另外有 151 个分隔符和括号字符，总计 215,306。
- 披露检查：读取已安装宿主库里的 `group` 和 `disclosure` 字段、knowledge-base 可见性表，以及安装包和技能根目录下 SKILL.md frontmatter 的 `sections`；核实守护会话的 179 工具列表等于 150 个标准工具加 29 个隐藏的 knowledge-base 工具。
- 限制：这是静态与会话日志审计；没有应用或测试任何运行时或源码改动。token 数是 DSH 启发式，不是提供方分词器计数。门控改动需要发新包和改技能；仅靠 profile 配置能实现的只有 MCP 按需加载开关（需包装层先透传）和 `excludeTools`。
