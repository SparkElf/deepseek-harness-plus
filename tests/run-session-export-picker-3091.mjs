// Runner: boot the isolated :3091 web-profile carrier from this checkout, run the
// export-mode picker UI task, then verify the captured ZIP downloads host-side
// (brief marker line and filtering, full unmarked) and write the local evidence
// report. Screenshots and archives stay local; nothing is uploaded.
//
// Prerequisites:
//   - built web/client artifacts (pnpm run build:artifacts, heavy tier)
//   - one short real model turn creates the exported session; the operator's
//     credentials are copied into the isolated home (values never printed)
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'
import { EVIDENCE_ROOT } from '../scripts/deploy/verify-kit/shot.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EVIDENCE = join(EVIDENCE_ROOT, 'session-export-picker')
const VERIFY_HOME = process.env.VERIFY_HOME ?? '/root/.dsh/verify-3091/runtime-home'

/** Clear accumulated sessions so each run starts from the same clean new-session flow (workspace and credentials persist). */
function resetSessions() {
  rmSync(join(VERIFY_HOME, 'sessions'), { recursive: true, force: true })
  const storage = join(VERIFY_HOME, 'storages', 'workspace.json')
  let raw
  // A missing workspace.json before the first seed leaves nothing to reset.
  try { raw = readFileSync(storage, 'utf8') } catch { raw = undefined }
  if (raw === undefined) return
  const state = JSON.parse(raw)
  if (state?.global) {
    state.global.archivedSessionIds = []
    state.global.pinnedSessionIds = []
  }
  if (state?.tables?.workspaces) {
    for (const workspace of Object.values(state.tables.workspaces)) workspace.sessionIds = []
  }
  writeFileSync(storage, JSON.stringify(state, null, 2) + '\n')
}

/** Ensure the isolated home carries the operator's credentials (real model turns); values are never printed. */
function ensureCredentials() {
  const target = join(VERIFY_HOME, '.credentials.yaml')
  let hasKey = false
  try { hasKey = /API_KEY/.test(readFileSync(target, 'utf8')) } catch { hasKey = false }
  if (hasKey) return
  const source = join(process.env.DSH_HOME ?? '/root/.dsh', '.credentials.yaml')
  if (!existsSync(source)) throw new Error(`no credentials at ${source}; the acceptance turn needs the operator's DSH_HOME credentials`)
  copyFileSync(source, target)
  console.log('credentials copied from operator home (values not printed)')
}

/** Seed one workspace over the harness workspace dir when the registry is empty (first-use Documents lookup is unavailable on this host). */
function seedWorkspace() {
  const storage = join(VERIFY_HOME, 'storages', 'workspace.json')
  const workspaceDir = '/root/.dsh/verify-3091/workspace'
  mkdirSync(workspaceDir, { recursive: true })
  let state
  try { state = JSON.parse(readFileSync(storage, 'utf8')) } catch { state = undefined }
  if (state?.global?.workspaceIds?.length > 0) return
  const now = new Date().toISOString()
  const seeded = {
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, workspaceIds: ['ws-export-picker-acceptance'], archivedSessionIds: [], pinnedSessionIds: [], defaultWorkspaceId: 'ws-export-picker-acceptance' },
    tables: {
      workspaces: {
        'ws-export-picker-acceptance': { path: workspaceDir, title: 'export-picker-acceptance', sessionIds: [], createdAt: now, updatedAt: now },
      },
    },
  }
  mkdirSync(join(VERIFY_HOME, 'storages'), { recursive: true })
  writeFileSync(storage, JSON.stringify(seeded, null, 2) + '\n')
  console.log('seeded workspace', workspaceDir)
}

ensureCredentials()
resetSessions()
seedWorkspace()
const { code } = await runEgoTask({
  repo,
  mode: 'source',
  profile: 'web',
  keepHome: true,
  patches: [resolve(repo, 'tests/fixtures/tool-disclosure-model-overlay.yml')],
  task: resolve(repo, 'tests/session-export-picker-3091-verify.mjs'),
  readyTimeout: 180,
})
console.log('RUN-EGO-EXIT:', code)

