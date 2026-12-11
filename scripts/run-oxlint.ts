/**
 * Run Oxlint when explicitly requested for CI syntax/contract probes or an opted-in type-aware
 * audit. Lint never runs locally on the deployment host (`host freeze/OOM policy`), and whole-repo
 * type-aware lint (`typeAware: true`) is also disabled by default in CI unless
 * `DSH_ALLOW_TYPE_AWARE_LINT=1` is set to prevent multi-hour CI/release hangs.
 */

import { spawnSync } from 'node:child_process'
import { posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const oxlintCli = fileURLToPath(new URL('../node_modules/oxlint/bin/oxlint', import.meta.url))
const MAX_CAPTURED_OUTPUT_BYTES = 64 * 1024 * 1024
const FIX_FLAGS = new Set(['--fix', '--fix-dangerously', '--fix-suggestions'])
const STAGED_CONFIG_BASENAME = '.oxlintrc.staged.json'
const CONTRACT_PROBE_CONFIG_PATTERN = /^\.oxlintrc\.contract-[^/]+\.json$/u

/** Explicit opt-in environment variable required to run whole-repo type-aware lint in CI. */
export const ALLOW_TYPE_AWARE_LINT_ENV = 'DSH_ALLOW_TYPE_AWARE_LINT'

function isFixInvocation(args: readonly string[]): boolean {
  return args.some(arg => FIX_FLAGS.has(arg))
}

function hasOutputFormat(args: readonly string[]): boolean {
  return args.some(arg =>
    arg === '-f'
    || arg.startsWith('-f=')
    || arg === '--format'
    || arg.startsWith('--format='))
}

/**
 * The refusal a non-CI invocation prints.
 * @param env - Environment of the invocation.
 * @returns The policy message outside CI, undefined in CI.
 */
export function localLintRefusal(env: NodeJS.ProcessEnv): string | undefined {
  if (env.CI === 'true') return undefined
  return 'run-oxlint: lint never runs locally on this repository (host freeze/OOM policy).'
    + ' Use IDE diagnostics, incremental typecheck, and focused tests locally.'
}

function resolveExplicitConfigPath(args: readonly string[]): string | undefined {
  let configPath: string | undefined
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === undefined || arg === '--') break
    if ((arg === '-c' || arg === '--config') && index + 1 < args.length) {
      configPath = args[index + 1]
      index++
      continue
    }
    if (arg.startsWith('-c=')) {
      configPath = arg.slice(3)
      continue
    }
    if (arg.startsWith('--config=')) {
      configPath = arg.slice('--config='.length)
    }
  }
  return configPath
}

function isIsolatedProbeOrSyntaxConfig(configPath: string | undefined): boolean {
  if (configPath === undefined) return false
  const base = posix.basename(configPath.replaceAll('\\', '/'))
  return base === STAGED_CONFIG_BASENAME || CONTRACT_PROBE_CONFIG_PATTERN.test(base)
}

/**
 * The refusal printed when lint is blocked locally or by the default CI whole-repo type-aware guard.
 * @param args - Oxlint CLI arguments requested by the caller.
 * @param env - Environment of the invocation.
 * @returns A refusal message when blocked, or undefined when permitted.
 */
export function lintRefusal(args: readonly string[], env: NodeJS.ProcessEnv = process.env): string | undefined {
  const local = localLintRefusal(env)
  if (local !== undefined) return local
  if (isIsolatedProbeOrSyntaxConfig(resolveExplicitConfigPath(args))) return undefined
  if (env[ALLOW_TYPE_AWARE_LINT_ENV] === '1') return undefined
  return 'run-oxlint: whole-repo type-aware lint is disabled by default in CI (prevents multi-hour hangs and OOM).'
    + ` Set ${ALLOW_TYPE_AWARE_LINT_ENV}=1 in CI for an explicit type-aware audit, or pass an isolated contract/syntax config.`
}

