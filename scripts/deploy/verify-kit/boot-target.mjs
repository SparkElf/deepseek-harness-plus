/** WSL-side wrapper around the shared :3091 single-instance verification harness (dsh-verify-3091). */
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Harness path; override with DSH_VERIFY_3091 when the ops home differs. */
export const VERIFY_3091 = process.env.DSH_VERIFY_3091 ?? '/root/.dsh/dsh-verify-3091'

/**
 * Build the harness argv for one isolated target boot.
 * @param options - `{repo, mode?, profile?, patches?, mockPort?, keepHome?, readyTimeout?}`; repo is the worktree/mirror with built artifacts.
 * @returns argv array for `dsh-verify-3091`.
 */
export function targetArgs({ repo, mode = 'built', profile = 'web', patches = [], mockPort, keepHome = false, readyTimeout = 120 }) {
  if (!repo) throw new Error('boot-target: repo is required')
  const args = ['run', '--repo', repo, '--mode', mode, '--profile', profile, '--ready-timeout', String(readyTimeout)]
  for (const patch of patches) args.push('--patch', patch)
  if (mockPort) args.push('--mock-port', String(mockPort))
  if (keepHome) args.push('--keep-home')
  return args
}

/**
 * Read the authenticated target coordinates the harness exports to its verifier command.
 * @param env - environment holding VERIFY_* (defaults to process.env).
 * @returns `{url, localhostUrl, token, cookieFile, port, target, home, log}`.
 */
export function readTargetEnv(env = process.env) {
  if (!env.VERIFY_URL) throw new Error('boot-target: VERIFY_URL missing — run inside dsh-verify-3091 or pass explicit target args')
  return {
    url: env.VERIFY_URL,
    localhostUrl: env.VERIFY_LOCALHOST_URL,
    token: env.VERIFY_TOKEN,
    cookieFile: env.VERIFY_COOKIE_FILE,
    port: Number(env.VERIFY_PORT ?? 3091),
    target: env.VERIFY_TARGET,
    home: env.VERIFY_HOME,
    log: env.VERIFY_LOG,
  }
}

/**
 * Run one command under the harness lock with clean boot and guaranteed teardown.
 * The harness owns the EXIT/INT/TERM trap that stops the server and removes the target link;
 * this wrapper resolves only after that cleanup finished.
 * @param options - {@link targetArgs} options.
 * @param command - verifier argv executed with VERIFY_* exported.
 * @returns `{code, signal}` of the harness process.
 */
export function withVerifyTarget(options, command) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(VERIFY_3091, [...targetArgs(options), '--', ...command], { stdio: 'inherit' })
    child.on('error', rejectPromise)
    child.on('exit', (code, signal) => resolvePromise({ code: code ?? 1, signal }))
  })
}

/**
 * Boot an isolated target and run one ego acceptance task against it.
 * @param options - {@link targetArgs} options plus `{task, extra?}`; task is the WSL path of the kit task module.
 * @returns `{code, signal}` of the harness process (0 = acceptance passed).
 */
export function runEgoTask({ task, extra = [], ...targetOptions }) {
  const here = dirname(fileURLToPath(import.meta.url))
  const command = [process.execPath, join(here, 'run-ego.mjs'), '--task', task, ...extra]
  return withVerifyTarget(targetOptions, command)
}

/**
 * Report the harness lock/port state.
 * @returns the harness status text.
 */
export function status() {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(VERIFY_3091, ['status'], { stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    child.stdout.on('data', chunk => { out += chunk })
    child.on('error', rejectPromise)
    child.on('exit', () => resolvePromise(out.trim()))
  })
}

/**
 * Stop any running :3091 target and release the target link (takes the harness lock).
 * @returns `{code, signal}` of the harness process.
 */
export function stop() {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(VERIFY_3091, ['stop'], { stdio: 'inherit' })
    child.on('error', rejectPromise)
    child.on('exit', (code, signal) => resolvePromise({ code: code ?? 1, signal }))
  })
}
