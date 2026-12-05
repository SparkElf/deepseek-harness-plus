---
description: "Agent (bot) management: durable bot entities, a built-in super assistant, per-bot agent presets, a sidebar Agents page, and the session-row avatar."
kind: "package-reference"
---

# @sparkelf/dsh-bot-agent

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Agent (bot) management for the dsh Web client: a sidebar "Agents" destination with grid cards and a detail form, durable bot entities over `storage-domain`, a built-in super assistant, and one agent preset per bot that binds a session's composition and avatar.

<a id="what-it-does"></a>
## What it does

- **Bot entity**: `{id, name, avatar, preset{identity, duties, workStyle, replyStyle}, retrievalSummary, kbScope, skillPolicy, toolPolicy, createdAt, builtin}` stored in the `agents` domain's `bots` table, validated by a zod schema at the durable boundary.
- **Built-in super assistant**: seeded once, marked `builtin`, configurable but never deletable.
- **Sidebar Agents page**: registered through the official `sidebar.panellist` slot and the keyed `main` page slot. A grid of cards (avatar, name, duty summary) opens a detail form editing name, avatar, the four persona fields, and the retrieval summary.
- **Per-bot preset**: each bot registers an agent preset whose composition is the deployment's base preset with the persona prefix replaced by the bot's prose. A new session binds a bot by running its preset; the durable `agentPreset` header records the bot id, so the binding survives resume without a session-format change.
- **Session-row avatar**: the client registers the `sidebar.session.row.avatar` seat declared by `ui-workspace`. A session whose preset names a bot draws that bot's avatar in the leading cell; live status renders as a bottom-right badge over the avatar rather than replacing it.
- **Subagent catalog avatar**: the same occupant serves the `subagent.catalog.row.avatar` seat declared by `ui-subagent`. A tool-spawned subagent (its catalog entry carries a source tool call) running a bot preset draws that bot's avatar beside its activity badge in the Session panel's subagent list.
- **Task→bot routing**: the host half answers the `subagent/preset-proposal` waterfall that `dsh-tool-subagent` emits for a delegation naming no preset. It matches the task text against each custom bot's `retrievalSummary` (token coverage over ASCII words and CJK bigrams) and proposes the best-covering bot whose preset registered. The built-in is excluded; no match inherits the parent's composition.
- **Policy enforcement**: a bot's `toolPolicy` masks the inherited tool surface on every agent that runs its preset (`tools.restrict`), so a denied tool is neither visible nor callable and an allow-list keeps only its named tools. Its `kbScope` guards the knowledge-base file tools' paths at execution (`tools.guard`). Its `skillPolicy` rides the composition's `tool-skill` row (`excludedSkills` for deny, `includedSkills` for allow). Enforcement applies at agent creation, so a live session keeps the policy it composed from.
- **Scope editor**: the detail's scope card edits the three policies. Tools and skills offer the shared `CatalogPicker` primitive over the deployment universes (the composition route's empty read, carrying each name's routing description): a search field, semantic-icon + name + description + checkbox rows, selected chips, and clear; a failed universe read offers a retry. The knowledge scope offers a checkable file tree read from the knowledge-base plugin's own list API in the knowledge tree's display caliber: the personal edition shows the owner's children flush at the top, the team edition keeps the audience buckets. Checking a folder selects its prefix; a row covered by a selected ancestor reads checked and refuses edits; chips remove one selection or clear all.
- **`@bot` dispatch**: the client registers an `@` trigger source over the shared bot list. Picking a bot — or typing `@name` and submitting — claims the token and routes the message to a session running that bot's preset (the workspace's reusable blank under the preset, or a new one), then opens it. The built-in super assistant is offered like any other bot.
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

The client half shares one bot store between the management page and every avatar row, so a created or edited bot reaches the session list without a second fetch. New sessions reuse the existing preset navigation (`uiWorkspace.startSession` with `agentPreset`), and bot presets also appear in the official new-session preset chip.

