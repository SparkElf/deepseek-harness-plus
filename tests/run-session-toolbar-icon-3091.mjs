// Runner: boot the isolated :3091 web-profile carrier with the Task Bus header
// button and the bot avatar occupant mounted, then run the toolbar-icon /
// schedule-badge acceptance with a real model round. Screenshots stay local.
//
// The edition-only bundles are inserted by absolute lib path because built-mode
// profile boot resolves bare row names through the installed runtime manifest,
// which the web profile does not declare for them (the cockpit-styles runner
// precedent). Config overrides of bundle rows must live in the profile's own
// cordis.patch.yml layer: --patch overlays merge into the profile root entry
// list, where id-targeted config overrides match nothing (inserts still work).
// The model route reuses the repo-owned workspace profile defaults slice
// (llm-pi-ai DashScope provider + agent-default-model), so the real model round
// runs against DashScope compatible-mode with the operator DASHSCOPE_API_KEY;
// the operator DEEPSEEK_API_KEY ref answers HTTP 401 at api.deepseek.com. Key
// values travel by process environment and never reach a log or disk.
//
// Prerequisites:
//   - built web/client artifacts (serial-heavy --heavy pnpm run build:artifacts)
//   - built task-bus and bot-agent libs (pnpm --filter <pkg> build)
//   - DASHSCOPE_API_KEY ref in the operator managed store
import { existsSync, readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDocument } from 'yaml'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OPERATOR_STORE = process.env.DSH_OPERATOR_CREDENTIALS ?? '/root/.dsh/.credentials.yaml'
const VERIFY_HOME = process.env.VERIFY_HOME ?? '/root/.dsh/verify-3091/runtime-home'
const OVERLAY_DIR = process.env.DSH_EVIDENCE_DIR ?? '/root/.dsh/evidence/session-toolbar-icon-dedup'
const TASK_BUS_LIB = join(repo, 'downstream/packages/plugins/task-bus/lib/index.js')
const BOT_AGENT_LIB = join(repo, 'packages/plus/bot-agent/lib/index.js')
const DEFAULTS = join(repo, 'images/workspace/context/profile-defaults/cordis.patch.yml')

for (const required of [
  join(repo, 'apps/web/dist/index.html'),
  join(repo, 'apps/cli/lib/bin.js'),
  TASK_BUS_LIB,
  join(repo, 'downstream/packages/plugins/task-bus/lib/client.js'),
  BOT_AGENT_LIB,
  join(repo, 'packages/plus/bot-agent/lib/client.js'),
  join(repo, 'packages/client/ui-workspace/lib/client.js'),
  DEFAULTS,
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

/** One top-level block of a patch document, from its `- id:` line to the next. */
function block(text, id, nextId) {
  const start = text.indexOf(`- id: ${id}\n`)
  if (start < 0) throw new Error(`profile defaults lack block ${id}`)
  const end = text.indexOf(`- id: ${nextId}\n`, start)
  if (end < 0) throw new Error(`profile defaults lack block boundary ${nextId}`)
  return text.slice(start, end)
}

/**
 * Seed a fresh isolated home whose web profile patch carries the model route
 * slice and the plugin inserts; keep-home then preserves exactly this seed.
 * The runtime home is the harness's own scratch state, recreated here fresh.
 */
function seedProfile() {
  rmSync(VERIFY_HOME, { recursive: true, force: true })
  const profileDir = join(VERIFY_HOME, 'profiles', 'web')
  mkdirSync(profileDir, { recursive: true })
  const defaults = readFileSync(DEFAULTS, 'utf8')
  const patch = [
    block(defaults, 'llm-pi-ai', 'ui-theme'),
    block(defaults, 'agent-default-model', 'optional-session-query-sqlite'),
    '- insert:',
    '    - id: task-bus',
    `      name: ${TASK_BUS_LIB}`,
    '    - id: bot-agent',
    `      name: ${BOT_AGENT_LIB}`,
    '',
  ].join('\n')
  writeFileSync(join(profileDir, 'cordis.yml'), '[]\n')
  writeFileSync(join(profileDir, 'cordis.patch.yml'), patch)
  mkdirSync(OVERLAY_DIR, { recursive: true })
  writeFileSync(join(OVERLAY_DIR, 'session-toolbar-icon-profile-patch.yml'), patch)
  console.log('seeded fresh isolated home web profile patch (model route slice + plugin inserts)')
}

seedApiKeyEnv()
seedProfile()
const { code } = await runEgoTask({
  repo,
  mode: 'built',
  profile: 'web',
  keepHome: true,
  task: resolve(repo, 'tests/session-toolbar-icon-3091-verify.mjs'),
  readyTimeout: 300,
})
console.log('RUN-EGO-EXIT:', code)
process.exit(code)
