/** Task-space resolution for ego acceptance runs: reuse an existing space by name, create otherwise, with a bounded retry over ego's transient registry failures. */

/**
 * Resolve the named ego TaskSpace, reusing an existing space before creating one.
 * ego's space registry intermittently answers `Task space does not exist` to a fresh
 * `taskSpace(name)` create (observed on the :3091 acceptance carrier while standalone
 * creates still worked); each attempt therefore re-lists the spaces, so a create that
 * raced another process converges to reuse on the next attempt. A persistent failure
 * still throws after the bounded attempts.
 * @param name - unique task-space name for this acceptance run.
 * @param options - `{attempts?, retryDelayMs?, api?, sleep?}`; attempts defaults to 3, api defaults to globalThis (the ego nodejs globals), sleep is injectable for deterministic specs.
 * @returns `{task, via: 'reuse' | 'create', attempts, spaceId}`; reuse resumes by numeric id following the space's ownership (user → claim, agentDelegatedToUser → takeOver, agent → resume).
 */
export async function resolveTaskSpace(name, { attempts = 3, retryDelayMs = 1500, api = globalThis, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  if (!name) throw new Error('ego-space: resolveTaskSpace requires a space name')
  const { taskSpace, listTaskSpaces, claimTaskSpace, takeOverTaskSpace } = api
  if (typeof taskSpace !== 'function' || typeof listTaskSpaces !== 'function') {
    throw new Error('ego-space: ego TaskSpace API unavailable (run inside ego-browser nodejs)')
  }
  // An ended space can still be listed as agent-owned for a moment; ego's hard-stop error
  // for taskSpace(id) names claimTaskSpace(id) as the resume path for exactly that state.
  const resumeOrClaim = async id => {
    try {
      return await taskSpace(id)
    } catch (error) {
      if (!/task has ended|no longer assigned/iu.test(String(error && error.message || error))) throw error
      return claimTaskSpace(id)
    }
  }
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const entry = (await listTaskSpaces()).find(space => space.name === name)
      if (entry) {
        const task = entry.ownership === 'user'
          ? await claimTaskSpace(entry.id)
          : entry.ownership === 'agentDelegatedToUser'
            ? await takeOverTaskSpace(entry.id)
            : await resumeOrClaim(entry.id)
        return { task, via: 'reuse', attempts: attempt, spaceId: entry.id }
      }
      const task = await taskSpace(name)
      return { task, via: 'create', attempts: attempt, spaceId: task.spaceId }
    } catch (error) {
      lastError = error
      if (attempt < attempts) await sleep(retryDelayMs)
    }
  }
  throw new Error(`ego-space: task space '${name}' unresolved after ${String(attempts)} attempt(s): ${String(lastError && lastError.message || lastError).slice(0, 300)}`)
}
