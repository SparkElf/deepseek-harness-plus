# Agent Note: Session tool disclosure from registration declarations

Status: implemented

English | [中文](2026-12-10-tool-disclosure.zh.md)

## Problem

Every registered tool's schema enters every session's model request, whether or not the session uses the capability. A large plugin catalog therefore pays a fixed per-session token cost for tools most sessions never call, and the cost grows with each added capability.

Visibility is a per-session concern, while registration is deployment-wide. The existing `ctx.tools.restrict()` mask is scoped and disposable, but nothing decides which tools a new session should see, and a plugin-specific filter table inside the core would couple the registry to every consumer's tool names.

Skill loading is the natural demand signal: a session that loads a skill is about to use the tools the skill teaches. The loader's durable records must therefore drive visibility, including across resume, without a second source of truth beside the session log.

## Decision

Registrations declare their own visibility. `ToolDefinition` carries an optional `group` key and an optional `disclosure: { default: 'visible' | 'hidden', unlockBy? }` declaration; `unlockBy` entries are `skill:<name>` or `ref:<skill>:<refPath>`. Registration validates the declaration, and schema projection never includes either field. Tools without a declaration stay visible in every session.

A disclosure coordinator inside `ctx.tools` reads the declarations each scope offers before restrictions. At `agent/created` it installs one `restrict({ deny })` mask on the agent's own scope, naming every declared-hidden tool the session has not unlocked. The mask is an ordinary scope effect: agent disposal releases it with the scope, and multiple sessions sharing one plugin instance never share a mask.

Unlock facts are durable session records declared by `dsh-skill` and appended by `dsh-tool-skill`: `skill/invocation { name, via }` on every successful load (loader tool or user-explicit gesture) and `skill/reference-read { name, ref }` on every successful reference read through the loader's `ref` parameter. The coordinator observes the append feed live and replays the session's history at creation, so a resumed session keeps the visibility its records earned. Legacy user-explicit invocations recorded as `skill-invocation` message sources replay as skill unlocks.

A skill's frontmatter `sections` declaration (`SkillSection[]`, validated by the filesystem provider into `metadata.sections`) binds groups to references. A group named in any of the skill's sections entries is ref-bound: loading the skill does not unlock it; reading the bound reference does, as does a matching `ref:` unlock key. An unreadable skill definition contributes no sections, leaving its groups whole-skill.

The loader's `ref` parameter is the reference-read entry: a skill-relative path resolved inside the skill's directory resource base, refused when it escapes the base after symlink resolution, when the base is not a directory, or when the skill lives in a non-local tool environment. Reading reference files through the generic file tools records no unlock.

An optional `toolDisclosureExemptions` service names sessions whose agents keep every declared tool visible. A plugin that owns plugin-created sessions provides it before creating them; the coordinator consults it once at creation.

Disclosure is a token-economy layer, not a security boundary. Execution policy, guards, and approval are unchanged; a hard call to a masked tool fails as `UNKNOWN_TOOL`; and every coordinator failure — exemption check, declaration read, sections read, or mask install — leaves the affected session unmasked.

## Alternatives considered

A central mapping table inside the patch would govern tools without consumer changes, but the core would know every plugin's tool names and each new plugin would edit the table. Declaration at registration keeps the mapping with the tool and lets any plugin opt in without a core change.

An agent-scoped MCP connection with server-side dynamic tool subsets moves the catalog across a process boundary: guardian write authority, credentials, and personal scope would need a new bridge, and each session would pay connection and server state. The in-process mask reuses the existing scoped restriction and the existing skill records.

A tool-search meta-tool defers every schema behind an index the model queries. It adds a protocol object and a discovery hop for every capability, while skill loading already provides the demand signal this design consumes.

## Consequences

A session's first request carries only the declared-visible schemas of each opted-in plugin; hidden groups arrive on the skill load or reference read that needs them, and the next assembly reflects the change through `tools/change`. Registration, inclusion, and skill-catalog changes recompute every tracked agent's mask; an equal deny set keeps the current restriction, so recomputation does not oscillate.

The session log remains the authority for visibility: the unlock records are ordinary required-on-read session events, and a build that does not know them refuses the log rather than silently reconstructing a different tool set. Sessions persisted before the records existed replay their user-explicit invocations; a skill loaded only through the loader tool in such a log is unlocked again when the model reloads it.

Reference loading is host-local. Skills served from a non-local tool environment refuse `ref` loads, and their reference files remain readable through the environment's file tools without an unlock record.

## Testing

`packages/core/tools/tests/disclosure.spec.ts` covers the default masked view, skill and reference unlocks, the sections override and sections-only binding, exemption and exemption failure, hard-call `UNKNOWN_TOOL`, scope release at disposal, multi-session isolation, history replay (records and legacy sources), late registration recompute, declaration validation, and unreadable-sections fallback. `dsh-tool-skill` tests cover both load records, the `ref` parameter's success and refusal paths, and symlink containment; `dsh-skill-filesystem` tests cover sections parsing and malformed-declaration fallback.