The scope selector reads the knowledge tree through the knowledge-base plugin's same-origin API (`config`, `status`, `list`) rather than a second file API: `client/kbTree.ts` loads the whole visible tree once so search covers every level, skips the internal names the knowledge tree hides, and keeps paths view-relative — the same spelling `policy.ts` guards. Selection semantics live in `paths.ts`, shared by the host guard and the browser tree: a selected prefix covers its descendants, and checking a folder drops the selections it makes redundant.

Routing lives in `routing.ts`: `matchBotPreset` scores each candidate bot by the fraction of its `retrievalSummary` tokens present in the task, and the host listener offers only non-built-in bots whose preset registration succeeded, so a proposal always names a mountable preset. The minimum coverage is the `routingMinCoverage` config field (default `0.3`).

Policy enforcement lives in `policy.ts` and reuses the harness's scoped tool seams rather than a new mechanism. On `agent/created`, the host half reads the agent's composed preset, looks up that bot, and applies `tools.restrict` (the `toolPolicy` mask) and `tools.guard` (the `kbScope` path check) on the agent's own scope; both lift when the agent disposes. `skillPolicy` is composed into the `tool-skill` row by `buildBotPreset`. The `@bot` source (`client/mention.ts`) claims the picked bot's token and dispatches through `uiWorkspace.connectWorkspace` under the bot's preset, then `session.prompt` and `openSession`.

Every colour, border, and label weight comes from the shared alias tokens (`--dsw-alias-*`). The avatar tile follows the market reference: dark fill, hairline, and quarter radius. The page container adopts the official Plugins page's geometry: responsive inline insets `clamp(24px, 4vw, 48px)` (20px at ≤767px), a centered 960px column with a 28px top inset, a 32px block gap, and a 48px bottom inset. The marketplace keeps flat 8px-padded rows, a 16px column gap, and hairline-separated category groups.

<a id="install"></a>
## Install

The host half mounts through the Plus bundle's `plus-bot-agent` row; the client half is declared by `dsh.client` and loaded by the Web shell. The session-row avatar seat is declared by `ui-workspace`, so shipping the avatar to a release built from published base artifacts requires the corresponding base-client patch.

<a id="model-experience"></a>
## Model Experience

A bot's preset contributes the `deployment:persona-prefix` system section: the bot's identity, then labelled `Duties`, `Work style`, and `Reply style` sections for the non-empty fields. An empty identity keeps the base composition's own prefix. The preset carries the base composition's prompt sections unchanged; a narrowing `toolPolicy` or `skillPolicy` removes the masked tools or skills from the model's surface, and `kbScope` denies out-of-scope knowledge file calls at execution.

<a id="model-experience/kv-cache-effect"></a>
#### KV Cache effect

The persona prefix is part of the system prompt's cacheable prefix. Editing a bot re-registers its preset; a live session keeps the revision it composed from, and only sessions created after the edit see the new prefix, so an edit never invalidates a running session's cache.

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

No runtime invariant companion is published: the package's durable state is the `agents` domain, and the storage, route, and real-composition tests observe every read and write directly.

- **Knowledge scope guards explicit paths only**: `kbScope` denies the knowledge-base file tools (`kb_file_write`/`move`/`delete`/`mkdir`/`extract`) whose path falls outside the scope, and refuses a whole-tree extract under a narrowed scope. Query-based reads (`kb_search`, `kb_chunk_get`, `kb_outline`) carry no path to scope here, and scope-alias normalization stays with the knowledge-base plugin; hit-level filtering needs a per-agent scope seam in that plugin.
- **The built-in is excluded from routing**: retrieval-summary routing never proposes the super assistant; explicit `@bot` dispatch offers it like any other bot.
- **The binding rides `agentPreset`**: there is no separate `agentId` header field; the bot id is the preset id, and the avatar derives from it.
- **Avatars are catalog keys**: custom image upload is not yet offered.
- **The avatar seats need the base client change**: `ui-workspace` declares `sidebar.session.row.avatar` and `ui-subagent` declares `subagent.catalog.row.avatar`, each with its badge layout; a release consuming published base artifacts needs those patches to render the avatars.
