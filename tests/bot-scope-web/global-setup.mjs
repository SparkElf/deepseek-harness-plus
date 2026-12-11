/**
 * Prepare the isolated dev instance the bot-scope system tests drive. An
 * already-running instance recorded by a previous launch is adopted; otherwise
 * the release CLI is launched against a fresh home. Production 3080 is never
 * reused or stopped.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { startDevInstance } from './support/dev-instance.mjs'

const stateRoot = resolve(import.meta.dirname, '../../.cache/bot-scope-web')
const runtimePath = resolve(stateRoot, 'system-runtime.json')

function alive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

export default async function globalSetup() {
  mkdirSync(stateRoot, { recursive: true })
  mkdirSync(resolve(stateRoot, 'workspace'), { recursive: true })
  mkdirSync(resolve(stateRoot, 'shots'), { recursive: true })
  const port = Number(process.env.DSH_BOT_SCOPE_PORT ?? '3085')
  let runtime
  if (existsSync(runtimePath)) {
    const recorded = JSON.parse(readFileSync(runtimePath, 'utf8'))
    if (alive(recorded.pid)) runtime = { ...recorded, owned: false }
  }
  if (runtime === undefined) {
    const instance = await startDevInstance({ stateRoot, port, variant: 'current' })
    runtime = { pid: instance.child.pid, home: instance.home, baseURL: instance.baseURL, launchURL: instance.launchURL, owned: true }
    writeFileSync(runtimePath, JSON.stringify(runtime, null, 2) + '\n')
  }
  process.env.DSH_BOT_SCOPE_BASE_URL = runtime.baseURL
  process.env.DSH_BOT_SCOPE_LAUNCH_URL = runtime.launchURL
  process.env.DSH_BOT_SCOPE_STATE_ROOT = stateRoot
}