/** Complete Oxlint child-process arguments and environment. */
export interface OxlintInvocation {
  readonly args: readonly string[]
  readonly env: NodeJS.ProcessEnv
}

/**
 * Apply the CI worker bound to both Oxlint backends. `DSH_OXLINT_THREADS` selects the bound and caps the
 * Go backend (`GOMAXPROCS`) and the Rust backend (`RAYON_NUM_THREADS`, `TOKIO_WORKER_THREADS`) alike;
 * without it CI keeps Oxlint's own default. A caller's own `--threads` without `DSH_OXLINT_THREADS`
 * passes through.
 * @param args - Oxlint CLI arguments requested by the caller.
 * @param env - Environment inherited by the Oxlint process.
 * @returns the complete CLI arguments and child environment.
 * @throws If `DSH_OXLINT_THREADS` is not a positive integer, or competes with a direct `--threads`.
 */
export function resolveOxlintInvocation(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): OxlintInvocation {
  const resolvedArgs = [...args]
  if (env.CI === 'true' && !hasOutputFormat(args)) resolvedArgs.push('--format=default')
  const raw = env.DSH_OXLINT_THREADS
  const explicit = raw !== undefined && raw !== ''
  if (explicit) {
    const parsed = Number.parseInt(raw, 10)
    if (!Number.isSafeInteger(parsed) || parsed < 1 || String(parsed) !== raw) {
      throw new Error(`run-oxlint: DSH_OXLINT_THREADS must be a positive integer, got ${JSON.stringify(raw)}.`)
    }
  }
  if (args.some(arg => arg === '--threads' || arg.startsWith('--threads='))) {
    if (explicit) throw new Error('run-oxlint: use DSH_OXLINT_THREADS instead of passing --threads directly.')
    return { args: resolvedArgs, env: { ...env } }
  }
  if (!explicit) return { args: resolvedArgs, env: { ...env } }
  return {
    args: [...resolvedArgs, `--threads=${raw}`],
    env: { ...env, GOMAXPROCS: raw, RAYON_NUM_THREADS: raw, TOKIO_WORKER_THREADS: raw },
  }
}

function completeFrom(result: { readonly signal: NodeJS.Signals | null; readonly status: number | null }): void {
  if (result.signal !== null) {
    process.kill(process.pid, result.signal)
    return
  }
  process.exitCode = result.status ?? 1
}

function main(): void {
  const rawArgs = process.argv.slice(2)
  const refusal = lintRefusal(rawArgs, process.env)
  if (refusal !== undefined) {
    console.error(refusal)
    process.exitCode = 2
    return
  }
  const invocation = resolveOxlintInvocation(rawArgs, process.env)
  if (!isFixInvocation(invocation.args)) {
    const result = spawnSync(process.execPath, [oxlintCli, ...invocation.args], {
      env: invocation.env,
      stdio: 'inherit',
    })
    if (result.error !== undefined) throw result.error
    completeFrom(result)
    return
  }

  const first = spawnSync(process.execPath, [oxlintCli, ...invocation.args], {
    encoding: 'utf8',
    env: invocation.env,
    maxBuffer: MAX_CAPTURED_OUTPUT_BYTES,
  })
  if (first.error !== undefined) throw first.error
  if (first.signal !== null) {
    completeFrom(first)
    return
  }
  if (first.status === 0) {
    process.stdout.write(first.stdout)
    process.stderr.write(first.stderr)
    process.exitCode = 0
    return
  }

  // Overlapping JS-plugin fixes can expose one more fixable diagnostic after the first pass.
  const second = spawnSync(process.execPath, [oxlintCli, ...invocation.args], {
    env: invocation.env,
    stdio: 'inherit',
  })
  if (second.error !== undefined) throw second.error
  completeFrom(second)
}

const entrypoint = process.argv[1]
if (entrypoint !== undefined && resolve(entrypoint) === fileURLToPath(import.meta.url)) main()
