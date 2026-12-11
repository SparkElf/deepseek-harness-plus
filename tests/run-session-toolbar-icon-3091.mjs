// Runner: boot the isolated :3091 web-profile carrier with the Task Bus header
// button and the bot avatar occupant mounted, then run the toolbar-icon /
// schedule-badge acceptance with a real model round. Screenshots stay local.
//
// The edition-only bundles are inserted by absolute lib path because built-mode
// profile boot resolves bare row names through the installed runtime manifest,
// which the web profile does not declare for them (the cockpit-styles runner
// precedent). The model round runs against the DashScope compatible-mode
// endpoint with the operator's DASHSCOPE_API_KEY: the operator DEEPSEEK_API_KEY
// ref answers HTTP 401 at api.deepseek.com, so the llm-deepseek entry receives a
// baseURL/apiKeyEnv/models override for this carrier only. Key values travel by
// process environment and never reach a log or disk.
//
// Prerequisites:
//   - built web/client artifacts (serial-heavy --heavy pnpm run build:artifacts)
//   - built task-bus and bot-agent libs (pnpm --filter <pkg> build)
//   - DASHSCOPE_API_KEY ref in the operator managed store
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDocument } from 'yaml'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OPERATOR_STORE = process.env.DSH_OPERATOR_CREDENTIALS ?? '/root/.dsh/.credentials.yaml'
const OVERLAY_DIR = process.env.DSH_EVIDENCE_DIR ?? '/root/.dsh/evidence/session-toolbar-icon-dedup'
const TASK_BUS_LIB = join(repo, 'downstream/packages/plugins/task-bus/lib/index.js')
const BOT_AGENT_LIB = join(repo, 'packages/plus/bot-agent/lib/index.js')

for (const required of [
  join(repo, 'apps/web/dist/index.html'),
  join(repo, 'apps/cli/lib/bin.js'),
  TASK_BUS_LIB,
  join(repo, 'downstream/packages/plugins/task-bus/lib/client.js'),
  BOT_AGENT_LIB,
  join(repo, 'packages/plus/bot-agent/lib/client.js'),
  join(repo, 'packages/client/ui-workspace/lib/client.js'),
]) {
  if (!existsSync(required)) throw new Error(`missing built artifact: ${required}; build the web artifacts and the plugin packages first`)
}

/** Pass the operator's DashScope key to the boot through the credentials env provider; the value never reaches a log. */
function seedApiKeyEnv() {
  const source = parseDocument(readFileSync(OPERATOR_STORE, 'utf8'))
  const entry = source.getIn(['refs', 'DASHSCOPE_API_KEY'])
  if (typeof entry !== 'string' || entry === '') throw new Error(`operator store holds no DASHSCOPE_API_KEY ref: ${OPERATOR_STORE}`)
  process.env.DASHSCOPE_API_KEY = entry
  console.log('DASHSCOPE_API_KEY passed to the isolated boot via process env (value not printed)')
}

/** Generate the mount + model overlay with this checkout's absolute plugin paths (carrier paths are parameters). */
function writeOverlay() {
  mkdirSync(OVERLAY_DIR, { recursive: true })
  const overlay = join(OVERLAY_DIR, 'session-toolbar-icon-overlay.yml')
  writeFileSync(overlay, [
    '- id: include:llm-deepseek',
    '  config:',
    "    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1'",
    '    apiKeyEnv: DASHSCOPE_API_KEY',
    '    thinking: disabled',
    '    models:',
    '      - id: qwen-plus',
    '        name: Qwen-Plus',
    '        contextWindow: 131072',
    '- insert:',
    '    - id: task-bus',
    `      name: ${TASK_BUS_LIB}`,
    '    - id: bot-agent',
    `      name: ${BOT_AGENT_LIB}`,
    '',
  ].join('\n'))
  return overlay
}

seedApiKeyEnv()
const overlay = writeOverlay()
const { code } = await runEgoTask({
  repo,
  mode: 'built',
  profile: 'web',
  patches: [overlay],
  task: resolve(repo, 'tests/session-toolbar-icon-3091-verify.mjs'),
  readyTimeout: 300,
})
console.log('RUN-EGO-EXIT:', code)
process.exit(code)
