# Agent Note: Bot carries a user-facing summary blurb

Status: implemented

English | [中文](2026-12-05-bot-summary-blurb.zh.md)

## Problem

A bot's list row and market card showed the first line of its `duties` prose as the subtitle, so the super assistant read as "1. 先召回再回答…" — operational instructions rather than a description of what the bot is. There was no short user-facing blurb distinct from the persona `identity` and the routing `retrievalSummary`.

## Decision

**A bot carries a `summary` field: a one-line user-facing blurb.** It defaults to empty on older rows, is editable in the detail form (a 简介 textarea between the avatar and the persona section), and is preserved when an update omits it, the same way `selfProfile` is. The built-in super assistant seeds `最懂用户的私人助理：记忆优先、个性化回复、持续学习`; `ensureBuiltin` seeds an empty built-in blurb without touching a configured persona, because an empty new field is unset rather than a user choice.

**The blurb leads display and retrieval.** The my-bots card subtitle reads `summary || retrievalSummary || fallback` (no longer `duties` first), the client search keys include it, and the `subagent/preset-proposal` routing offers `summary || retrievalSummary` as the match text, so the blurb takes priority while the legacy retrieval summary remains the fallback.

## Alternatives considered

**Repurpose `retrievalSummary` as the display blurb.** Rejected: it is the routing match text and existing bots carry routing-oriented prose there; a separate display field keeps the two concerns independent and lets the blurb fall back to the retrieval summary for bots that have not set one.

**Show `identity` as the subtitle.** Rejected: identity is the second-person persona prompt ("你是…"), not a third-person description; the blurb is written for a person browsing the list.

## Consequences

**The list reads as descriptions, not instructions.** The super assistant card shows its blurb; custom bots show their blurb or fall back to the retrieval summary. The cost is one more stored field and a form input, both defaulted so older rows stay readable.

## Testing

`routes.spec.ts` pins the built-in blurb seed and that an update omitting `summary` keeps the stored value; the bot-agent client specs carry the field in their fixtures.