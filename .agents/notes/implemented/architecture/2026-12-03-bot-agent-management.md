# Agent Note: Bot agents are storage-domain entities composed through per-bot presets

Status: implemented

English | [中文](2026-12-03-bot-agent-management.zh.md)

## Problem

The Plus product wants user-configurable agents ("bots"): a sidebar destination with grid cards and a detail form, a built-in super assistant, and a session that runs a chosen bot's persona and shows its avatar in the session list. The harness already composes a session's agent from a preset and records the preset id in the durable session header, but it has no bot entity, no bot management surface, and no per-row agent avatar.

## Decision

A **bot** is a persistent configuration entity in the `storage-domain` `agents` domain (`bots` table, zod-validated), owned by `@sparkelf/dsh-bot-agent` in `packages/plus/bot-agent`. The package lives in the base fork rather than `dsh-plugins-plus` because its host dependencies (`dsh-storage-domain`, `dsh-agent-preset-registry`) are workspace packages whose published npm versions lag the fork, and because it changes in lockstep with the `ui-workspace` avatar seat.

Each bot registers **one agent preset** through `ctx.agentPresets.register`. The composition is the deployment's base preset read via `readDocument` and parsed with `parseEntryYaml` — the Loader's own dialect, so `!!js` rows and groups round-trip losslessly — with only the persona row's prefix replaced by the bot's identity/duties/workStyle/replyStyle. This is the registry's "duplicate, then edit" authoring path, not a new composition mechanism. Preset registration polls for the base declaration instead of awaiting the Loader, so it cannot deadlock the plugin's own activation.

A session **binds a bot by running its preset**: the bot id is the preset id, and the existing durable `agentPreset` header records it. No session-format field is added; the avatar derives from the header's preset id, which the session list already carries as a summary projection. Reusing the header keeps resume correctness, the released-format migration chain, and the SDK expected outputs untouched.

The session-row avatar is a new `ui-workspace` seat, `sidebar.session.row.avatar` (list, root, inline), rendered in the leading cell. While the seat renders content, the row's live status becomes a bottom-right badge over the avatar instead of replacing the cell; the CSS selects the populated seat through the renderer's stable `data-slot`/`data-slot-item` seam with `:has(... :not(:empty))`, so it never depends on an occupant's class names. A non-bot row keeps the legacy centered dot. The bot client registers the occupant and shares one bot store between the management page and every row.

Avatars are a **self-written SVG catalog** (hue + glyph per key), not CDN images: the deployment environment has no reliable external network, and an offline-safe tile satisfies the design reference (radius, hairline, top highlight) without a runtime image dependency. The client bundle externalizes React and uses only React 18-compatible APIs, so it runs against the React 18 module table of the published-base release even though the fork source compiles under React 19 types.

## Consequences

**The binding is the preset, so a live session keeps its revision.** Editing a bot re-registers its preset; the registry retains the old generation until live sessions release it, and only sessions created after the edit compose the new persona. An edit never invalidates a running session's KV cache, and the avatar updates because the bot id is unchanged.

**The built-in is data, not a special case in the composition plane.** The super assistant is an ordinary `builtin: true` record whose persona is the memory-first personal assistant with a durable self-profile ([bot self-profile](../feature/2026-12-05-bot-self-profile.md)); deletion is refused at the route, and configuration goes through the same update path. Excluding it from subagent routing is deferred, so P0 only marks it.

**The avatar seat is a base-client change.** `ui-workspace` declares the seat and the badge layout. A release built from published base artifacts needs the corresponding base-client patch to render the avatar; the fork source change alone does not reach a React 18 release.

**Policy fields persist, and enforcement shipped in P1c.** `kbScope`, `skillPolicy`, and `toolPolicy` round-trip through the schema and routes; [P1c](2026-12-04-bot-agent-p1c-policy-mention.md) applies them at agent creation through the harness's scoped tool seams and the `tool-skill` catalog filter, with knowledge scope guarding explicit file paths only.

## Alternatives considered

**Add an `agentId` field to the session header.** Rejected for P0: a new durable header field touches the released-format codec, the persistence providers, the query index, and the SDK expected outputs, and the existing `agentPreset` header already records the composition identity durably. The bot id as preset id gives the same binding without a format change.

**Inject the persona from a host-plane prompt section per session.** Rejected: the preset is the official per-session composition seam, and a host-plane section has no per-agent scope without re-implementing what the preset mount already does.

**Copy the base composition from a hand-maintained template.** Rejected: it drifts from the deployment's preset. Reading the live base document keeps the bot composition in sync at each registration.

**CDN avatar images (@lobehub/fluent-emoji).** Rejected here: the environment cannot reach the CDN, so images would fail to load. Self-written SVG is offline-safe and explicitly allowed; the catalog can later gain CDN or upload sources behind the same `avatar` key.