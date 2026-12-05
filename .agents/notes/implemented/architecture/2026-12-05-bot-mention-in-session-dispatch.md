# Agent Note: `@bot` dispatches a subagent inside the current session

Status: implemented

English | [中文](2026-12-05-bot-mention-in-session-dispatch.zh.md)

## Problem

The explicit `@bot` dispatch shipped in [bot policies and explicit dispatch](2026-12-04-bot-agent-p1c-policy-mention.md) routed the message through `uiWorkspace.connectWorkspace` under the bot's preset — the workspace's reusable blank or a newly created session — then prompted and opened that session. A user who mentioned a bot inside an existing conversation was torn out of it into a separate session (observed as a fresh "identity confirmation" session), losing the conversational context the mention was meant to use. The mention should delegate work, not navigate.

## Decision

**The claim's submit spawns a managed subagent under the current session's live agent.** The host route family gains a `dispatch` method: it looks up the bot, reads the exact live parent with `ctx.agents.get(sessionId)`, and calls `ctx.subagents.startActivation` with the bot's preset (`agentPreset: bot.id`), `delivery: 'parent'`, the configured provider (`dispatchProvider`, default `spawn` — the same local backend the subagent tool uses), and the depth policy from `resolveMaxDepth`. This is the same delegation the subagent tool performs, minus the model turn: the child enters the parent's subagent catalog (`subagent/catalog` event), runs the bot's persona and policies, and its settled result notifies the parent session. The browser half calls the route with `ctx.sessions.scopeOf(actx)` and stays in the current session; nothing is opened or navigated.

**The subagent service is read optionally.** `ctx.get('subagents')` keeps bot CRUD independent of the delegation plane; a deployment without it answers 503 on dispatch. A session with no live agent answers 409, an unknown bot 404, and an empty task is refused in the browser before the call.

**The bot avatar follows the child.** The child session's header records `agentPreset`, so the existing catalog-row avatar seat draws the bot's avatar beside the child's activity badge with no new registration.

## Alternatives considered

**Prompt the current session with a delegation instruction and let the model call the subagent tool.** Rejected: the dispatch would depend on the model choosing to delegate, consuming a turn and risking a direct answer instead of the requested bot; the host route makes the delegation deterministic.

**Keep the new-session hop but reuse the current session when its preset matches.** Rejected: a preset mismatch is the common case (the user mentions a different bot mid-conversation), and swapping a running session's preset is refused by the host anyway; the hop cannot be made to stay in-session.

**A client-side spawn through a new subagent client service.** Rejected: the subagent capability exposes no browser spawn surface, and adding one would widen the client contract for a single caller; the bot's own same-origin route family already carries its browser-host traffic.

## Consequences

**A mention delegates without leaving the conversation.** The user stays in the session; the child appears in the subagent catalog with the bot avatar, and the parent receives the result as a settlement notice it can relay. The dispatching session's transcript records the catalog child; the task text itself lives in the child's prompt, so the parent's model sees the settlement summary rather than the original wording.

**Dispatch inherits the delegation policy.** Depth limits and provider capabilities apply exactly as to a tool delegation; a mention from a deep subagent can be refused by the depth policy, surfaced as the route's error message.

**The p1c dispatch paragraph is superseded.** Its policy-enforcement decisions remain current; the explicit-dispatch mechanism it described is replaced by this note, cross-linked there.

## Testing

`routes.spec.ts` pins the route contract through the real composition: unknown bot 404, absent subagent service 503, no live parent 409, and a success that passes the exact live parent, the bot preset, parent delivery, and the task text to `startActivation`. `preset-seat-avatar` and the mention source specs cover the browser surface.