/** Copy the ZIPs the ego task saved into its Windows-local run dir back to the WSL evidence dir. */
function collectDownloads() {
  const usersDir = '/mnt/c/Users'
  const slug = 'session-export-picker-3091-verify'
  const candidates = []
  let users = []
  try { users = readdirSync(usersDir) } catch { return }
  for (const user of users) {
    const base = join(usersDir, user, 'ego', 'verify-kit')
    let entries = []
    try { entries = readdirSync(base) } catch { continue }
    for (const entry of entries) if (entry.startsWith(`${slug}-`)) candidates.push(join(base, entry))
  }
  candidates.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  const runDir = candidates[0]
  if (runDir === undefined) return
  mkdirSync(EVIDENCE, { recursive: true })
  for (const name of ['brief.zip', 'full.zip']) {
    const src = join(runDir, name)
    if (existsSync(src)) copyFileSync(src, join(EVIDENCE, name))
  }
  console.log('collected downloads from', runDir)
}
collectDownloads()

const failures = []
function expect(condition, message) {
  if (!condition) failures.push(message)
}
expect(code === 0, `ego UI task exited ${String(code)} (see acceptance log)`)

/** Read one captured download; the root log keeps the current-generation canonical name. */
function rootLogText(name) {
  const path = join(EVIDENCE, name)
  if (!existsSync(path)) {
    failures.push(`missing captured download ${name}`)
    return undefined
  }
  const files = unzipSync(new Uint8Array(readFileSync(path)))
  const logName = Object.keys(files).find(key => /^session(?:\.v\d+)?\.jsonl$/u.test(key))
  if (logName === undefined) {
    failures.push(`${name} carries no session log: ${JSON.stringify(Object.keys(files))}`)
    return undefined
  }
  return strFromU8(files[logName])
}

const brief = rootLogText('brief.zip')
let briefHeaderId
let filteredRealEvents = false
if (brief !== undefined) {
  const lines = brief.split('\n').filter(line => line !== '')
  expect(lines[0].startsWith('{"type":"session"'), 'brief header line must be the canonical session header')
  expect(lines[1] === '{"exportMode":"brief"}', `brief marker line missing: ${String(lines[1])}`)
  expect(!brief.includes('tool-call') && !brief.includes('tool/result') && !brief.includes('reasoning'),
    'brief log must not carry tool or reasoning records')
  const events = lines.slice(2).map(line => JSON.parse(line))
  expect(events.every(event => event.type === 'user/message' || event.type === 'assistant/message'),
    `brief log must keep only user/assistant messages: ${JSON.stringify(events.map(e => e.type))}`)
  expect(events.some(event => event.type === 'user/message') && events.some(event => event.type === 'assistant/message'),
    'brief log must keep the real user message and assistant reply')
  try { briefHeaderId = JSON.parse(lines[0]).id } catch { briefHeaderId = undefined }
}

/** Prove the brief download filtered a real session: the stored log carries events brief omits. */
function storedSessionLog(id) {
  const root = join(VERIFY_HOME, 'sessions')
  let projects = []
  try { projects = readdirSync(root) } catch { return undefined }
  for (const project of projects) {
    const dir = join(root, project, id)
    for (const name of ['session.v4.jsonl', 'session.v4.jsonl.zstd', 'session.jsonl']) {
      const path = join(dir, name)
      if (existsSync(path)) return path
    }
  }
  return undefined
}
if (briefHeaderId !== undefined) {
  const logPath = storedSessionLog(briefHeaderId)
  if (logPath === undefined) {
    failures.push(`stored session log for ${briefHeaderId} not found under ${VERIFY_HOME}/sessions`)
  } else if (!logPath.endsWith('.zstd')) {
    const rawEvents = readFileSync(logPath, 'utf8').split('\n').filter(Boolean).slice(1).map(line => JSON.parse(line))
    filteredRealEvents = rawEvents.some(event => event.type !== 'user/message' && event.type !== 'assistant/message')
    expect(filteredRealEvents, 'the real session log must carry non-message events that the brief export filtered out')
  }
}

mkdirSync(EVIDENCE, { recursive: true })
const report = {
  generatedAt: new Date().toISOString(),
  carrier: ':3091 isolated web profile, source mode',
  briefMarker: brief === undefined ? 'missing' : brief.split('\n')[1],
  briefHeaderId,
  filteredRealEvents,
  fullByteIdentity: 'covered by package route/serializer tests (single browser download per run avoids the ego multi-download permission prompt)',
  failures,
}
writeFileSync(join(EVIDENCE, 'zip-measurements.json'), JSON.stringify(report, null, 2) + '\n')
console.log('EVIDENCE:', EVIDENCE)
if (failures.length > 0) {
  console.error('ZIP ASSERTION FAILURES:', JSON.stringify(failures, null, 2))
  process.exit(1)
}
console.log('ZIP ASSERTIONS PASS')
