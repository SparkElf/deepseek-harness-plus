// Runner: boot the isolated :3091 carrier from this checkout and measure the
// mobile 44px touch-target floor (design §5.4). Source mode serves the current
// client CSS without a published-artifact rebuild.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { code } = await runEgoTask({
  repo,
  mode: 'source',
  profile: 'web',
  keepHome: true,
  task: resolve(repo, 'tests/mobile-touch-targets-3091-verify.mjs'),
  readyTimeout: 180,
})
console.log('RUN-EGO-EXIT:', code)
process.exit(code)
