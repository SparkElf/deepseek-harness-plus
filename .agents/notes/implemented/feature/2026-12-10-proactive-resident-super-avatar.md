# Agent Note: Proactive resident wears the super assistant avatar via a hidden resident bot preset

Status: implemented

English | [中文](2026-12-10-proactive-resident-super-avatar.zh.md)

## Problem

The proactive resident session («超级助手后台») is pinned, named, and grouped, but its sidebar row carries no avatar while the super assistant session shows the `super` mark. The user wants the backend resident to read as the same assistant. The sidebar avatar is not a display attribute a plugin can set directly: `bot-agent`'s `SessionRowAvatar` renders `bots.find(b => b.id === session.agentPreset).avatar`, so the avatar derives solely from the session's agent preset. Binding the resident to the built-in `bot-super` preset would give the avatar but also inject that bot's memory-first persona, whose duties instruct `memory_record` writes — directly conflicting with the resident's iron rule that it never writes memory (it dispatches memory work to the guardian).

## Decision

`bot-agent` seeds a second built-in bot, `bot-proactive-resident` (`RESIDENT_BOT_ID`), marked `builtin` and `hidden`, with avatar `super` (the same catalog key as the super assistant) and a background-executor persona that reinforces the no-memory-write rule instead of carrying learning duties. A new `hidden` bot field (schema default `false`, `BotWire.hidden`) keeps such bots out of the management list (`BotPanel` filters `!bot.hidden`) while the shared bot store retains them so the avatar seat still resolves them; hidden built-ins are never deletable and are excluded from task→bot routing like the super assistant.

The proactive plugin's `dressSession` binds the resident session's preset to `RESIDENT_PRESET` (`'bot-proactive-resident'`, a stable protocol id kept as a literal so the plugin needs no runtime dependency on `bot-agent`) through `agentPresets.select`. It binds only while the session still runs the deployment default preset (`presetForSession` returns null or `composedPreset`); a preset the user chose is respected, never overwritten — the same principle as the pinned title. The bind is best-effort: a failure (preset not yet registered) warns and never blocks naming, grouping, or pinning. The avatar then renders automatically through the existing preset→bot.avatar chain; no client avatar code changes.

## Alternatives considered

- **Bind the resident to `bot-super` directly.** Rejected: it gives the avatar but injects the memory-writing persona, risking the resident's no-memory-write iron rule; the avatar is not separable from the preset persona in the current mechanism.
- **A session-meta avatar override read by the avatar seat.** Rejected: `SessionHeaderMeta` carries no avatar field and the seat reads only `agentPreset`; adding a durable session-avatar event/projection plus a seat override is a new base capability far larger than this follow-up, and the preset chain already expresses the binding.
- **A visible custom resident bot.** Rejected: it would clutter the Agents management page and routing; the `hidden` built-in keeps the binding without a user-managed entity.

## Consequences

The resident row wears the same `super` avatar as the super assistant, pinned and grouped, reading as one assistant. The resident runs a background persona that reinforces rather than conflicts with the no-memory-write rule. A user who manually selects another preset for the resident keeps it (the bind skips non-default presets). The hidden resident bot is seeded once and preserved if configured; it never appears in the management list or routing. The boot preset-registration race the extra seed exposed is fixed in the bot-agent test harness, which now waits for the prefix route.

## Testing

Focused: `bot-agent` routes.spec seeds the resident bot (hidden, builtin, avatar `super`, no-memory-write persona, never deletable, preset registered) and bot-panel.client.spec hides hidden bots from the management list; proactive plugin.spec binds the resident preset on the default, skips a user-chosen preset and an already-bound preset, and warns without blocking on a select failure. Both package suites green (313 tests). Isolated :3091 acceptance asserts the four items — avatar (`data-bot-avatar="super"`), pin, name, group — on boot and after restart.

## Related

- [Proactive resident session identity](../bug-fix/2026-12-10-proactive-resident-session-identity.md) — the resume-by-id resident wiring whose `dressSession` this extends.
- [Bot super pinned session](2026-12-06-bot-super-pinned-session.md) — the preset→avatar binding chain this follows.
