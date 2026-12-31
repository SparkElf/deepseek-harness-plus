---
description: "Agent (bot) management: durable bot entities, a built-in super assistant, per-bot agent presets, a sidebar Agents page, and the session-row avatar."
kind: "package-reference"
---

# @sparkelf/dsh-bot-agent

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Agent (bot) management for the dsh Web client: a sidebar "Agents" destination with grid cards and a detail form, durable bot entities over `storage-domain`, a built-in super assistant, one agent preset per bot for its composition, and a direct `agentId` session binding for its bot identity and avatar.

<a id="what-it-does"></a>
## What it does

- **Bot entity**: `{id, name, avatar, preset{identity, duties, workStyle, replyStyle}, selfProfile{address, replyStyle, verbosity, taboos, habits, notes}, retrievalSummary, summary, kbScope, skillPolicy, toolPolicy, memoryPolicy{proactive, taskIds}, createdAt, builtin}` stored in the `agents` domain's `bots` table, validated by a zod schema at the durable boundary; new fields default so older rows stay readable.
- **Built-in super assistant**: seeded once, marked `builtin`, configurable but never deletable. Its persona is the memory-first personal assistant: recall the user's preferences through `memory_search` before answering, adapt address, style, and detail to memory and its self-profile, and persist newly learned preferences through `memory_record` and `bot_self_profile_update`. A stored record still carrying the untouched original seed persona upgrades to this persona on boot; a configured record is never overwritten. An empty summary or one still reading as a retired seed value (`通用主助手`, `最懂用户的私人助理`) is unset rather than a user choice and reseeds to the current blurb, so a deployment that skipped the intermediate releases does not keep the oldest blurb forever.
- **Built-in proactive resident bot**: a second `builtin` record (`bot-proactive-resident`, avatar `super`) seeded once and marked `hidden`. It exists so the proactive-agent resident session can bind that agent directly (its `agentId` and preset are both `bot-proactive-resident`) and wear the super assistant's avatar; its persona is a background executor that reinforces the no-memory-write rule (it dispatches memory work to the guardian), never the super assistant's learning duties. Hidden bots stay out of the management list but remain in the shared bot store so the session-row avatar seat resolves them; their presets carry `availability: 'hidden'` so the new-session preset menu omits them while the registry still mounts and selects them by id. Like the super assistant it is never deletable and is excluded from task→bot routing.
- **Dedicated pinned session**: on boot the built-in assistant owns one pinned session, created through a schedule `new_once` task carrying its `agentId` and preset (`bot-super`) and a stable deployment workspace cwd — the durable default workspace, else the workspace registered at the launch directory, else the first non-room workspace in registry order — greeted exactly once by a memory-first prompt, and marked in the `agents` domain's global slot; restarts only upkeep the pin. A marker session registered under a group-chat room workspace is migrated on setup: archived with its content preserved and rebuilt at the stable cwd, because membership follows the immutable creation cwd. The session is archive-protected: a direct archive is refused with a dialog offering reinitialization (archive it and create a fresh greeted one), and an archived or deleted marker self-heals on boot. Custom bots never create sessions.
- **Self-profile tools**: `bot_self_profile_get` reads and `bot_self_profile_update` writes the calling bot's accumulated serving settings (address, reply style, verbosity, taboos, habits, notes). An update submits at least one structured field plus a required reason, persists on the bot entity, and refreshes the preset so new sessions compose the new profile. Both tools resolve the calling Session header's direct `agentId` (falling back to the composed preset for older Sessions), answer only inside a bot session, and are masked by the bot's `toolPolicy` like any inherited tool. The detail form shows the profile as a read-only card with an edit toggle riding the same save draft.
- **Bot-admin model tools**: four tools manage bots through the same operations as the HTTP routes: `bot_list` returns every bot's full record, `bot_create` validates a draft (name required, avatar defaults to `super`) and registers its preset, `bot_update` applies the HTTP full-update semantics (name and avatar required; omitted `preset`, `kbScope`, `skillPolicy`, or `toolPolicy` fall back to defaults; omitted `summary`, `selfProfile`, or `memoryPolicy` keep stored values), and `bot_delete` removes a custom bot while refusing built-ins. They are registered with `group: 'bot-admin'` and `disclosure: { default: 'hidden', unlockBy: ['skill:agent-authoring'] }`; the agent-authoring skill's frontmatter `sections` binds that group to `references/tools.md`, so their schemas appear only after that reference is read.
- **Sidebar Agents page**: registered through the official `sidebar.panellist` slot and the keyed `main` page slot. A grid of cards (avatar, name, duty summary) opens a detail form editing name, avatar, the four persona fields, and the retrieval summary.
- **Per-bot preset**: each bot registers an agent preset whose composition is the deployment's base preset with the persona prefix replaced by the bot's prose. A new session binds a bot by passing both its direct `agentId` and its preset id (equal to the bot id); the durable `agentId` header records the binding so it survives resume, while the preset supplies the composition.
- **Memory tasks and policy**: memory tasks live in the `memory_tasks` domain (`id`, `name`, `description` one-line card introduction capped at 200 characters, `kind` perception/extract/organize, `dims` 1–9 or five memory `types`, `prompt`, `enabled`, `builtin`, optional `installedFrom`, timestamps); older rows without `description` read it as empty; they are skill-like instruction sets with no trigger or schedule of their own, and a retired `trigger` field on stored rows or mirror files is stripped on read. The package catalog holds 28 read-only built-in tasks (the 25 proactive-agent tasks, the heartbeat, extraction, and the guardian); installing one built-in task creates a local editable copy (`memory-task-install`, idempotent per source id, carrying `installedFrom` and copying `description`) while `memory-task-copy` makes an independent copy without the install source (also copying `description`); every built-in task carries a one-line `description` (the 25 proactive tasks take theirs from the proactive-agent task references). Only local tasks (`builtin: false`) are bindable by an agent. A bot's `memoryPolicy` carries the per-agent proactive switch (`proactive`) and the bound task list (`taskIds`); its default is `proactive: true` with `[memory-guardian, proactive-heartbeat, proactive-14, proactive-a1, proactive-a2, proactive-b1]`, which also applies to legacy rows without a stored policy. With proactive-agent mounted, each visible agent has one consolidated active schedule (`proactive:agent:<agentId>`) whose prompt folds in all enabled proactive/perception tasks bound to that agent; binding tasks does not create per-task automations, and boot/policy reconciliation pauses legacy `记忆任务:<taskId> · <agent name>` automations while the guardian dream task stays separate. Editing a user memory task updates only the task record; unbinding removes the reference; deleting a task unbinds it from every bot and removes its legacy per-task automations. Hidden bots are skipped and a missing schedule service leaves bot CRUD working. Knowledge-base resolves per-agent guardian sessions from the guardian automation tasks and migrates the legacy user memory tree into the built-in super assistant (`bot-super`) on personal boot.
- **Durable local install target**: the optional plugin config `memoryTasksDir` makes `memory-task-service` mirror every local task as `<taskId>.json` in that directory and hydrate missing local tasks at boot (the domain stays authoritative, invalid files warn and skip). The team profile sets `plus-bot-agent.config.memoryTasksDir` to `dshHomePath('memory-tasks')`, i.e. `$DSH_HOME/memory-tasks` inside the persistent workspace volume, so local installs survive container rebuilds and profile template swaps; personal deployments may leave it unset and rely on the storage domain.
- **Memory task library and policy UI**: the management page adds a third「记忆任务」tab styled like the skill center with two tabs (内置 / 个人), a search box, kind filter pills, skill-center-style rows (robot icon, title with badges, one-line introduction from `description` with a first-prompt-sentence fallback, enable switch, and overflow menu; kind/dims/types stay in the card tooltip and editor), plus a 新建记忆任务 dialog with an optional 一句话介绍 field. The built-in tab lists the built-in recommendations and its overflow menu installs or copies one locally as a personal copy; the personal tab edits, toggles, copies, and deletes local tasks; built-in tasks stay read-only. The agent detail page adds the proactive capability switch and a searchable multi-select tag picker for 「记忆策略」 that lists only local/installed tasks as candidates, shows selected chips with remove buttons and a selected count, and submits `memoryPolicy` with the save draft.
- **Bundled skills and hidden tool groups**: the package registers two bundled skills through `ctx.skills.registerProvider`: `agent-authoring` (four references) and `memory-task` (three references), each with its icon and zh translation. The agent-authoring skill's frontmatter `sections` binds tool group `bot-admin` to `references/tools.md`; the memory-task skill's binds `memory-task` to its references (`tasks.md`, `install.md`, `binding.md`). `src/skills.ts` parses those declarations into `metadata.sections` on both catalog candidates and loaded definitions, matching the filesystem provider shape the disclosure coordinator reads. Seven model tools (`memory_task_list/create/update/delete/copy/install/bind`) call the same memory task service as the HTTP routes and are registered with `group: 'memory-task'` and `disclosure: { default: 'hidden', unlockBy: ['skill:memory-task'] }`; the four bot-admin tools registered the same way unlock only after the session reads a bound reference.
- **Session-row avatar**: the client registers the `sidebar.session.row.avatar` seat declared by `ui-workspace`. A session whose direct `agentId` names a bot (falling back to its recorded preset for older sessions) draws that bot's avatar in the leading cell; every live state renders as a bottom-right badge over the avatar, ongoing activity spinning a small ring inside that badge, neither replacing the avatar.
- **Subagent catalog avatar**: the same occupant serves the `subagent.catalog.row.avatar` seat declared by `ui-subagent`. A tool-spawned subagent (its catalog entry carries a source tool call) bound to a bot (direct `agentId`, or its preset for older sessions) draws that bot's avatar beside its activity badge in the Session panel's subagent list.
- **Preset-menu avatar**: `PresetSeatAvatar` occupies the `agentPreset.seat.item.avatar` child slot declared by `ui-agent-preset`, drawing the bot avatar left of a hero-menu entry's name, aligned with the name's 20px line, when the entry's preset id names a bot this plugin owns; ordinary presets render no mark.
- **Task→bot routing**: the host half answers the `subagent/preset-proposal` waterfall that `dsh-tool-subagent` emits for a delegation naming no preset. It matches the task text against each custom bot's `summary || retrievalSummary` (token coverage over ASCII words and CJK bigrams) and proposes the best-covering bot whose preset registered. The built-in is excluded; no match inherits the parent's composition.
- **Policy enforcement**: a bot's `toolPolicy` masks the inherited tool surface on every agent bound to that bot (direct `agentId`, falling back to its composed preset for older sessions) (`tools.restrict`), so a denied tool is neither visible nor callable and an allow-list keeps only its named tools. Its `kbScope` guards the knowledge-base file tools' paths at execution (`tools.guard`). Its `skillPolicy` rides the composition's `tool-skill` row (`excludedSkills` for deny, `includedSkills` for allow). Enforcement applies at agent creation, so a live session keeps the policy it composed from.
- **Scope editor**: the detail's scope card edits the three policies. Tools and skills offer the shared `CatalogPicker` primitive over the deployment universes (the composition route's empty read, carrying each name's routing description): a search field, semantic-icon + name + description + checkbox rows, selected chips, and clear; a failed universe read offers a retry. The knowledge scope offers a checkable file tree read from the knowledge-base plugin's own list API in the knowledge tree's display caliber: the personal edition shows the owner's children flush at the top, the team edition keeps the audience buckets. Checking a folder selects its prefix; a row covered by a selected ancestor reads checked and refuses edits; chips remove one selection or clear all.
- **`@bot` dispatch**: the client registers an `@` trigger source over the shared bot list. Picking a bot — or typing `@name` and submitting — claims the token and spawns a subagent bound to that bot (its preset and direct `agentId`) inside the current session through the host `dispatch` route; the child enters the session's subagent catalog and its result reports back to the session, which stays open. The built-in super assistant is offered like any other bot.
- **Avatars**: a self-written SVG catalog (shape + palette color per key) drawn as a colored mark with two eyes on a dark tile, offline-safe with no external image dependency; unknown keys seed a stable shape and color.

