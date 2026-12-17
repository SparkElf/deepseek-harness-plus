# Agent Note: Bot-admin model tools and WeChat group-agent binding

Status: implemented

English | [中文](2026-12-17-bot-admin-wechat-bind-tools.zh.md)

## Problem

The model could read and update a bot's self-profile through `bot_self_profile_get` / `bot_self_profile_update`, but creating, listing, editing, or deleting a bot required the management page or the `/bot-agent/api` HTTP routes. The agent-authoring skill stated that no agent management tools existed. Separately, the WeChat connector's model tools could inspect a whitelist and send messages but could not bind a group to an agent, so a user asking the model to point a group at a bot had to fall back to the connector page or the `/api/wechat/whitelist` route.

## Decision

**Shared bot CRUD operations.** `packages/plus/bot-agent/src/bot-crud.ts` owns `listBots`, `draftToBot`, `newBotId`, and `createBotCrud`: list, create, full-update, and delete over the `agents` domain's `bots` table. The `/bot-agent/api` routes and the new model tools both call this object, so validation (`botSchema.parse`), defaults, preset refresh (`syncPreset`), memory-task reconciliation, preset disposal, and the built-in delete guard stay identical. `BotAdminError` carries the 400/403/404 status the route answers.

**Disclosed bot-admin tools.** `src/bot-admin-tools.ts` registers `bot_list`, `bot_create`, `bot_update`, and `bot_delete` with `group: 'bot-admin'` and `disclosure: { default: 'hidden', unlockBy: ['skill:agent-authoring'] }`. `bot_create` requires `name` with `avatar` defaulting to `super`; `bot_update` requires `id`, `name`, and `avatar` and mirrors the HTTP full-update semantics (omitted `preset`, `kbScope`, `skillPolicy`, and `toolPolicy` fall back to defaults; omitted `summary`, `selfProfile`, and `memoryPolicy` keep stored values). The bundled `agent-authoring` skill adds frontmatter `sections` binding `bot-admin` to `references/tools.md` and documents the gating and tool parameters there, so the schemas appear only after that reference is read.

**WeChat bind tool.** `wechat_bind_group_agent` in `downstream/packages/plugins/wechat/src/index.ts` joins the whitelist `add` and `setAgent` behavior under `group: 'wechat'` with the same hidden disclosure as the other connector tools. It requires `room_id` and `agent_id`, accepts optional `name`, `add_if_missing`, and `enable`, checks the bridge group list and then the bridge contact list by wxid before adding a room without an explicit name ([personal contact discovery](2026-12-18-wechat-personal-contact-bind.md)), updates the stored `GroupRecord` with the trimmed `agentId`, clears `sessionId` only when the bound agent changes, keeps the route's validation and error text, notifies the account state, and audits `whitelist.add` or `whitelist.setAgent`. The bundled `wechat` skill documents the tool in `references/tools.md`.

## Alternatives considered

**Duplicate the CRUD logic inside the tools.** Rejected: the route and tools would drift on defaults, validation, preset refresh, and the built-in guard; the shared `BotCrud` keeps one owner for each side effect.

**Expose the tools without skill disclosure.** Rejected: bot management is infrequent, and hidden disclosure keeps four schemas plus the operation instructions out of every session until the agent-authoring tools reference is read; the disclosure follows the existing memory-task and connector-tool pattern.

**Make `bot_update` accept partial patches.** Rejected: the existing HTTP update contract is a full draft, and changing it only for the tool would let a caller accidentally reset personas or scopes with a partial payload; the tool requires `name` and `avatar` and documents the full-update rules instead.

**Require the bridge service for every bind.** Rejected: the whitelist route works while the bridge is stopped, and an explicit `name` is enough to whitelist a room deliberately; the bridge group and contact lists are consulted only when the caller supplies no name.

## Consequences

- The model can list, create, update, and delete bots through the same durable operations and guards as the management page; the built-in `bot-super` and `bot-proactive-resident` remain protected from deletion.
- Bot-admin schemas stay hidden until the session reads `agent-authoring`'s `references/tools.md`; existing sessions keep their composed tool surface, and visible tools remain subject to a bot's `toolPolicy`.
- The model can bind a WeChat group or personal wxid to an agent; changing the agent resets the room's session binding so the next message starts a fresh session with the new agent, while re-binding the same agent preserves it.
- A newly added room without a bridge match requires an explicit `name`; the tool's audit lines record `whitelist.add` or `whitelist.setAgent` like the HTTP route.

## Testing

`packages/plus/bot-agent/tests/bot-admin-tools.spec.ts` covers registration under the `bot-admin` group and hidden disclosure, the agent-authoring reference unlock, create/list/update/delete round trips with the shared operations, full-update defaults, schema validation errors, and built-in delete guards. `packages/plus/bot-agent/tests/skill-carrier.spec.ts` covers the new `references/tools.md` reference and `metadata.sections`. `downstream/packages/plugins/wechat/tests/index.spec.ts` covers the fifth tool's group/disclosure, adding bridge-reported and name-provided rooms, `add_if_missing`, session-binding clearing only on agent change, empty-agent override clearing, and validation messages.
