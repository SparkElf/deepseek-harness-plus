// Runner: start the mock WeChatFerry service, boot the isolated :3091 web-profile
// carrier from this checkout with the wechat overlay, run the connector UI task,
// and write the local evidence report. Screenshots stay local; nothing uploads.
//
// Prerequisites: built web/client artifacts (pnpm run build:artifacts, heavy tier).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'
import { EVIDENCE_ROOT } from '../scripts/deploy/verify-kit/shot.mjs'
import { startMockWeChatService } from './fixtures/wechat-mock-service.mjs'
import { seedWechatProfile } from './fixtures/wechat-profile-seed.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EVIDENCE = join(EVIDENCE_ROOT, 'wechat-connector')
const VERIFY_HOME = process.env.VERIFY_HOME ?? '/root/.dsh/verify-3091/runtime-home'
seedWechatProfile(undefined, repo)
// Each run starts from an empty whitelist and message cache.
rmSync(join(VERIFY_HOME, 'storages', 'wechat_bridge.json'), { force: true })

const mock = await startMockWeChatService(8799)
console.log('mock WeChatFerry service listening on 127.0.0.1:8799')
let code = 1
try {
  const result = await runEgoTask({
    repo,
    mode: 'source',
    profile: 'web',
    keepHome: true,
    patches: [resolve(repo, 'tests/fixtures/wechat-connector-overlay.yml')],
    task: resolve(repo, 'tests/wechat-connector-3091-verify.mjs'),
    readyTimeout: 180,
  })
  code = result.code
} finally {
  await mock.close()
}
console.log('RUN-EGO-EXIT:', code)

mkdirSync(EVIDENCE, { recursive: true })
const report = {
  generatedAt: new Date().toISOString(),
  carrier: ':3091 isolated web profile, source mode, wechat-connector-overlay',
  mockService: 'tests/fixtures/wechat-mock-service.mjs (fixture token, no real account)',
  covered: [
    'connectors row with risk disclosure',
    'connect page: risk banner, config form, stopped state',
    'master switch start against the mock service',
    'whitelist add + session state',
    'logged-out QR state',
    'version-pin refusal with recovery guidance',
    'emergency stop sets the service kill switch',
  ],
  notCovered: 'real WeChat account / Windows client / WeChatFerry DLL (await user environment; see PR acceptance plan)',
  egoExit: code,
}
writeFileSync(join(EVIDENCE, 'ui-acceptance-report.json'), JSON.stringify(report, null, 2) + '\n')
console.log('EVIDENCE:', EVIDENCE)
if (code !== 0) process.exit(code)
console.log('WECHAT UI ACCEPTANCE PASS')
