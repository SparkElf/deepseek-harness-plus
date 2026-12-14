---
description: "可通过npm安装的DeepSeek Harness Plus profile composition及explicit official-source materializer。"
kind: "package-bundle"
---

# @sparkelf/dsh-plus

[English](README.md) | 中文

## 概述

该distribution把official `@deepseek-ai/dsh-base`及`@deepseek-ai/dsh-web-app`与selected Office、MinerU、mobile、market、GenUI及Supervisor packages、四个in-repository Plus capability packages及十二个independent patch packages组合起来。它只持有ordered composition、minimum compatibility metadata、dependency closure、explicit materialization及credential-free deployment lock；capability behavior和patch payloads仍属于各自package。

## 目录

- [使用此软件包](#use-this-package)
- [模型体验](#model-experience)
- [已知限制和延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此软件包

无需Desktop或tray即可安装并materialize Plus：

```bash
dsh plugin --profile plus add @sparkelf/dsh-plus
dsh plugin --profile plus exec dsh-plus apply --dsh-root /path/to/official-dsh
dsh --profile plus
```

rc24 explicit apply步骤固定official revision `dsh-v0.1.5-rc.2`，一次应用全部pending source payloads，配置exact npm patches，删除retired Plus-owned entries，并以`0600` mode写入`.dsh-plus/patchset.lock.json`。profile中的patched official source workspaces始终覆盖clean CLI packages。bundle lock版本取自profile已安装依赖或官方工作区名册；两者都没有的bundle会使apply失败。profile从npm解析SQL Workbench 0.5.0、Workbench Vault 0.1.1、SSH Manager 0.7.0、API Client 0.5.0、Supervisor 0.1.4、GenUI 0.9.9、dshmarket 1.45.1、OfficeCLI 0.1.1、MinerU 0.1.1及Mobile Bridge 0.2.11。version conflict、source mismatch、bundle缺失和runtime closure drift都会阻止promotion。

Official DSH提供Sidebar navigation、file与text preview、Session search、generic file upload、durable attachment cards、model-visible readonly paths、onboarding、Workspace selection、Session export及Turn folding。Plus把official SQLite Session query provider配置为首次搜索时打开，并设置`reconcileBudgetMs: 25000`优雅对账预算，持久派生索引位于`$DSH_HOME/storages/session-query.sqlite`，canonical compressed JSONL仍为history source。Plus增加用于生成原始DOCX/XLSX/PPTX的OfficeCLI工具，以及无需prompt hook、直接消费official uploaded-file path的MinerU PDF工具；同时把简体中文导出界面中混用的英文`Session`替换为中文，在桌面端把会话日志操作放到Trajectory搜索框紧邻左侧，在手机上保留其Header位置，并让composer permission与model popover保持在center column内且水平边缘各留12px间距。`@changfenhuang/dsh-genui@0.9.9`已内含此前patch的streaming EChart behavior。registry-pinned Supervisor以daemon-only进程管理materialized runtime；official `@deepseek-ai/dsh-session-auto-resume` bundle续跑被restart中断的Sessions，`@deepseek-ai/dsh-experimental-liveshare`挂载经Relay的Session分享。每个edition还默认挂载`@deepseek-ai/dsh-experimental-auto-review`（Auto permission preset背后的逐工具LLM审查）与`@deepseek-ai/dsh-client-ui-environment`（New Session执行环境选项）；后者bundle按用户SSH配置的每个具体Host alias注册一个environment，且`allowHostSwitch`保持off。`official-bundles-environment-visible` patch让environment bundle出现在实验插件页，用户可在该页关闭这两项能力。DataOps和MinerU仅在对应endpoint environment variables存在时mount。profile把`web_search`路由到Plus mixed provider `anysearch-deepseek`：AnySearch优先服务，AnySearch未注册、不可用或失败时由official `deepseek-search-api` provider服务；`ANYSEARCH_API_KEY`用于提高AnySearch匿名每日配额。Agent Teams仍被排除，因为official shipped profiles禁用这些private experimental packages。

Official `@deepseek-ai/dsh-web-app` 始终挂载 `@deepseek-ai/dsh-host-authentication-token` 并配合 Connection 的 Host/Origin 信任围栏。所有版本都保留该围栏与 Credentials 文件（`0600`）保护；团队版、内网团队版与公安版沿用官方默认（每次进程启动重新生成临时启动 Token、Cookie 有效期 30 天），而 `personal`（个人版）在未发现用户显式覆盖 `authentication-token` 配置时，会为其 profile layer 写入 `launchTokenMode: 'persistent'` 与 `cookieMaxAgeDays: 36500`，使本机个人实例在重启后保持同一条可书签复用的启动网址。profile 重物化与 start 同样退役私货委派预设：退役前写成的 `cordis.patch.yml` 若仍具名 `delegated-full-access`，该 presets 键连同附着注释被移除，其余运营行逐字保留；mirror 构建在携带 serving layer 之后重跑重物化，使携带副本无法重新进入权限菜单目录。

-----

<a id="model-experience"></a>
## 模型体验

### Profile composition

#### 模型看到什么

没有direct内容。`@sparkelf/dsh-plus`不注册tool、prompt section、model-facing Session event或provider content；每个selected capability持有自己的model-visible behavior。

#### Token 影响

自身为零。Token use只来自profile选择的capability和official packages。

#### KV Cache 影响

自身独立。仅当selected package贡献或移除model-visible content时，该profile才会改变request prefix。

## 已知限制和延期工作

<a id="known-limitations-and-deferred-work"></a>

- **Exact source target**：source payloads只应用于recorded official revision；其他source tree会明确失败，distribution不提供accepted-fork或fuzzy-apply fallback。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文，点击展开</summary>

该开发备注是maintainer working context；shipped behavior、limits及rationale以以上sections、package code及linked Agent Note为准。

- [Distribution Agent Note](../../../.agents/notes/implemented/architecture/2026-08-29-ranged-plus-patchset-distribution.zh.md)持有package forms、inventory、materialization及deletion rules；[bundle-lock roster Agent Note](../../../.agents/notes/implemented/bug-fix/2026-12-07-plus-lock-bundle-workspace-roster.zh.md)持有bundle lock版本解析；[edition bundle alias Agent Note](../../../.agents/notes/implemented/bug-fix/2026-12-07-plus-edition-bundle-alias-spelling.zh.md)持有edition bundle安装键拼写；`src/apply.ts`和`cordis.patch.yml`持有executable profile behavior。
- 该package不发布`./invariant` companion，因为profile与patchset validity会在materialization前检查，且bundle没有independent runtime observation。

</details>
