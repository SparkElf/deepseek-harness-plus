// Runner: start the acceptance relay (recording push provider) + keyless mock
// LLM, boot the isolated :3091 carrier with the mobile-bridge overlay pointing
// at the relay, run the ego acceptance task, then tear the helpers down.
//
// Prerequisites (one-time, keepHome preserves them):
//   - built web/client artifacts (pnpm run build:artifacts, heavy tier)
//   - the isolated web profile mounts @sparkelf/dsh-mobile-bridge: its
//     dsh.profile.bundles carries the row and node_modules/@sparkelf/dsh-mobile-bridge
//     symlinks to this checkout's plugin (built lib). The id-targeted overlay
//     (tests/fixtures/mobile-p1-bridge.patch.yml) points it at the acceptance relay.
//   - the acceptance relay runs the current checkout's server source via tsx;
//     the mock LLM serves the keyless DeepSeek route (DEEPSEEK_BASE_URL via --mock-port).
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const capture = '/tmp/mobile-p1-deliveries.json'
const store = '/tmp/mobile-p1-relay-users.json'
for (const file of [capture, store]) rmSync(file, { force: true })

const relay = spawn(resolve(repo, 'node_modules/.bin/tsx'), [resolve(repo, 'tests/fixtures/mobile-p1-relay.mjs'), '8799', capture, store], { cwd: repo, stdio: 'inherit', env: { ...process.env, MOBILE_BRIDGE_RELAY_DIAGNOSTICS: '1' } })
const mock = spawn(process.execPath, [resolve(repo, 'tests/fixtures/mobile-p1-mock-llm.mjs'), '3999'], { cwd: repo, stdio: 'inherit' })

async function relayReady() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch('http://127.0.0.1:8799/bridge/')
      if (response.ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error('acceptance relay did not become ready')
}

let code = 1
try {
  await relayReady()
  const result = await runEgoTask({
    repo,
    mode: 'source',
    profile: 'web',
    patches: [resolve(repo, 'tests/fixtures/mobile-p1-bridge.patch.yml')],
    mockPort: 3999,
    keepHome: true,
    task: resolve(repo, 'tests/mobile-p1-bridge-3091-verify.mjs'),
    readyTimeout: 240,
  })
  code = result.code
} finally {
  relay.kill('SIGTERM')
  mock.kill('SIGTERM')
}
console.log('RUN-EGO-EXIT:', code)
process.exit(code)
