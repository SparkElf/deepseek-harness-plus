# Agent Note: Bot carries a user-facing summary blurb

Status: implemented

English | [中文](2026-12-05-bot-summary-blurb.zh.md)

## Problem

A bot's list row and market card showed the first line of its `duties` prose as the subtitle, so the super assistant read as "1. 先召回再回答…" — operational instructions rather than a description of what the bot is. There was no short user-facing blurb distinct from the persona `identity` and the routing `retrievalSummary`.

## Decision

**A bot carries a `summary` field: a one-line user-facing blurb.** It defaults to empty on older rows, is editable in the detail form (a 简介 textarea between the avatar and the persona section), and is preserved when an update omits it, the same way `selfProfile` is. The built-in super assistant seeds `最懂用户的私人助理：记忆优先、个性化回复、持续学习`; `ensureBuiltin` seeds an unset built-in blurb without touching a configured persona, because an empty new field is unset rather than a user choice — and so is a blurb still reading as a retired seed value, which the [retired-summary fix](../bug-fix/2026-12-11-bot-super-retired-summary.md) added after a version-skipping deployment kept the folded original blurb forever.

**The blurb is the single source for display and retrieval.** The my-bots card subtitle reads `summary || fallback` (no longer `duties` first), the client search keys include it, and the `subagent/preset-proposal` routing matches `summary`. The retired `retrievalSummary` is removed from the wire, draft, form, and routing; the storage schema tolerates it on older rows only to fold it into an empty `summary` and strip it on read, so the entity carries one blurb field. Template definitions keep their own `retrievalSummary` for market search; a template copy maps its `summary` into the bot.

## Alternatives considered

**Keep `retrievalSummary` as a routing fallback.** Rejected once the blurb existed: two blurb fields are the duplication the cleanup removes. A read-time fold migrates old rows into the single `summary` instead of keeping a second source.

**Show `identity` as the subtitle.** Rejected: identity is the second-person persona prompt ("你是…"), not a third-person description; the blurb is written for a person browsing the list.

## Consequences

**The list reads as descriptions, not instructions.** The super assistant card shows its blurb; custom bots show their blurb or fall back to the retrieval summary. The cost is one more stored field and a form input, both defaulted so older rows stay readable.

## Testing

`routes.spec.ts` pins the built-in blurb seed and that an update omitting `summary` keeps the stored value; the bot-agent client specs carry the field in their fixtures.

## Related

- [Built-in retired summary reseed](../bug-fix/2026-12-11-bot-super-retired-summary.md) — corrects the empty-only seeding condition for deployments that skipped the intermediate releases.
