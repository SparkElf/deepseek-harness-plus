/** Stop only the instance this run launched; an adopted instance stays. */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stopDevInstance } from '../bot-scope-web/support/dev-instance.mjs'

export default async function globalTeardown() {
  const runtimePath = resolve(import.meta.dirname, '../../.cache/bot-self-profile-web/system-runtime.json')
  if (!existsSync(runtimePath)) return
  const runtime = JSON.parse(readFileSync(runtimePath, 'utf8'))
  if (runtime.owned !== true) return
  stopDevInstance({ child: { pid: runtime.pid } })
}
