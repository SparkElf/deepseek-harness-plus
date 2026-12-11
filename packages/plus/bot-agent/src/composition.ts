/**
 * Read-only policy views for the bot detail: the stored black/white list read
 * over the live tool or skill universe, mirroring the enforcement semantics
 * (allow intersects the universe, deny removes names, all admits everything).
 *
 * @module @sparkelf/dsh-bot-agent/composition
 */
import type { BotCatalogEntryWire, BotPolicyViewWire, BotPolicyWire } from './api.ts'

/**
 * Deduplicate catalog entries by name, first occurrence wins, preserving order.
 * @param entries - the raw name/description rows a registry offers.
 * @returns one entry per distinct name.
 */
export function catalogEntries(entries: readonly BotCatalogEntryWire[]): BotCatalogEntryWire[] {
  const seen = new Map<string, BotCatalogEntryWire>()
  for (const entry of entries) {
    if (!seen.has(entry.name)) seen.set(entry.name, entry)
  }
  return [...seen.values()]
}

/**
 * Derive the display view of one policy over a name universe.
 * @param policy - the bot's stored policy.
 * @param universe - names the deployment offers before the policy.
 * @returns the mode beside the enabled and excluded names.
 */
export function policyView(policy: BotPolicyWire, universe: readonly string[]): BotPolicyViewWire {
  const known = [...new Set(universe)]
  if (policy.mode === 'allow') {
    const enabled = known.filter(name => policy.list.includes(name))
    return { mode: 'allow', enabled, excluded: known.filter(name => !enabled.includes(name)) }
  }
  if (policy.mode === 'deny') {
    return { mode: 'deny', enabled: known.filter(name => !policy.list.includes(name)), excluded: [...policy.list] }
  }
  return { mode: 'all', enabled: known, excluded: [] }
}
