/**
 * Default worker budget shared by repository gates, builds, linters, and Vitest configurations.
 *
 * In CI (`CI=true`) the budget is the CPU count Node reports for the runner. Elsewhere it is capped at
 * {@link LOCAL_PARALLELISM_CAP}, or {@link LOCAL_TEST_PARALLELISM_CAP} for Vitest forks, because
 * `os.availableParallelism()` reports host CPUs rather than a container's CPU quota and local runs share
 * the workstation. Each tool's explicit override
 * (`DSH_GATE_CONCURRENCY`, `DSH_OXLINT_THREADS`, `DSH_COVERAGE_MAX_WORKERS`, `--maxWorkers`) still wins.
 */

import { availableParallelism } from 'node:os'

/** Largest default worker count outside CI. */
export const LOCAL_PARALLELISM_CAP = 4

/**
 * Largest default Vitest fork count outside CI.
 *
 * Was 48, i.e. 16 forks on this 16-CPU host. Measured 2026-12-05: a liveshare suite run
 * from inside a DSH session forked 16-20 workers at ~1GB each, load hit 340, swap 4.9/5.1GB,
 * and the DSH web UI timed out at 10s. The host also runs DSH, Docker, Java and Doris.
 * Explicit overrides (--maxWorkers, DSH_COVERAGE_MAX_WORKERS) still win.
 */
export const LOCAL_TEST_PARALLELISM_CAP = 2

/**
 * Resolve the default worker budget for one process.
 * @param env - Environment whose `CI` value selects the CI budget.
 * @param available - CPU count Node reports for this process.
 * @param cap - Local cap; {@link LOCAL_TEST_PARALLELISM_CAP} for Vitest forks.
 * @returns `available` in CI, otherwise `available` capped at `cap`.
 */
export function defaultParallelism(
  env: NodeJS.ProcessEnv = process.env,
  available: number = availableParallelism(),
  cap: number = LOCAL_PARALLELISM_CAP,
): number {
  return env.CI === 'true' ? available : Math.min(available, cap)
}

/**
 * Resolve the default Vitest worker budget outside CI.
 * Honors an explicit positive integer in `DSH_LOCAL_TEST_WORKERS` first, caps runs inside
 * `serial-heavy.sh --light` (`DSH_SERIAL_HEAVY_ACTIVE_TIER=light`) to one worker so they fit inside
 * the 2 GiB/3 GiB cgroup tier, and otherwise falls back to {@link defaultParallelism}.
 * @param env - Environment carrying worker and resource-tier overrides.
 * @param available - CPU count Node reports for this process.
 * @param cap - Local worker cap when no override applies.
 * @returns Positive integer worker budget for local Vitest runs.
 * @throws If `DSH_LOCAL_TEST_WORKERS` is set to a value other than a positive integer.
 */
export function localTestWorkerBudget(
  env: NodeJS.ProcessEnv = process.env,
  available: number = availableParallelism(),
  cap: number = LOCAL_TEST_PARALLELISM_CAP,
): number {
  const raw = env.DSH_LOCAL_TEST_WORKERS
  if (raw !== undefined && raw !== '') {
    const parsed = Number(raw)
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw new Error(`parallelism: DSH_LOCAL_TEST_WORKERS must be a positive integer, got ${JSON.stringify(raw)}.`)
    }
    return parsed
  }
  if (env.DSH_SERIAL_HEAVY_ACTIVE_TIER === 'light') {
    return 1
  }
  return defaultParallelism(env, available, cap)
}

/**
 * Describe a default worker budget for scheduler and tool start lines.
 * @param env - Environment whose `CI` value selects the CI budget.
 * @param available - CPU count Node reports for this process.
 * @returns The budget and where it came from, for example `4 local default worker(s) of 256 CPU(s)`.
 */
export function describeDefaultParallelism(env: NodeJS.ProcessEnv = process.env, available: number = availableParallelism()): string {
  return env.CI === 'true'
    ? `${String(available)} available CPU(s)`
    : `${String(defaultParallelism(env, available))} local default worker(s) of ${String(available)} CPU(s)`
}
