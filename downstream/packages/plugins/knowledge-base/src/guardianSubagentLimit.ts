/**
 * Apply the guardian's per-user subagent concurrency to its own subagent tree.
 *
 * The guardian is one subagent tree rooted at its durable session id. The
 * subagent service's `setTreeCapacity` overrides that tree's limit while every
 * other tree keeps the host default, so the guardian's concurrency never leaks
 * into ordinary sessions.
 *
 * The service is resolved optionally and may predate the per-tree API; a missing
 * or differently shaped service simply means "not applied yet", and a later
 * setup attempt retries. The call never throws into guardian setup.
 *
 * @module @sparkelf/dsh-knowledge-base/guardian-subagent-limit
 */

/**
 * Commit one guardian concurrency limit onto the guardian's own subagent tree.
 *
 * @param subagents - the optionally-resolved `ctx.get('subagents')` service; may be undefined.
 * @param rootSessionId - the guardian session id rooting the tree to bound.
 * @param limit - the validated `guardianMaxSubagents` (an integer >= 1).
 * @returns whether the limit is now in effect.
 */
export function applyGuardianSubagentLimit(subagents: unknown, rootSessionId: string, limit: number): boolean {
  if (!Number.isInteger(limit) || limit < 1) return false
  const service = subagents as { setTreeCapacity?: unknown } | undefined
  const setTreeCapacity = service?.setTreeCapacity
  if (typeof setTreeCapacity !== 'function') return false
  try {
    ;(setTreeCapacity as (id: string, limit: number) => void).call(service, rootSessionId, limit)
    return true
  } catch {
    // The manager binding awaits the agents service; a later setup attempt retries.
    return false
  }
}
