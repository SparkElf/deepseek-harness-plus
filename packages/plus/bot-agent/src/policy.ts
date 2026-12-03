/**
 * Per-bot policy enforcement at session creation.
 *
 * A bot's `toolPolicy` and `kbScope` narrow what an agent running its preset may
 * see and call. The enforcement reuses the harness's own scoped tool seams —
 * `tools.restrict` for the inherited-tool mask and `tools.guard` for an
 * execution-time knowledge-path check — applied on the agent's own scope when the
 * agent is created, so a live session keeps the policy it composed from and only
 * sessions created after an edit pick up the new one. `skillPolicy` is enforced
 * separately through the `tool-skill` row's catalog filter (see `presets.ts`).
 * @module @sparkelf/dsh-bot-agent/policy
 */
import type { Context } from '@deepseek-ai/cordis'
// Type-only: pull the `ctx.agents` service and the agent lifecycle event merges.
import type {} from '@deepseek-ai/dsh-agent'
// Type-only: pull the `ctx.tools` service merge and the restriction face.
import type {} from '@deepseek-ai/dsh-tools'
import type { ToolRestriction } from '@deepseek-ai/dsh-tools'
import type { BotKbScopeWire, BotPolicyWire } from './api.ts'
import type { Bot } from './storage.ts'

/**
 * Compute the inherited-tool mask a bot's tool policy imposes.
 *
 * `deny` accepts any name (the registry removes a name even before anything offers
 * it), so the list passes through unchanged. `allow` keeps only names an inherited
 * registration can offer, intersected with the live tool universe; an empty result
 * hides every inherited tool, the fail-closed reading of a whitelist. `all` and an
 * empty deny list impose no mask.
 * @param policy - the bot's stored tool policy.
 * @param knownNames - tool names the agent's composition offers before the mask.
 * @returns the restriction to apply, or undefined when the policy narrows nothing.
 */
export function toolRestrictionFilter(policy: BotPolicyWire, knownNames: ReadonlySet<string>): ToolRestriction | undefined {
  if (policy.mode === 'deny') {
    return policy.list.length === 0 ? undefined : { deny: [...policy.list] }
  }
  if (policy.mode === 'allow') {
    return { allow: policy.list.filter(name => knownNames.has(name)) }
  }
  return undefined
}

/** Knowledge-base file tools whose arguments carry view-relative paths. */
const KB_PATH_ARGS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  kb_file_write: ['path'],
  kb_file_move: ['from', 'to'],
  kb_file_delete: ['path'],
  kb_file_mkdir: ['path'],
  kb_file_extract: ['path'],
})

/** Normalize one view-relative path for prefix comparison: trim, drop `./` and trailing slashes. */
function normalizePath(path: string): string {
  return path.trim().replace(/^\.\//u, '').replace(/\/+$/u, '')
}

/** Whether a view-relative path is the prefix itself or sits beneath it. */
function underPrefix(path: string, prefix: string): boolean {
  const target = normalizePath(path)
  const base = normalizePath(prefix)
  if (base === '') return true
  return target === base || target.startsWith(`${base}/`)
}

/**
 * Compute a guard denial for a knowledge-base file call outside the bot's scope.
 *
 * Only the explicit-path file tools are checked; a narrowed scope cannot admit a
 * whole-tree extract (no path argument). Query-based reads (`kb_search` and the
 * citation/outline tools) carry no path to scope here and stay with the
 * knowledge-base plugin's own authorization.
 * @param kbScope - the bot's stored knowledge scope.
 * @param toolName - the executing tool's name.
 * @param args - the call's parsed arguments.
 * @returns a model-facing denial reason, or undefined when the call is in scope.
 */
export function kbScopeDenial(kbScope: BotKbScopeWire, toolName: string, args: unknown): string | undefined {
  if (kbScope.mode === 'all') return undefined
  const argNames = KB_PATH_ARGS[toolName]
  if (argNames === undefined) return undefined
  const record = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>
  if (toolName === 'kb_file_extract' && (typeof record.path !== 'string' || record.path === '')) {
    return 'this agent\'s knowledge scope is narrowed; a whole-tree extract is not allowed'
  }
  for (const argName of argNames) {
    const value = record[argName]
    if (typeof value !== 'string' || value === '') continue
    const inScope = kbScope.mode === 'include'
      ? kbScope.paths.some(prefix => underPrefix(value, prefix))
      : !kbScope.paths.some(prefix => underPrefix(value, prefix))
    if (!inScope) return `path "${value}" is outside this agent's knowledge scope`
  }
  return undefined
}

/**
 * Apply each bot's tool and knowledge policies to agents as they are created.
 *
 * The listener reads the agent's composed preset, looks up that bot, and applies
 * the mask and guard on the agent's own scope. Both registrations are owned by the
 * agent's context, so they lift when the agent disposes; nothing is tracked here.
 * @param ctx - host context carrying the agent registry, tool registry, and preset registry.
 * @param lookupBot - resolves a preset id to its stored bot, or undefined.
 */
export function installPolicyEnforcement(ctx: Context, lookupBot: (presetId: string) => Bot | undefined): void {
  ctx.on('agent/created', ({ agent }) => {
    const presetId = ctx.agentPresets.composedPreset(agent.ctx)
    const bot = presetId === undefined ? undefined : lookupBot(presetId)
    if (bot === undefined) return
    const knownNames = new Set(ctx.tools.getAll(agent).map(tool => tool.name))
    const restriction = toolRestrictionFilter(bot.toolPolicy, knownNames)
    if (restriction !== undefined) agent.ctx.tools.restrict(restriction)
    if (bot.kbScope.mode !== 'all') {
      const kbScope = bot.kbScope
      agent.ctx.tools.guard(execution => kbScopeDenial(kbScope, execution.name, execution.arguments))
    }
  }, { global: true })
}
