/**
 * Prepare the isolated dev instance the self-profile system tests drive. The
 * instance materializes the repo-built bot-agent lib over the deployed release;
 * an already-running instance is adopted only while that lib is unchanged.
 * Production 3080 is never reused or stopped.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { startDevInstance, stopDevInstance } from '../bot-scope-web/support/dev-instance.mjs'

const stateRoot = resolve(import.meta.dirname, '../../.cache/bot-self-profile-web')
const runtimePath = resolve(stateRoot, 'system-runtime.json')
const botLibDir = resolve(import.meta.dirname, '../../packages/plus/bot-agent/lib')

function alive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

/** The built host lib's identity; a rebuild invalidates an adopted instance. */
function libFingerprint() {
  const stat = statSync(resolve(botLibDir, 'index.js'))
  return `${stat.mtimeMs}:${stat.size}`
}

export default async function globalSetup() {
  mkdirSync(stateRoot, { recursive: true })
  mkdirSync(resolve(stateRoot, 'workspace'), { recursive: true })
  mkdirSync(resolve(stateRoot, 'shots'), { recursive: true })
  const port = Number(process.env.DSH_BOT_SELF_PROFILE_PORT ?? '3087')
  const fingerprint = libFingerprint()
  let runtime
  if (existsSync(runtimePath)) {
    const recorded = JSON.parse(readFileSync(runtimePath, 'utf8'))
    if (alive(recorded.pid) && recorded.libFingerprint === fingerprint) runtime = { ...recorded, owned: false }
    else if (alive(recorded.pid)) stopDevInstance({ child: { pid: recorded.pid } })
  }
  if (runtime === undefined) {
    const instance = await startDevInstance({ stateRoot, port, variant: 'current', botLibDir })
    runtime = { pid: instance.child.pid, home: instance.home, baseURL: instance.baseURL, launchURL: instance.launchURL, owned: true, libFingerprint: fingerprint }
    writeFileSync(runtimePath, JSON.stringify(runtime, null, 2) + '\n')
  }
  process.env.DSH_BOT_SELF_PROFILE_BASE_URL = runtime.baseURL
  process.env.DSH_BOT_SELF_PROFILE_LAUNCH_URL = runtime.launchURL
  process.env.DSH_BOT_SELF_PROFILE_STATE_ROOT = stateRoot
}