<a id="table-of-contents"></a>
## Table of Contents

- [What it does](#what-it-does)
- [Design](#design)
- [Install](#install)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="design"></a>
## Design

The host half opens the `agents` domain through `ctx.storageDomain`, seeds the built-in, registers one preset per bot through `ctx.agentPresets.register`, and serves the `/bot-agent/api` CRUD family through `ctx.webServer`. The preset composition is read from the base preset's document (`readDocument`) and parsed in the Loader's own YAML dialect (`parseEntryYaml`), so `!!js` rows and groups round-trip losslessly; only the persona row's prefix is replaced. This is the registry's "duplicate, then edit" authoring path. Preset registration polls for the base declaration rather than awaiting the Loader, so it never deadlocks this plugin's activation.

The client half shares one bot store between the management page and every avatar row, so a created or edited bot reaches the session list without a second fetch. New sessions reuse the existing session navigation (`uiWorkspace.startSession` with `agentPreset` and `agentId`), and bot presets also appear in the official new-session preset chip.

The scope selector reads the knowledge tree through the knowledge-base plugin's same-origin API (`config`, `status`, `list`) rather than a second file API: `client/kbTree.ts` loads the whole visible tree once so search covers every level, skips the internal names the knowledge tree hides, and keeps paths view-relative — the same spelling `policy.ts` guards. Selection semantics live in `paths.ts`, shared by the host guard and the browser tree: a selected prefix covers its descendants, and checking a folder drops the selections it makes redundant.

Routing lives in `routing.ts`: `matchBotPreset` scores each candidate bot by the fraction of its `retrievalSummary` tokens present in the task, and the host listener offers only non-built-in bots whose preset registration succeeded, so a proposal always names a mountable preset. The minimum coverage is the `routingMinCoverage` config field (default `0.3`).

Policy enforcement lives in `policy.ts` and reuses the harness's scoped tool seams rather than a new mechanism. On `agent/created`, the host half reads the Session header's direct `agentId` (falling back to the composed preset for older Sessions), looks up that bot, and applies `tools.restrict` (the `toolPolicy` mask) and `tools.guard` (the `kbScope` path check) on the agent's own scope; both lift when the agent disposes. `skillPolicy` is composed into the `tool-skill` row by `buildBotPreset`. The `@bot` source (`client/mention.ts`) claims the picked bot's token and calls the host `dispatch` route, which reads the exact live parent agent and calls `ctx.subagents.startActivation` with the bot's preset, its direct `agentId`, and parent delivery — the same delegation the subagent tool performs, on the `dispatchProvider` backend (default `spawn`). The subagent service is read optionally (`ctx.get`), so CRUD works without it; dispatch answers 503 when it is absent, 409 for a session with no live agent, and 404 for an unknown bot. See the [in-session dispatch Agent Note](../../../.agents/notes/implemented/architecture/2026-12-05-bot-mention-in-session-dispatch.md).

Self-profile tools live in `self-profile.ts`: registered on the plugin scope so a bot's `toolPolicy` mask applies, they resolve the calling Session header's direct `agentId` (falling back to the composed preset for older Sessions) to its bot and refuse callers outside a bot session. A write persists through the `bots` table and re-runs `syncPreset`, the same refresh path CRUD edits use; the persona prefix gains the profile section through `selfProfileSection` in `presets.ts`.

Bot management operations live in `bot-crud.ts` and are shared by the `/bot-agent/api` CRUD routes and `bot-admin-tools.ts`. Each operation validates through `botSchema`, persists through the `bots` table, and runs the same `syncPreset`, `reconcileBot`, `disposePreset`, and `pauseBotAutomations` hooks; `BotAdminError` carries the HTTP status the route answers (400 validation or missing fields, 403 built-in delete, 404 unknown bot). The four model tools are declared with the `bot-admin` group and hidden disclosure and registered on the plugin scope, so a bot's `toolPolicy` masks them like any inherited tool.

The dedicated session lives in `super-session.ts`: a deferred, bounded-retry setup after preset registration creates a schedule `new_once` task (`agentPreset: bot-super`, `agentId: bot-super`, cwd resolved by `selectSessionCreationCwd`: the registry's durable `defaultWorkspace`, else the workspace registered at `process.cwd()` — the same anchor a workspace-less new session uses — else the first non-room workspace in registry order, else `process.cwd()`), runs it once to create and greet the session, writes the `{sessionId, greetedAt}` marker into the `agents` domain's global slot, deletes the task, and pins the session through `workspaceRegistry.pinSession` with bounded retry. Group-chat room workspaces (path under `group-chat/rooms/` or title prefixed `群聊·`, the same recognition the ui-workspace browser applies) are never the creation cwd: the browser hides those groups, so a session registered there has no top-level sidebar row. A live unarchived marker only upkeeps the pin, unless a room workspace owns it: setup then archives it with `stopActivity` (content preserved in the archive) and rebuilds it at the stable cwd, since workspace membership validates against the immutable creation cwd and cannot be re-homed in place. A lost marker adopts a leftover task bound to the bot (creation spec `agentId` before delivery, Session header `agentId` after); a deleted or archived session is recreated. A `workspace/session-archive-admission` guard refuses every direct archive of the marker with the `super-session/archive-protected` Remote code; the sequential writer admits the super session's own sanctioned archives (reinitialization and the room-workspace migration), the `super-reinit` route is the sanctioned replacement (forced archive of the old session, then the ordinary create/greet/pin/marker setup on the same sequential writer), and the browser half turns the refusal into a Reinitialize / Cancel dialog. See the [pinned-session Agent Note](../../../.agents/notes/implemented/feature/2026-12-06-bot-super-pinned-session.md) and the [archive-guard Agent Note](../../../.agents/notes/implemented/feature/2026-12-06-bot-super-archive-guard.md).

Memory tasks live in `memory-tasks.ts` (model, validation, built-in catalog) and `memory-task-schedule.ts` (legacy `记忆任务:` automation cleanup: reconciling pauses old per-task automations, deletion removes them; guardian and `proactive:` schedules are left untouched). `memory-guardian.ts` keeps `ensureMemoryGuardianTask` and the guardian title constants for the legacy `记忆守护会话` adoption path. All memory-task mutations and boot reconciliation run through one serialized tail; failures log warnings without blocking bot CRUD. The host provides `botAgent.memoryPolicyFor(agentId)` for other plugins to read the per-agent proactive switch.

Memory task operations live in `memory-task-service.ts` and are shared by the `/bot-agent/api` routes and `memory-task-tools.ts`. When `config.memoryTasksDir` is set, the service writes every local task as `<taskId>.json` (staged write then rename, mode 0600) and hydrates files missing from the domain on boot; removing a task removes its file. The model tools are declared with the `memory-task` group and hidden disclosure and registered on the plugin scope, so a bot's `toolPolicy` masks them like any inherited tool. `skills.ts` reads each bundled skill's `description`, `summary`, and top-level `sections` from frontmatter and exposes `metadata.sections` on both `list()` candidates and `get()` definitions.

Every colour, border, and label weight comes from the shared alias tokens (`--dsw-alias-*`). The avatar tile follows the market reference: dark fill, hairline, and quarter radius. The page container adopts the official Plugins page's geometry: responsive inline insets `clamp(24px, 4vw, 48px)` (20px at ≤767px), a centered 960px column with a 28px top inset, a 32px block gap, and a 48px bottom inset. The marketplace keeps flat 8px-padded rows, a 16px column gap, and hairline-separated category groups.

<a id="install"></a>
## Install

The host half mounts through the Plus bundle's `plus-bot-agent` row; the client half is declared by `dsh.client` and loaded by the Web shell. The session-row avatar seat is declared by `ui-workspace`, so shipping the avatar to a release built from published base artifacts requires the corresponding base-client patch.

<a id="model-experience"></a>
## Model Experience

### Persona prefix and self-profile injection

#### What the model sees

The bot's preset contributes the `deployment:persona-prefix` system section: the bot's identity (the base composition's own prefix while identity is empty), then labelled `Duties`, `Work style`, and `Reply style` sections for the non-empty prose fields, then a self-profile section listing only the set fields, for example:

##### Self-profile section

```markdown
自身画像（selfProfile）：
- 称呼用户：老板
- 详略：结论先行，默认三句以内
```

#### Token effect

One prefix cost per request: the bot's prose plus the set profile fields; empty fields and an unset profile add nothing. The preset carries the base composition's prompt sections unchanged.

#### KV Cache effect

The persona prefix is part of the system prompt's cacheable prefix. Editing a bot or writing its self-profile re-registers the preset; a live session keeps the revision it composed from, and only sessions created afterwards see the new prefix, so an edit never invalidates a running session's cache.

### Self-profile tools

#### What the model sees

`bot_self_profile_get` takes no arguments and returns the calling bot's profile; `bot_self_profile_update` accepts the six optional profile fields plus a required `reason`, and its description states the merge, clear, and precedence rules. Both join the tool surface under the bot's policy mask: a narrowing `toolPolicy` or `skillPolicy` removes the masked tools or skills, `kbScope` denies out-of-scope knowledge file calls at execution, and a self-profile call outside a bot session fails with a context-unavailable error.

#### Token effect

Two fixed tool schemas while visible; a mask that hides them removes their entire schema cost for that agent. Call results are data-dependent and resend until compaction.

#### KV Cache effect

Prefix-stable while the visible definitions and their order are unchanged; call results append after the reusable request prefix.

### Greeting prompt

#### What the model sees

The dedicated session's first message is the schedule-delivered greeting instruction: recall the user's address and preferences through `memory_search` (a set self-profile address wins), greet once including the address or with a default friendly greeting, and never repeat the greeting.

#### Token effect

One instruction message plus the agent's one greeting reply, delivered only when the session is created; restarts add nothing.

#### KV Cache effect

The instruction and reply append once after the reusable request prefix; later turns reuse them as ordinary history.

### Bot-admin tools

#### What the model sees

Four tools are registered with `disclosure: { default: 'hidden', unlockBy: ['skill:agent-authoring'] }` and `group: 'bot-admin'`: `bot_list` returns every bot's full record (`id`, name, avatar, persona, self-profile, summary, knowledge/tool/skill scopes, memory policy, builtin/hidden flags), `bot_create` takes the create draft (name required; avatar defaults to `super`), `bot_update` takes `id`, name, avatar, and the editable draft fields with the HTTP full-update rules, and `bot_delete` takes `id` and refuses built-in records. Until the session reads `references/tools.md` bound in the agent-authoring skill's `sections`, the coordinator masks every one of them; reading that reference unlocks the group for that session.

#### Token effect

Zero schema tokens until the agent-authoring tools reference read unlocks the group; after unlock, four concise JSON schemas appear and stay visible for the session. Tool results are JSON payloads carrying the full bot record or the deleted id.

#### KV Cache effect

The mask is applied at agent creation and updated only when a durable skill reference-read fact appends, so the visible tool list stays stable within each unlocked state.

### Memory-task tools

#### What the model sees

Seven `memory_task_*` tools are registered with `disclosure: { default: 'hidden', unlockBy: ['skill:memory-task'] }` and `group: 'memory-task'`. Until the session reads one of the references bound in the memory-task skill's `sections` (`references/tasks.md`, `references/install.md`, `references/binding.md`), the coordinator masks every one of them; reading a bound reference unlocks the group for that session. `memory_task_install` refuses non-built-in ids, and `memory_task_bind` rejects built-in ids until they have been installed locally.

#### Token effect

Zero schema tokens until the memory-task skill reference read unlocks the group; after unlock, seven concise JSON schemas appear and stay visible for the session. Tool results are JSON payloads whose rendered text summarizes the task or binding change.

#### KV Cache effect

The mask is applied at agent creation and updated only when a durable skill reference-read fact appends, so the visible tool list stays stable within each unlocked state.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

No runtime invariant companion is published: the package's durable state is the `agents` domain, and the storage, route, and real-composition tests observe every read and write directly.

- **Knowledge scope guards explicit paths only**: `kbScope` denies the knowledge-base file tools (`kb_file_write`/`move`/`delete`/`mkdir`/`extract`) whose path falls outside the scope, and refuses a whole-tree extract under a narrowed scope. Query-based reads (`kb_search`, `kb_chunk_get`, `kb_outline`) carry no path to scope here, and scope-alias normalization stays with the knowledge-base plugin; hit-level filtering needs a per-agent scope seam in that plugin.
- **The built-in is excluded from routing**: retrieval-summary routing never proposes the super assistant; explicit `@bot` dispatch offers it like any other bot.
- **The self-profile is bot-global**: it lives on the bot entity, so every session running that bot shares one profile; per-user profiles would need a user-scoped store.
- **The dedicated session is deployment-global**: one pinned session per deployment, not per user; a multi-user deployment would need a user-scoped marker and session.
- **Legacy sessions resolve by preset**: Sessions created before the direct `agentId` binding existed carry no `agentId` header; bot-agent falls back to the composed preset id to keep their avatar, policy, and self-profile resolution working. New sessions pass `agentId` directly.
- **Avatars are catalog keys**: custom image upload is not yet offered.
- **The avatar seats need the base client change**: `ui-workspace` declares `sidebar.session.row.avatar` and `ui-subagent` declares `subagent.catalog.row.avatar`, each with its badge layout; a release consuming published base artifacts needs those patches to render the avatars.
