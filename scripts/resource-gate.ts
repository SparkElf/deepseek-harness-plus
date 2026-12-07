/**
 * Host resource gate for local batch commands.
 *
 * The gate is the deployment's `serial-heavy.sh`: kernel flock slots, MemAvailable floors,
 * NODE_OPTIONS heap caps, and cgroup memory/CPU limits. A repository entry runs its batch
 * children through the gate on a Linux host outside CI; CI and other platforms start them
 * directly. `DSH_SERIAL_HEAVY` names the gate script explicitly, otherwise the managed copy
 * `scripts/deploy/serial-heavy.sh` of this checkout is used. `DSH_DISABLE_RESOURCE_GATE=1`
 * opts out for tests and debugging.
 *
 * The tsc-compat launcher imports this module under plain Node type stripping, so it imports
 * only `node:` modules and uses erasable syntax only.
 */

import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Concurrency tier of one gated command. */
export type ResourceGateTier = 'light' | 'medium' | 'heavy'

/** Environment variable that names the gate script. */
export const RESOURCE_GATE_SELECTOR = 'DSH_SERIAL_HEAVY'

/** Environment variable that, set to `1`, starts gated commands directly. */
export const RESOURCE_GATE_DISABLE = 'DSH_DISABLE_RESOURCE_GATE'

/**
 * Resolve the gate script that local batch commands run through.
 * @param env - Environment carrying `CI`, the gate selector, and the disable switch.
 * @param platform - Platform of this process; the gate is a Linux deployment tool.
 * @returns Path of the gate script, or `undefined` when commands start directly.
 * @throws If `DSH_SERIAL_HEAVY` names a file that does not exist.
 */
export function resolveResourceGate(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  if (env.CI === 'true' || platform !== 'linux') return undefined
  if (env[RESOURCE_GATE_DISABLE] === '1') return undefined
  const named = env[RESOURCE_GATE_SELECTOR]
  if (named !== undefined && named !== '') {
    if (!existsSync(named)) {
      throw new Error(`resource-gate: ${RESOURCE_GATE_SELECTOR}=${JSON.stringify(named)} names no file`)
    }
    return named
  }
  const managed = fileURLToPath(new URL('./deploy/serial-heavy.sh', import.meta.url))
  return existsSync(managed) ? managed : undefined
}

/** One child-process invocation, behind the resource gate when one applies. */
export interface GatedInvocation {
  readonly command: string
  readonly args: string[]
}

/**
 * Wrap one batch child invocation behind the gate.
 * @param command - Program the entry starts.
 * @param args - Arguments of that program.
 * @param tier - Concurrency tier the work belongs to.
 * @param env - Environment of the entry; selects the gate.
 * @param platform - Platform of this process.
 * @returns The gate script with the tier and the original invocation, or the invocation itself.
 * @throws As {@link resolveResourceGate}.
 */
export function gatedInvocation(
  command: string,
  args: readonly string[],
  tier: ResourceGateTier,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): GatedInvocation {
  const gate = resolveResourceGate(env, platform)
  if (gate === undefined) return { command, args: [...args] }
  return { command: gate, args: [`--${tier}`, '--', command, ...args] }
}