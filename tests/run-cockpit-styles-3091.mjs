// Runner: boot the isolated :3091 web-profile carrier with the artifact-app plugin
// mounted, publish the four style skeletons plus one undeclared-theme legacy cockpit
// to the local DataOps, seed the workspace credential, and run the share-shell
// acceptance (the share viewer needs no better-sidebar; the Authorization header
// stands in for the Wanxiang gateway's cookie-SSO injection). Screenshots stay local.
//
// Prerequisites:
//   - built web/client artifacts (serial-heavy --heavy pnpm run build:artifacts)
//   - built artifact-app lib (tsdown in the plugin package)
//   - local DataOps backend reachable (default http://127.0.0.1:3101)
//   - portal credentials file (two lines: account/password) for the workspace JWT
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDocument } from 'yaml'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VERIFY_HOME = process.env.VERIFY_HOME ?? '/root/.dsh/verify-3091/runtime-home'
const DATAOPS_BASE = (process.env.COCKPIT_STYLES_DATAOPS_BASE_URL ?? 'http://127.0.0.1:3101').replace(/\/+$/u, '')
const CREDENTIALS_FILE = process.env.COCKPIT_STYLES_CREDENTIALS_FILE ?? '/root/projects/dataops/docs/.local/万相admin账号密码.txt'
const PLUGIN_DIR = join(repo, 'downstream/packages/plugins/artifact-app')
const OVERLAY_DIR = process.env.DSH_EVIDENCE_DIR ?? '/root/.dsh/evidence/cockpit-styles-3091'

for (const required of [
  join(repo, 'apps/web/dist/index.html'),
  join(repo, 'apps/cli/lib/bin.js'),
  join(PLUGIN_DIR, 'lib/index.js'),
  join(PLUGIN_DIR, 'lib/client.js'),
]) {
  if (!existsSync(required)) throw new Error(`missing built artifact: ${required}; build the web artifacts and the artifact-app package first`)
}

/** Read the two-line credentials file; values are never printed. */
function readCredentials() {
  const lines = readFileSync(CREDENTIALS_FILE, 'utf8').split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '')
  if (lines.length < 2) throw new Error(`credentials file must hold two lines (account/password): ${CREDENTIALS_FILE}`)
  return { account: lines[0], password: lines[1] }
}

/** Obtain one workspace JWT through the DataOps login API; the value never reaches a log. */
async function dataopsToken() {
  const { account, password } = readCredentials()
  const response = await fetch(DATAOPS_BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ account, password }),
    signal: AbortSignal.timeout(15000),
  })
  const payload = await response.json()
  if (!response.ok) throw new Error(`DataOps login failed: HTTP ${String(response.status)} ${String(payload.message ?? '').slice(0, 120)}`)
  if (payload.mfaRequired === true) throw new Error('DataOps login requires MFA; acceptance needs an account without MFA')
  if (typeof payload.accessToken !== 'string' || payload.accessToken === '') throw new Error('DataOps login returned no accessToken')
  return payload.accessToken
}

/** Publish one cockpit document through the DataOps publish API. */
async function publishCockpit(jwt, name, html) {
  const response = await fetch(DATAOPS_BASE + '/api/artifact-apps/publish', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + jwt },
    body: JSON.stringify({ name, html }),
    signal: AbortSignal.timeout(30000),
  })
  const payload = await response.json()
  if (!response.ok) throw new Error(`publish ${name} failed: HTTP ${String(response.status)} ${String(payload.message ?? '').slice(0, 160)}`)
  return payload.id
}

/**
 * Seed DATAOPS_ACCESS_TOKEN into the isolated home. The managed store
 * (.credentials.yaml) outranks the .env fallback, so a stale operator token
 * there must be replaced, not shadowed; values are never printed.
 */
