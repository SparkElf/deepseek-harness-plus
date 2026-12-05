# Agent Note: Bot policies enforce at session creation and `@bot` dispatches explicitly

Status: implemented

English | [中文](2026-12-04-bot-agent-p1c-policy-mention.zh.md)

## Problem

P0 ([bot agents are storage-domain entities](2026-12-03-bot-agent-management.md)) stores a bot's `kbScope`, `skillPolicy`, and `toolPolicy` but does not enforce them: a session running a bot's preset sees the base composition's full tool, skill, and knowledge surface. There was also no explicit way to hand a message to a chosen bot — retrieval-summary routing only answers unaddressed delegations and never offers the super assistant.

## Decision

**Policies ride the harness's existing scoped seams, applied at agent creation.** `policy.ts` listens to `agent/created`, reads the agent's composed preset, looks up that bot, and applies on the agent's own scope: `tools.restrict` for the `toolPolicy` mask and `tools.guard` for the `kbScope` path check. Both registrations are owned by the agent's context and lift when it disposes, so a live session keeps the policy it composed from and only sessions created after an edit pick up the new one. `deny` passes through (the registry accepts a name nothing offers yet); `allow` intersects the live inherited tool universe, so an empty result hides every inherited tool — the fail-closed reading of a whitelist. The mask is applied once at creation; a tool registered later is not retroactively allowed.

**`skillPolicy` composes into the `tool-skill` row.** `buildBotPreset` sets `excludedSkills` for `deny` and `includedSkills` for `allow`. `includedSkills` is a new field on `dsh-tool-skill`, symmetric to `excludedSkills`: absent admits all, a present list (even empty) admits only its names, filtered at the catalog, named loads, and user `/name` invocations alike. Schemastery materializes an absent array to `[]`, so the field defaults to `undefined` explicitly to keep "no allow-list" distinct from "allow nothing".

**`kbScope` guards explicit knowledge paths only.** The guard denies `kb_file_write`/`move`/`delete`/`mkdir`/`extract` whose view-relative path falls outside the include/exclude prefixes, and refuses a whole-tree extract under a narrowed scope. Query-based reads (`kb_search`, `kb_chunk_get`, `kb_outline`) carry no path to scope here; hit-level filtering and scope-alias normalization need a per-agent scope consumption point in the knowledge-base plugin, which is a separate cross-package task.

**`@bot` is a claim-based trigger source.** `client/mention.ts` registers an `@` source over the shared bot store (built-in included). A pick or a typed `@name` line claims the token; the claim's submit spawns a subagent running the bot's preset inside the current session through the host `dispatch` route ([in-session dispatch](2026-12-05-bot-mention-in-session-dispatch.md) supersedes the original new-session hop). The claim token carries the display name, and the input machine's `argsAfter` strips it, so names with spaces dispatch; enter matching prefers the longest name so a prefix never steals a longer match. Attachments are refused, following the command envelope policy.

## Consequences

**A narrowed bot leaks neither denied tools nor out-of-scope knowledge file paths.** A denied tool is absent from the model's surface and fails execution as `UNKNOWN_TOOL`; the restriction is per-agent, so other presets and the built-in keep their full surface. The real-composition tests assert both invisibility and uncallability through the executor.

**Knowledge scope is partial by design.** Explicit-path knowledge file operations are enforced; knowledge search hits are not path-filtered until the knowledge-base plugin gains a per-agent scope seam. This boundary is recorded in the package README rather than papered over with a parallel authorization mechanism.

**The super assistant is dispatchable but still not routable.** `@bot` offers the built-in like any bot; retrieval-summary routing continues to exclude it.

## Alternatives considered

**A new per-bot policy plugin row in the preset composition.** Rejected: the preset mount resolves rows from the base resolution base, which does not carry `@sparkelf/dsh-bot-agent`, and a same-scope restriction cannot mask the preset's own tool registrations. Applying the existing seams on the agent's scope at creation avoids both problems and matches the host-side per-agent tool visibility precedent.

**Compute the skill allow-list complement at preset build time.** Rejected: the skill universe is cwd-sensitive and watched, so a static complement is wrong; the filter belongs where the catalog resolves, in `tool-skill`.

**Reimplement knowledge path authorization in bot-agent.** Rejected: path authorization and scope-alias semantics belong to the knowledge-base plugin; a guard on explicit paths reuses the existing execution seam without duplicating that authority.