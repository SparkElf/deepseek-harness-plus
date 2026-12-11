// Runner: boot the isolated :3091 carrier from this checkout, run the resident
// acceptance (named/grouped/unique + heartbeat run-now), assert the durable
// state (single schedule target, workspace membership, pin, round summary),
// then restart the carrier and assert the resident id survives without a leak.
// The stale resident is pre-archived in the isolated home, so boot 1 exercises
// the archived-replacement path (one fresh resident); the restart leg proves
// resume-by-id reuse with no fork. Storage paths are the harness's isolated
// runtime home; carrier URL/port stay harness-owned (VERIFY_* exports).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOME = process.env.VERIFY_HOME ?? '/root/.dsh/verify-3091/runtime-home'
const SUMMARY_DIR = `${HOME}/.memory/users/local/proactive-agent/summary`

function proactiveTasks() {
  const store = JSON.parse(readFileSync(`${HOME}/storages/schedule.json`, 'utf8'))
  return Object.values(store.tables.tasks).filter(task => task.record.title.startsWith('proactive:'))
}

function residentId() {
  const tasks = proactiveTasks()
  if (tasks.length === 0) throw new Error('no proactive schedules in the isolated store')
  const ids = new Set(tasks.map(task => task.target.sessionId))
  if (ids.size !== 1) throw new Error(`proactive schedules target ${ids.size} sessions: ${[...ids].join(', ')}`)
  return [...ids][0]
}

function sessionDirs() {
  const root = `${HOME}/sessions`
  if (!existsSync(root)) return []
  return readdirSync(root).flatMap(bucket =>
    readdirSync(`${root}/${bucket}`).filter(name => name.startsWith('session-')).map(name => `${bucket}/${name}`))
}

function summaryFiles() {
  return existsSync(SUMMARY_DIR) ? readdirSync(SUMMARY_DIR).filter(name => name.endsWith('.md') && name !== 'index.md') : []
}

function assertGroupedPinned(label, id) {
  const ws = JSON.parse(readFileSync(`${HOME}/storages/workspace.json`, 'utf8'))
  const member = Object.values(ws.tables.workspaces).some(workspace => workspace.sessionIds.includes(id))
  if (!member) throw new Error(`${label}: resident ${id} is in no workspace member list`)
  if (!(ws.global.pinnedSessionIds ?? []).includes(id)) throw new Error(`${label}: resident ${id} is not pinned`)
  console.log(`${label}: resident ${id} single-target, grouped, pinned`)
}

const archivedTarget = residentId()
const before = { sessions: sessionDirs(), summaries: summaryFiles() }
console.log('PRE-STATE:', JSON.stringify({ archivedTarget, sessions: before.sessions.length, summaries: before.summaries.length }))

const first = await runEgoTask({
  repo, mode: 'source', profile: 'web', keepHome: true, mockPort: 3999,
  task: resolve(repo, 'tests/proactive-resident-3091-verify.mjs'), readyTimeout: 180,
})
console.log('RUN-EGO-EXIT-1:', first.code)
if (first.code !== 0) process.exit(first.code)

// Boot 1 replaced the archived target with exactly one fresh resident.
const fresh = residentId()
if (fresh === archivedTarget) throw new Error(`boot did not replace the archived resident ${archivedTarget}`)
const added = sessionDirs().filter(entry => !before.sessions.includes(entry))
if (added.length !== 1) throw new Error(`expected exactly one new resident session, got ${added.length}: ${added.join(', ')}`)
assertGroupedPinned('BOOT-1', fresh)

// The run-now heartbeat turn fails against the dead mock port; the code-enforced
// fallback summary must land even though the model wrote none.
const deadline = Date.now() + 90_000
let fallback
for (;;) {
  fallback = summaryFiles().filter(name => !before.summaries.includes(name) && /fallback-t\d+-/.test(name))
  if (fallback.length > 0 || Date.now() >= deadline) break
  await new Promise(r => setTimeout(r, 2000))
}
if (fallback.length === 0) throw new Error('no code-enforced fallback summary after the heartbeat run-now')
const body = readFileSync(`${SUMMARY_DIR}/${fallback[0]}`, 'utf8')
if (!body.includes('代码兜底登记')) throw new Error(`fallback summary missing the fallback marker: ${fallback[0]}`)
console.log('FALLBACK-SUMMARY:', fallback[0])

const beforeRestart = { id: fresh, sessions: sessionDirs() }
const second = await runEgoTask({
  repo, mode: 'source', profile: 'web', keepHome: true, mockPort: 3999,
  task: resolve(repo, 'tests/proactive-resident-restart-3091-verify.mjs'), readyTimeout: 180,
})
console.log('RUN-EGO-EXIT-2:', second.code)
if (second.code !== 0) process.exit(second.code)

// Restart resumed the same resident by id: no fork, no new session directory.
const after = residentId()
if (after !== beforeRestart.id) throw new Error(`restart forked the resident ${beforeRestart.id} -> ${after}`)
const leaked = sessionDirs().filter(entry => !beforeRestart.sessions.includes(entry))
if (leaked.length > 0) throw new Error(`restart leaked new sessions: ${leaked.join(', ')}`)
assertGroupedPinned('RESTART', after)
console.log('ACCEPTANCE-PASS: archived-replacement → one named/grouped/pinned resident; restart reuses by id without leak; fallback summary written')
process.exit(0)
