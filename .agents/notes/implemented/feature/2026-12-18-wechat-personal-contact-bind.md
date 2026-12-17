# Agent Note: WeChat personal contact discovery and binding

Status: implemented

English | [中文](2026-12-18-wechat-personal-contact-bind.zh.md)

## Problem

The WeChat connector could list whitelisted group chats and bind a group or personal wxid to an agent, but the model had no tool to discover personal contacts. `wechat_list_groups` reports only `@chatroom` rooms, and `wechat_bind_group_agent` resolved a missing whitelist entry's display name from the bridge group list only, so binding a personal wxid without an explicit `name` failed even though the bridge service exposed `GET /contacts`. A user asking the model to find a person on WeChat and bind that chat to an agent could not complete the task through the model tools.

## Decision

**Contacts client surface.** `GET /contacts` returns `{contacts: [{wxid, name}]}`; `WeChatServiceClient.contacts()` parses that envelope, validates that the `contacts` field is an array of string `wxid`/`name` rows, and returns them to the plugin. The Windows bridge service's `/contacts` route now works on both transports: the WeChatFerry `Bridge` gains `contacts_list()` over `wx.get_contacts()`, and both transports omit `@chatroom` rows from the contact list so callers get only personal contacts.

**Contact discovery tool.** `wechat_list_contacts` registers under `group: 'wechat'` with the shared hidden disclosure (`unlockBy: ['skill:wechat']`). It requires a configured endpoint, calls `client.contacts()`, merges each contact with the stored whitelist state (`whitelisted`, `enabled`, `agentId`, `sessionId`), appends whitelisted personal wxids the bridge did not report, excludes stored group records, and applies an optional case-insensitive `query` substring filter over `name` and `wxid`. Every returned `wxid` is a valid `room_id` for `wechat_bind_group_agent`, `wechat_send_group_message`, and `wechat_read_group_messages`.

**Personal wxid binding.** `wechat_bind_group_agent` still consults the bridge group list first when adding a room without an explicit `name`; when that misses, it looks up the room id in `client.contacts()` by `wxid` and uses the contact's name. An unknown room still fails with an error that mentions both the group and contact lists and asks for an explicit `name`. The send, read, and list tool descriptions now state that `room_id` may be a group `…@chatroom` or a personal wxid, and that `wechat_list_contacts` finds personal wxids.

**Skill documentation.** The bundled `wechat` skill and its `references/tools.md` document `wechat_list_contacts`, personal wxid room ids, and the group-or-contact lookup rule for binding. README.md and README.zh.md list the six tools and the same behavior.

## Alternatives considered

**Reuse `wechat_list_groups` for contacts.** Rejected: groups and personal contacts carry different identifiers (`@chatroom` room ids vs wxids) and whitelist rows; one tool would blur both lists and make the description inaccurate. A separate `wechat_list_contacts` matches the bridge's separate `/contacts` endpoint.

**Fetch contacts inside the bridge only for binding.** Rejected: the model still needs a way to find a person's wxid before it can bind the chat; exposing the merged contact list serves discovery, filtering, and binding from one source.

**Require an explicit `name` for personal wxid binding.** Rejected: the bridge already knows the contact display name; forcing the model to guess or fetch it separately adds a failure mode. The fallback keeps `name` optional for contacts the bridge does not report.

## Consequences

- The model can search personal contacts by name or wxid and bind that chat to an agent without leaving the model tools.
- Personal wxid rooms use the same whitelist, session binding, message cache, and send path as groups; no new storage or wire format is added beyond the existing `/contacts` envelope.
- The `/contacts` response includes every personal contact the bridge reports, so the tool exposes the account's contact list to the model in sessions that load the `wechat` skill; disclosure stays hidden until `references/tools.md` is read.
- Bridge contacts that are not in the local whitelist still appear with `whitelisted: false`; whitelisted personal wxids the bridge no longer reports remain visible through the stored-record merge.

## Testing

`downstream/packages/plugins/wechat/tests/service-client.spec.ts` covers `/contacts` envelope parsing and malformed-response rejection. `downstream/packages/plugins/wechat/tests/index.spec.ts` covers six-tool registration with hidden disclosure, contact merging and query filtering, binding a personal wxid without an explicit name via the bridge contacts, refusing an unknown room, and sending/reading a whitelisted personal wxid as `room_id`.