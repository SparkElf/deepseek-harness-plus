# Agent Note: Bot self-profile — memory-first super assistant and its read/write tools

Status: implemented

English | [中文](2026-12-05-bot-self-profile.zh.md)

## Problem

The built-in super assistant shipped the deployment's bare coding-agent identity with empty duties, work style, and reply style, so a session bound to it behaved like the default agent and knew nothing about its user. The product direction is a personal assistant that knows its user best and keeps adjusting its own behavior — address, reply style, detail, taboos — from what it learns, with a durable place to put those settings and a prompt path that reaches every new session.

## Decision

The built-in persona becomes the memory-first personal assistant (`builtin.ts`): recall through `memory_search` before answering, adapt address/style/detail to the recalled preferences and the bot's self-profile, persist newly learned preferences through `memory_record` and `bot_self_profile_update`, and ask first when uncertain. The reply-style rule fixes the precedence: memory preferences are the default, an explicit self-profile setting overrides them, and the user's latest explicit correction outranks both and must update them immediately. A stored built-in still carrying the exact original seed persona upgrades on boot (`upgradeLegacyBuiltin`); any configured record is left untouched.

The self-profile is a new `selfProfile` field on the bot entity (`storage.ts`): six free-prose strings — address, reply style, verbosity, taboos, habits, notes — each defaulting to empty so older rows stay readable without a domain version bump. Two host tools (`self-profile.ts`, `defineTool`) own the model-facing read/write: `bot_self_profile_get` returns the calling bot's profile; `bot_self_profile_update` accepts at least one structured field plus a required reason, merges over the stored profile (an empty string clears a field), persists through the `bots` table, and re-runs `syncPreset`. Both resolve the calling agent's composed preset to its bot and refuse callers outside a bot session with `ToolContextUnavailableError`. They register on the plugin scope, so the existing `toolPolicy` mask applies to them exactly as to any inherited tool — registering on the agent's own scope would have exempted them from the mask.

Injection rides the existing persona path: `botPersonaPrefix` appends a labelled `自身画像（selfProfile）` section listing only the non-empty fields, and a profile write refreshes the preset registration, so sessions created afterwards compose the new profile while live sessions keep the revision they composed from — the same KV-cache-safe contract as prose edits. The detail form shows the profile as a read-only card with an edit toggle whose fields ride the existing save draft; a CRUD update that omits `selfProfile` keeps the stored one.

## Alternatives considered

**Per-agent tool registration on `agent/created`.** Rejected: tools registered on the agent's own scope are own contributions, which `tools.restrict` does not mask, so a bot's toolPolicy could not deny them; plugin-scope registration keeps one enforcement path.

**A dynamic prompt section read at request time.** Rejected: the preset document is the durable, logged injection authority the bot architecture already uses; a request-time read would add a second model-visible path outside the composed preset without a consumer need.

**Storing the profile in the memory plugin.** Rejected: memory entries are recall material with their own governance; the profile is the bot's committed self-settings and belongs on the bot entity, injected deterministically rather than subject to recall ranking.

## Consequences

Package specs cover the tool read/write/merge/clear paths, the reason and field requirements, the preset-document refresh, the toolPolicy mask, non-bot refusal, old-row defaults, and the legacy boot upgrade over a seeded medium; client specs cover the card and the edit-save draft. The profile is bot-global: every session running a bot shares one profile, so multi-user deployments would need a user-scoped store before per-user personalization. The Playwright system cases run against an isolated dev instance of the release with the repo-built bot lib materialized, never production 3080.
