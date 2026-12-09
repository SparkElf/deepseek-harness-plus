// Runner: boot the isolated :3091 carrier from this checkout and run the acceptance task.
// Prerequisite (keepHome): the isolated web profile's cordis.patch.yml carries the
// proactive row in its OWN patch layer — an overlay-inserted row is write-refused by
// the config editor ("overridden by a home patch or command-line overlay"):
//   - insert:
//       - id: proactive
//         name: '@sparkelf/dsh-proactive-toggle'
//   - id: time-context
//     disabled: false
//   - id: schedule
//     disabled: false
//   - id: ui-schedule
//     disabled: false
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { code } = await runEgoTask({
  repo,
  mode: 'source',
  profile: 'web',
  keepHome: true,
  task: resolve(repo, 'tests/proactive-toggle-3091-verify.mjs'),
  readyTimeout: 180,
})
console.log('RUN-EGO-EXIT:', code)
process.exit(code)