function seedCredential(token) {
  mkdirSync(VERIFY_HOME, { recursive: true })
  const storePath = join(VERIFY_HOME, '.credentials.yaml')
  let storeText = ''
  try { storeText = readFileSync(storePath, 'utf8') } catch (error) { /* fresh home: no managed store yet */ }
  const doc = parseDocument(storeText === '' ? 'version: 1\nrefs: {}\n' : storeText)
  if (doc.get('refs') === undefined || doc.get('refs') === null) doc.set('refs', {})
  doc.setIn(['refs', 'DATAOPS_ACCESS_TOKEN'], token)
  writeFileSync(storePath, doc.toString())
  const envPath = join(VERIFY_HOME, '.env')
  let text = ''
  try { text = readFileSync(envPath, 'utf8') } catch (error) { /* first boot: no .env yet */ }
  const lines = text.split('\n').filter(line => !line.startsWith('DATAOPS_ACCESS_TOKEN='))
  lines.push('DATAOPS_ACCESS_TOKEN=' + token)
  writeFileSync(envPath, lines.filter((line, index) => line !== '' || index < lines.length - 1).join('\n').replace(/\n*$/u, '\n'))
  console.log('seeded DATAOPS_ACCESS_TOKEN into isolated home managed store + .env (value not printed)')
}

/** Generate the mount overlay with this checkout's absolute plugin path (carrier paths are parameters). */
function writeOverlay() {
  mkdirSync(OVERLAY_DIR, { recursive: true })
  const overlay = join(OVERLAY_DIR, 'cockpit-styles-overlay.yml')
  writeFileSync(overlay, [
    '- id: system-patrol',
    '  config:',
    '    enabled: false',
    '- insert:',
    '    - id: artifact-app',
    `      name: ${join(PLUGIN_DIR, 'lib/index.js')}`,
    '      config:',
    `        baseUrl: ${DATAOPS_BASE}`,
    "        webBaseUrl: ''",
    '        credentialRef: DATAOPS_ACCESS_TOKEN',
    '        injectRuntime: true',
    '',
  ].join('\n'))
  return overlay
}

const STYLES = [
  { id: 'tech-blue', theme: 'dark', bodyBg: 'rgb(6, 10, 20)' },
  { id: 'elegant-white', theme: 'light', bodyBg: 'rgb(245, 247, 251)' },
  { id: 'red-gold', theme: 'dark', bodyBg: 'rgb(122, 16, 23)' },
  { id: 'fusion', theme: 'light', bodyBg: 'rgb(247, 244, 236)' },
]

/** Undeclared-theme legacy document: must keep the historical dark shell and reset. */
const LEGACY_HTML = '<!doctype html><html><head><meta name="artifact-app" content="cockpit"></head><body>'
  + '<div data-slot="charts" style="height:200px">legacy</div>'
  + '<script>window.artifactApp={ready:function(){}};artifactApp.ready();</script></body></html>'

const jwt = await dataopsToken()
const apps = []
for (const style of STYLES) {
  const html = readFileSync(join(PLUGIN_DIR, 'templates', style.id, 'index.html'), 'utf8')
  const id = await publishCockpit(jwt, '风格验收-' + style.id, html)
  apps.push({ ...style, cockpitId: id, kind: 'style' })
  console.log('published', style.id, id)
}
const legacyId = await publishCockpit(jwt, '风格验收-legacy-dark', LEGACY_HTML)
apps.push({ id: 'legacy-dark', theme: 'dark', bodyBg: 'rgb(6, 10, 20)', cockpitId: legacyId, kind: 'legacy' })
console.log('published legacy-dark', legacyId)

mkdirSync(OVERLAY_DIR, { recursive: true })
writeFileSync(join(OVERLAY_DIR, 'apps.json'), JSON.stringify({ dataopsBase: DATAOPS_BASE, apps }, null, 2) + '\n')
seedCredential(jwt)
const overlay = writeOverlay()
const { code } = await runEgoTask({
  repo,
  mode: 'built',
  profile: 'web',
  keepHome: true,
  patches: [overlay],
  task: resolve(repo, 'tests/cockpit-styles-3091-verify.mjs'),
  readyTimeout: 300,
})
console.log('RUN-EGO-EXIT:', code)
process.exit(code)
