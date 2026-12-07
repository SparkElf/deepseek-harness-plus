/**
 * Boot the isolated :3091 personal-edition target and run the environment SSH acceptance.
 *
 * Usage: node tests/env-ssh-acceptance-run.mjs [--repo <mirror>] [--upload] [--shot-branch <name>]
 *
 * The target is a built Plus release mirror whose installed personal-edition profile mounts
 * @deepseek-ai/dsh-client-ui-environment; the runner refuses a profile without the row. The
 * isolated home receives the mirror's profile by symlink, the deployment's credential and model
 * configuration (copied, never printed), and a marker file the read call reports. Prerequisites
 * on the acceptance machine: a local sshd, a `verify-local` Host alias in ~/.ssh/config with key
 * auth and its host key in known_hosts, and a supported Node on the remote non-interactive PATH.
 * Boot, login, browser, screenshots, and teardown belong to the shared verify kit.
 */
import { copyFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync, cpSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withVerifyTarget } from '../scripts/deploy/verify-kit/boot-target.mjs'
import { assertLogReady, assertLogClean } from '../scripts/deploy/verify-kit/assert.mjs'
import { winToWsl } from '../scripts/deploy/verify-kit/paths.mjs'
import { scanBootLog } from '../scripts/deploy/supervisor/boot-smoke.mjs'

const ENVIRONMENT_BUNDLE = '@deepseek-ai/dsh-client-ui-environment'
const MARKER_PATH = '/tmp/dsh-env-verify-marker.txt'
const MARKER_TEXT = 'DSH-ENV-VERIFY-MARKER-7f3a9c'

function parseArgs(argv) {
  const args = {}
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index]
    if (!key.startsWith('--')) throw new Error(`env-ssh-acceptance-run: unexpected argument '${key}'`)
    const name = key.slice(2)
    if (name === 'upload') { args.upload = true; continue }
    const value = argv[index + 1]
    if (value === undefined) throw new Error(`env-ssh-acceptance-run: missing value for --${name}`)
    args[name] = value
    index += 1
  }
  return args
}

const args = parseArgs(process.argv.slice(2))
const dshHome = process.env.DSH_HOME ?? '/root/.dsh'
const repo = args.repo ?? process.env.DSH_ENV_VERIFY_REPO ?? '/root/.dsh/releases/plus/plus-144'
const stateDir = join(dshHome, 'verify-3091')
const home = join(stateDir, 'runtime-home')
const logFile = join(stateDir, 'server.log')
const here = fileURLToPath(new URL('.', import.meta.url))
const kitDir = join(here, '..', 'scripts', 'deploy', 'verify-kit')

const profileSource = join(repo, 'profiles', 'plus')
if (!existsSync(join(profileSource, 'package.json'))) throw new Error(`env-ssh-acceptance-run: ${profileSource} is not an installed profile`)
const profileManifest = JSON.parse(readFileSync(join(profileSource, 'package.json'), 'utf8'))
if (!(profileManifest.dsh?.profile?.bundles ?? []).includes(ENVIRONMENT_BUNDLE)) {
  throw new Error(`env-ssh-acceptance-run: ${repo} personal profile does not mount ${ENVIRONMENT_BUNDLE}; default mount absent`)
}

// The harness owns this disposable home; keep the previous one as a backup rather than destroying it.
if (existsSync(home)) renameSync(home, `${home}.bak-${String(Date.now())}`)
mkdirSync(join(home, 'profiles'), { recursive: true })
symlinkSync(profileSource, join(home, 'profiles', 'plus'), 'dir')
for (const name of ['.credentials.yaml', '.env', 'credential-manager.json']) {
  const source = join(dshHome, name)
  if (existsSync(source)) {
    copyFileSync(source, join(home, name))
    chmodSync(join(home, name), 0o600)
  }
}
writeFileSync(MARKER_PATH, MARKER_TEXT + '\n')
// A local-only file in the harness workspace: the right panel's Files tree shows it while the
// Session runs on the SSH host rooted at /root, the disclosure discriminator.
const workspace = join(stateDir, 'workspace')
mkdirSync(workspace, { recursive: true })
writeFileSync(join(workspace, 'local-only.txt'), 'right panel disclosure marker\n')
const overlay = join(stateDir, 'env-verify-overlay.yml')
// Quiet the isolated target: the patrol guardian would spend model turns unrelated to the
// acceptance. The base bundle mounts the pi-ai adapter dormant: it registers a route once a
// provider profile supplies one, which is exactly what the web Models page writes. The overlay
// supplies the dashscope route the deployment's default model names, resolving the key through
// the copied credentials; environment routing is model-agnostic.
writeFileSync(overlay, [
  '- id: system-patrol',
  '  config:',
  '    enabled: false',
  '- id: llm-pi-ai',
  '  config:',
  '    providers:',
  '      dashscope:',
  '        apiKeyEnv: DASHSCOPE_API_KEY',
  '        api: openai-completions',
  '        baseURL: https://dashscope.aliyuncs.com/compatible-mode/v1',
  '        compat:',
  '          thinkingFormat: qwen',
  '          supportsReasoningEffort: true',
  '        models:',
  '          - id: qwen4-max',
  '            reasoningEfforts:',
  "              'off': null",
  '              low: low',
  '              medium: medium',
  '              high: high',
  '              xhigh: xhigh',
  '- id: agent-default-model',
  '  config:',
  '    provider: dashscope',
  '    model: qwen4-max',
  '    reasoningEffort: xhigh',
  '',
].join('\n'))

const runDirWin = `C:/Users/Public/ego-env-ssh-${String(Date.now())}`
const command = [
  process.execPath, join(kitDir, 'run-ego.mjs'),
  '--task', join(here, 'env-ssh-acceptance.mjs'),
  '--run-dir', runDirWin,
  '--timeout', '900',
]
if (args.upload) command.push('--upload', '--shot-branch', args['shot-branch'] ?? 'env-default-mount-verify-assets')

const { code } = await withVerifyTarget(
  { repo, mode: 'built', profile: 'plus', keepHome: true, patches: [overlay], readyTimeout: 180 },
  command,
)

const log = readFileSync(logFile, 'utf8')
assertLogReady(logFile)
assertLogClean(logFile)
const skips = scanBootLog(log)
if (skips.length > 0) throw new Error(`env-ssh-acceptance-run: boot skipped declared rows: ${skips.join(' | ')}`)
console.log('[env-ssh-acceptance-run] boot zero-skip: no "skipping profile bundle" / "waiting for activation" line')

const runDirWsl = winToWsl(runDirWin)
const shotsDir = join(stateDir, 'shots-env-ssh')
if (existsSync(join(runDirWsl, 'shots'))) {
  mkdirSync(shotsDir, { recursive: true })
  cpSync(join(runDirWsl, 'shots'), shotsDir, { recursive: true })
  console.log(`[env-ssh-acceptance-run] screenshots copied to ${shotsDir}`)
}
if (existsSync(join(runDirWsl, 'result.json'))) {
  console.log(`[env-ssh-acceptance-run] result: ${readFileSync(join(runDirWsl, 'result.json'), 'utf8')}`)
}
process.exitCode = code
